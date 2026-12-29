/**
 * Controlador da apresentação da prévia (F1.14): liga o canal (F1.9) ao apresentador (canvas) e
 * ao medidor/agendador do HUD, sem React no caminho de frame.
 *
 * Regras que este módulo garante:
 * - **primeiro frame** é o primeiro quadro *realmente desenhado*; `primeiroFrameApresentado()` é
 *   chamado uma única vez por sessão (mesmo se o controlador for recriado), nunca no `welcome` nem
 *   num frame descartado;
 * - *latest-wins*: um `frameId` repetido/antigo não chega ao canvas — salvo quando a fonte abre uma
 *   geração nova (sidecar reiniciou e o contador voltou a 0);
 * - pausar/retomar só para o polling/timer — o canal e o contexto do canvas são os mesmos;
 * - o HUD é amostrado a ≤10 Hz (`AgendadorHud`); cada quadro só incrementa o medidor.
 *
 * O canal `ws` recebe os quadros binários por `assinarBinario`; no `shm` o polling é do
 * `CanalPreviaWebview`. Se a fonte `shm` não existir, o próprio canal anuncia a queda para `ws`.
 */

import {
  CanalPreviaWebview,
  type CanalPrevia,
  type OpcoesCanal,
  type QuadroPrevia,
} from '../preview/channel.ts';
import { MEDICAO_ATIVA } from '../medicao/flag.ts';
import { sonda } from '../medicao/sonda.ts';
import { MedidorFps, relogioApresentacaoPadrao } from './fps.ts';
import { AgendadorHud } from './hud.ts';
import type { ApresentadorPrevia } from './frame.ts';

/** O mínimo da sessão F1.12 que a apresentação toca. */
export interface SessaoApresentacao {
  primeiroFrameApresentado(): void;
}

export interface OpcoesControladorApresentacao {
  canal: CanalPrevia;
  /** Nome do segmento `HESTIA_PREVIEW_SHM`; ausente no canal `ws`. */
  nomeShm?: string | null;
  /** Leitura de um slot pelo comando Tauri (bytes crus). */
  quadroPrevia?: (nome: string) => Promise<Uint8Array | null>;
  /** Assinatura dos quadros binários do fallback WS; devolve o cancelamento. */
  assinarBinario?: (ouvinte: (bytes: Uint8Array) => void) => () => void;
  /** Geometria do fallback WS (`§6.5` não carrega dimensões). */
  largura?: number;
  altura?: number;
  apresentador: ApresentadorPrevia;
  sessao: SessaoApresentacao;
  /** Entrega o fps medido a ≤10 Hz (o HUD é quem decide pintar). */
  aoFps(fps: number): void;
  /** Canal efetivo/motivo da queda, para o HUD/status. */
  aoCanal?(canal: CanalPrevia, motivo: string | null): void;
  /** Quadro que chegou ao canvas (resolução real do HUD). */
  aoQuadroDesenhado?(quadro: QuadroPrevia): void;
  agora?: () => number;
  /** Agendador do polling do canal (teste). */
  agendar?: (fn: () => void, ms: number) => number;
  cancelar?: (id: number) => void;
  /** Agendador do HUD (teste); sem ele, usa um `setTimeout` próprio. */
  agendarHud?: (fn: () => void, ms: number) => number;
  cancelarHud?: (id: number) => void;
  intervaloMs?: number;
  primeiroFrameMs?: number;
  intervaloHudMs?: number;
}

export interface StatsApresentacao {
  canal: CanalPrevia;
  frames: number;
  descartados: number;
  previewTearing: number;
  wsPreviewBytes: number;
  previewFallback: string | null;
  /** Geração da fonte (reinício do sidecar/reconexão). */
  geracao: number;
  apresentador: string;
}

/** Sessões que já resolveram o TTF: recriar o controlador não repete o hook (B3). */
const sessoesComPrimeiroFrame = new WeakSet<object>();

/**
 * F1.20/D2: último quadro desenhado. A prévia só publica quadro quando algo muda; ao trocar de aba e
 * voltar o canvas é novo (o palco é remontado) e ficaria preto até a câmera se mexer. O controlador
 * seguinte da mesma sessão repinta este quadro ao iniciar; `esquecerUltimoQuadro` o descarta quando a
 * sessão fecha (outro projeto não pode herdar a imagem).
 */
let ultimoQuadro: { sessao: object; quadro: QuadroPrevia } | null = null;

export function esquecerUltimoQuadro(): void {
  ultimoQuadro = null;
}

/**
 * Remove a sessão da lista de primeiro frame já sinalizado quando a view fecha (`fechar()`),
 * permitindo que reaberturas na mesma instância do app resolvam o sinal de boot normalmente.
 */
export function esquecerSessaoPrimeiroFrame(sessao: object): void {
  sessoesComPrimeiroFrame.delete(sessao);
}

/** Último quadro RGBA já desenhado na prévia (usado para gerar miniaturas de cena sem novo render). */
export function ultimoQuadroPrevia(): QuadroPrevia | null {
  return ultimoQuadro ? ultimoQuadro.quadro : null;
}

export class ControladorApresentacao {
  readonly medidor: MedidorFps;
  private readonly apresentador: ApresentadorPrevia;
  private readonly sessao: SessaoApresentacao;
  private readonly agora: () => number;
  private readonly canalPrevia: CanalPreviaWebview;
  readonly hud: AgendadorHud;
  private readonly assinarBinario?: (ouvinte: (bytes: Uint8Array) => void) => () => void;
  private cancelarBinario: (() => void) | null = null;
  private iniciado = false;
  private pausado = false;
  private ultimoFrameId: number | null = null;
  private ultimaGeracao = 0;

  constructor(private readonly opcoes: OpcoesControladorApresentacao) {
    this.apresentador = opcoes.apresentador;
    this.sessao = opcoes.sessao;
    this.agora = opcoes.agora ?? relogioApresentacaoPadrao.agora;
    this.assinarBinario = opcoes.assinarBinario;
    this.medidor = new MedidorFps();
    const canal: OpcoesCanal = {
      canal: opcoes.canal,
      nomeShm: opcoes.nomeShm ?? null,
      largura: opcoes.largura,
      altura: opcoes.altura,
      aoQuadro: (quadro) => this.desenvolver(quadro),
      aoMudancaCanal: (canalAtual, motivo) => opcoes.aoCanal?.(canalAtual, motivo),
      agora: this.agora,
    };
    if (opcoes.quadroPrevia) canal.quadroPrevia = opcoes.quadroPrevia;
    if (opcoes.agendar && opcoes.cancelar) {
      canal.agendar = opcoes.agendar;
      canal.cancelar = opcoes.cancelar;
    }
    if (opcoes.intervaloMs !== undefined) canal.intervaloMs = opcoes.intervaloMs;
    if (opcoes.primeiroFrameMs !== undefined) canal.primeiroFrameMs = opcoes.primeiroFrameMs;
    this.canalPrevia = new CanalPreviaWebview(canal);
    this.hud = new AgendadorHud({
      lerFps: () => this.medidor.fps(this.agora()),
      aoAtualizar: (fps) => opcoes.aoFps(fps),
      intervaloMs: opcoes.intervaloHudMs,
      ...(opcoes.agendarHud && opcoes.cancelarHud
        ? { agendar: opcoes.agendarHud, cancelar: opcoes.cancelarHud }
        : {}),
    });
  }

  /** Abre a assinatura do fallback e começa o polling/HUD. Idempotente. */
  iniciar(): void {
    if (this.iniciado) return;
    this.iniciado = true;
    this.pausado = false;
    this.repintarUltimoQuadro();
    this.cancelarBinario = this.assinarBinario?.((bytes) => this.canalPrevia.aoBinarioWs(bytes)) ?? null;
    // `ws` é push e `none` é headless: só o `shm` precisa de polling.
    if (this.canalPrevia.canal() === 'shm') this.canalPrevia.iniciar();
    this.hud.iniciar();
  }

  /** Repinta o quadro guardado da mesma sessão no canvas recém-criado (sem tocar no TTF nem no fps). */
  private repintarUltimoQuadro(): void {
    const guardado = ultimoQuadro;
    if (!guardado || guardado.sessao !== this.sessao) return;
    if (!this.apresentador.desenhar(guardado.quadro)) return;
    this.ultimoFrameId = guardado.quadro.frameId;
    this.ultimaGeracao = guardado.quadro.geracao ?? this.ultimaGeracao;
  }

  /** Encerra timers/assinatura (desmontagem). Não mexe no primeiro frame já entregue. */
  parar(): void {
    this.iniciado = false;
    this.canalPrevia.parar();
    this.hud.parar();
    this.cancelarBinario?.();
    this.cancelarBinario = null;
  }

  /** Pausa por `hidden`/botão: para polling e HUD, mantém o último quadro no canvas. */
  pausar(): void {
    if (this.pausado) return;
    this.pausado = true;
    this.canalPrevia.parar();
    this.hud.parar();
    // O último fps exibido não pode parecer "ao vivo" enquanto a prévia está parada.
    try {
      this.opcoes.aoFps(0);
    } catch {
      // O HUD é apresentação; uma falha aqui não interfere na pausa.
    }
  }

  /** Retoma sem recriar canal/contexto; o próximo frame continua o `frameId` de onde parou. */
  retomar(): void {
    if (!this.pausado || !this.iniciado) return;
    this.pausado = false;
    this.hud.sujar();
    if (this.canalPrevia.canal() === 'shm') this.canalPrevia.iniciar();
    this.hud.iniciar();
  }

  /** Quadro entregue por fora do canal (web/F1.17 ou fonte injetada): mesmo caminho e dedupe. */
  apresentar(quadro: QuadroPrevia): boolean {
    return this.desenvolver(quadro);
  }

  /** A fonte reiniciou (reconexão do supervisor): aceita o próximo frame mesmo com id menor. */
  reiniciarFonte(): void {
    this.canalPrevia.reiniciarGeracao();
  }

  canal(): CanalPrevia {
    return this.canalPrevia.canal();
  }

  stats(): StatsApresentacao {
    const base = this.canalPrevia.stats();
    return { ...base, apresentador: this.apresentador.descricao };
  }

  /** Só teste: resolve quando a consulta `shm` em voo termina. */
  quandoOcioso(): Promise<void> {
    return this.canalPrevia.quandoOcioso();
  }

  private desenvolver(quadro: QuadroPrevia): boolean {
    if (!this.iniciado) return false;
    // M8/A1: com a aba oculta ou a prévia pausada o `ws` continua empurrando quadros; nenhum vira
    // upload de pixel. `ultimoFrameId` fica no último desenhado, então ao retomar o próximo quadro
    // novo (id maior) aparece — e não um quadro velho represado.
    if (this.pausado) return false;
    const geracao = quadro.geracao ?? this.ultimaGeracao;
    if (geracao < this.ultimaGeracao) return false;
    if (geracao === this.ultimaGeracao && this.ultimoFrameId !== null && quadro.frameId <= this.ultimoFrameId) {
      return false;
    }
    const chegada = MEDICAO_ATIVA ? (sonda.atual?.chegou() ?? 0) : 0;
    if (!this.apresentador.desenhar(quadro)) return false;
    if (MEDICAO_ATIVA) sonda.atual?.desenhado(quadro, chegada);
    this.ultimoFrameId = quadro.frameId;
    this.ultimaGeracao = geracao;
    ultimoQuadro = { sessao: this.sessao, quadro };
    this.medidor.registrar(this.agora());
    const primeiro = !sessoesComPrimeiroFrame.has(this.sessao);
    if (primeiro) sessoesComPrimeiroFrame.add(this.sessao);
    try {
      this.opcoes.aoQuadroDesenhado?.(quadro);
    } catch {
      // Consumidor com defeito não pode impedir o primeiro frame de resolver o boot.
    }
    if (primeiro) {
      try {
        this.sessao.primeiroFrameApresentado();
      } catch {
        // O TTF é da sessão; uma falha dela não desfaz o quadro já desenhado.
      }
    }
    return true;
  }
}
