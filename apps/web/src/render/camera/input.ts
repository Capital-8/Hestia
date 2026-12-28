/**
 * Dono do teclado e do ponteiro da view Render (F1.12; `UI §6.3/§6.4`).
 *
 * Regras que este módulo garante:
 * - o canvas só captura teclas quando está **focado**; ao abrir a view o foco vai para ele (`UI §6.4`);
 * - em `input`/`select`/`textarea`/`contenteditable`/slider nenhuma tecla de navegação dispara;
 * - `W` (e o resto das teclas de ferramenta) é consumido aqui com `preventDefault`/`stopPropagation`
 *   em fase de captura: o handler global do editor não vê, então `W` **não** cria parede
 *   (`T-V1-037`); atalhos globais (`Ctrl+S`, `Ctrl+Z`, `Ctrl+Y`) passam intactos;
 * - nenhuma tecla fecha a view: `Esc` só sai do voo/galeria/resultado (`UI §6.4`).
 *
 * W28-C1: o modo padrão é `livre` (Enscape). Os gestos vivem em `navegacao.ts`/`navegacaoLivre.ts`;
 * `orbit`/`fly` continuam aceitos por compatibilidade e `1`/`2` continuam trocando para eles.
 * W28-C2: `Espaço` alterna voo ↔ `caminhada` (a física mora em `caminhada.ts`, dentro da navegação
 * livre); o movimento roda em `aoQuadro(dt)` (a view chama no rAF) e a câmera sai por `aoCamera`,
 * sem React e sem `setState` por frame.
 */

import type { SceneCamera } from '@hestia/plugin-api';
import type { RenderNavMode } from '../session/types.ts';
import {
  panOrbita,
  orbitar,
  zoomOrbita,
  enquadrarCaixa,
  SENSIBILIDADE_ORBITA,
} from './orbit.ts';
import {
  ajustarVelocidadeRoda,
  olhar,
  VELOCIDADE_MAX,
  VELOCIDADE_MIN,
  VELOCIDADE_PADRAO,
} from './fly.ts';
import { TAU_NAVEGACAO_MS } from './inercia.ts';
import { elevarAoPiso, type OpcoesPiso } from './piso.ts';
import { atalhoCeuDoEvento, type TipoCeu } from './atalhosCeu.ts';
import {
  coordenadaDaRoda,
  coordenadaNoBuffer,
  emCampoEditavel,
  repeticaoDeEstado,
  teclaDe,
  TECLAS_FERRAMENTA,
  TECLAS_NAVEGACAO,
  TECLAS_CTRL_NAVEGACAO,
  TECLAS_MOVIMENTO,
  type AlvoCamera,
  type EventoClique,
  type EventoPonteiro,
  type EventoRoda,
  type EventoTecla,
  type JanelaCamera,
  type RetanguloAlvo,
} from './eventos.ts';
import { impulsoOrbita, teclaLegada } from './legado.ts';
import { ExecucaoLegado, type ContextoLegado } from './execucaoLegado.ts';
import { montarOuvintes, removerOuvintes, type OuvinteCamera } from './montagemEntrada.ts';
import { NavegacaoLivre } from './navegacaoLivre.ts';
import { slotDeTecla } from './navegacao.ts';
import { cameraParaPonto, DISTANCIA_AO_PONTO } from './ponto.ts';
import { DURACAO_TRANSICAO_MS, TransicaoCamera } from './transicao.ts';
import type { AcoesEntradaCamera, OpcoesEntrada } from './tiposEntrada.ts';

export { emCampoEditavel, TECLAS_FERRAMENTA, TECLAS_NAVEGACAO } from './eventos.ts';
export type {
  AlvoCamera,
  EventoClique,
  EventoPonteiro,
  EventoRoda,
  EventoTecla,
  JanelaCamera,
  RetanguloAlvo,
} from './eventos.ts';
export type { AcoesEntradaCamera, OpcoesEntrada } from './tiposEntrada.ts';

const SENSIBILIDADE_VOO = 0.003;
/** Intervalo nominal entre eventos de ponteiro quando o relógio não avançou (ms). */
const INTERVALO_NOMINAL_PONTEIRO_MS = 1000 / 60;

const relogioPadrao = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Estado da entrada: modo, foco, botões e teclas pressionadas. Sem DOM obrigatório (testável). */
export class EntradaCamera {
  private modoAtual: RenderNavMode;
  /** Modo de voo para o qual `Espaço` volta ao sair da caminhada (W28-C2). */
  private modoVoo: RenderNavMode = 'livre';
  private focado = false;
  private arrastando: 'orbita' | 'pan' | 'olhar' | 'ceu' | 'livre' | null = null;
  private ceu: { tipo: TipoCeu; px: number } | null = null;
  private ultimoX = 0;
  private ultimoY = 0;
  private ponteiro = -1;
  private alturaViewport = 1080;
  private larguraViewport = 1920;
  private retangulo: RetanguloAlvo | null = null;
  private teclas = new Set<string>();
  private shift = false;
  private alt = false;
  private ctrl = false;
  private velocidade = VELOCIDADE_PADRAO;
  private instantePonteiro: number | null = null;
  private readonly tauMs: number;
  private readonly piso: OpcoesPiso;
  private readonly agora: () => number;
  private readonly livre: NavegacaoLivre;
  private readonly legadoExec = new ExecucaoLegado();
  private readonly transicao: TransicaoCamera;
  private alvoMontado: AlvoCamera | null = null;
  private ouvintes: OuvinteCamera[] = [];

  constructor(
    private readonly acoes: AcoesEntradaCamera,
    modoInicial: RenderNavMode = 'livre',
    opcoes: OpcoesEntrada = {},
  ) {
    this.modoAtual = modoInicial;
    this.tauMs = opcoes.tauMs ?? TAU_NAVEGACAO_MS;
    this.piso = { alturaMin: opcoes.alturaMin, pisoZ: opcoes.pisoZ };
    this.agora = opcoes.agora ?? relogioPadrao;
    this.transicao = new TransicaoCamera(opcoes.transicaoMs ?? DURACAO_TRANSICAO_MS);
    this.livre = new NavegacaoLivre({
      camera: () => this.acoes.camera(),
      cena: () => this.acoes.cena?.() ?? null,
      aoCamera: (camera) => this.acoes.aoCamera(camera),
      coordenada: (evento) => this.coordenadaBuffer(evento),
      largura: () => this.larguraViewport,
      altura: () => this.alturaViewport,
      piso: this.piso,
      agora: this.agora,
    });
    // W28-C2: a casca pode restaurar o modo caminhada; o primeiro quadro acha o piso.
    if (modoInicial === 'caminhada') this.livre.definirCaminhada(true, false);
  }

  modo(): RenderNavMode {
    return this.modoAtual;
  }

  velocidadeBase(): number {
    return this.velocidade;
  }

  /** Ajusta a velocidade base (m/s) sem perder a pose nem o modo (F2.9). */
  definirVelocidadeBase(velocidade: number): void {
    if (!Number.isFinite(velocidade)) return;
    this.velocidade = Math.max(VELOCIDADE_MIN, Math.min(VELOCIDADE_MAX, velocidade));
  }

  temFoco(): boolean {
    return this.focado;
  }

  /** Troca de modo preservando a velocidade base e a pose; só a inércia/fase parada é zerada. */
  definirModo(modo: RenderNavMode): void {
    if (modo === this.modoAtual) return;
    if (this.modoAtual !== 'caminhada') this.modoVoo = this.modoAtual;
    this.modoAtual = modo;
    // Trocar de modo (Espaço) não pode perder uma tecla fisicamente pressionada: o `keyup` chega.
    this.pararGestos(true);
    this.acoes.aoModo(modo);
    // W28-C2: a caminhada mora dentro da navegação livre; entrar já põe os olhos no piso.
    this.livre.definirCaminhada(modo === 'caminhada');
  }

  /** Zera gesto, inércia e transição sem mexer no modo nem na pose; `manterTeclas` preserva o estado do teclado. */
  private pararGestos(manterTeclas = false): void {
    this.encerrarCeu();
    if (!manterTeclas) this.teclas.clear();
    this.arrastando = null;
    this.instantePonteiro = null;
    this.legadoExec.reiniciar();
    this.livre.reiniciar();
    this.transicao.cancelar();
  }

  definirFoco(focado: boolean): void {
    this.focado = focado;
    if (!focado) this.soltarTudo();
  }

  definirAlturaViewport(altura: number): void {
    if (Number.isFinite(altura) && altura > 0) this.alturaViewport = altura;
  }

  definirLarguraViewport(largura: number): void {
    if (Number.isFinite(largura) && largura > 0) this.larguraViewport = largura;
  }

  /** `Esc`/perda de foco: nenhuma tecla fica presa (`E6`). */
  soltarTudo(): void {
    this.shift = false;
    this.alt = false;
    this.ctrl = false;
    this.pararGestos();
  }

  aoKeyDown(evento: EventoTecla): boolean {
    if (evento.key === 'Shift') this.shift = true;
    if (evento.key === 'Alt') this.alt = true;
    if (evento.key === 'Control' || evento.ctrlKey === true) this.ctrl = true;
    if (emCampoEditavel(evento.target)) return false;
    if (!this.focado) return false;
    const tecla = teclaDe(evento);
    // Auto-repeat do SO: em livre/caminhada a tecla é estado (Set), então só garante o estado e
    // consome; nunca repete ação de borda (Espaço alternaria o modo a cada repetição).
    if (evento.repeat === true && (this.modoAtual === 'livre' || this.modoAtual === 'caminhada')) {
      return repeticaoDeEstado(evento, tecla, this.teclas, this.acoes.aoAtividade);
    }
    const ctrl = evento.ctrlKey === true || evento.metaKey === true;
    const slot = slotDeTecla(tecla);

    if (ctrl) {
      if (slot !== null) {
        evento.preventDefault();
        evento.stopPropagation();
        this.transicao.cancelar();
        this.acoes.aoSalvarVista?.(slot);
        return true;
      }
      if (tecla === 'enter') {
        evento.preventDefault();
        evento.stopPropagation();
        this.acoes.aoCapturar();
        return true;
      }
      // Ctrl+S/Z/Y continuam do app (`UI §6.4`); só as teclas de andar viram velocidade lenta.
      if (!TECLAS_CTRL_NAVEGACAO.has(tecla)) return false;
    }

    let consumida = TECLAS_NAVEGACAO.has(tecla) || TECLAS_FERRAMENTA.has(tecla);
    if (slot !== null) {
      const pose = this.acoes.vistaSalva?.(slot) ?? null;
      if (pose) this.iniciarTransicao(pose);
    } else if (tecla === 'f') this.enquadrar();
    else if (tecla === 'home') this.iniciarTransicao(this.acoes.cameraInicial());
    else if (tecla === 'p') this.acoes.aoPausar();
    else if (tecla === 'g') this.acoes.aoGaleria();
    else if (tecla === '?') this.acoes.aoAjuda();
    else if (tecla === 'escape') {
      if (this.transicao.ativa()) this.transicao.cancelar();
      else {
        if (this.modoAtual === 'fly') this.definirModo('orbit');
        this.acoes.aoEscapar();
      }
    } else if (tecla === ' ') {
      // W28-C2: alterna voo ↔ caminhada; os demais modos voltam como estavam.
      this.definirModo(this.modoAtual === 'caminhada' ? this.modoVoo : 'caminhada');
      this.acoes.aoAtividade?.();
    } else if (this.modoAtual === 'livre' || this.modoAtual === 'caminhada') {
      if (TECLAS_MOVIMENTO.has(tecla)) {
        this.transicao.cancelar();
        this.teclas.add(tecla);
        this.acoes.aoAtividade?.();
      }
      // `Q`/`E` andam no voo e não têm efeito na caminhada (o eixo vertical é da gravidade);
      // `+`/`-` continuam consumidos para não vazar para o editor (sem zoom no modo livre).
    } else if (this.modoAtual === 'fly') {
      this.teclas.add(tecla);
      const movida = teclaLegada('fly', this.acoes.camera(), tecla, this.alturaViewport, this.piso);
      if (movida) this.acoes.aoCamera(movida);
    } else {
      const movida = teclaLegada('orbit', this.acoes.camera(), tecla, this.alturaViewport, this.piso);
      if (movida) this.acoes.aoCamera(movida);
      else if (!TECLAS_FERRAMENTA.has(tecla)) consumida = false;
    }

    if (consumida) {
      evento.preventDefault();
      evento.stopPropagation();
      evento.stopImmediatePropagation?.();
    }
    return consumida;
  }

  aoKeyUp(evento: EventoTecla): void {
    if (evento.key === 'Shift') this.shift = false;
    if (evento.key === 'Alt') this.alt = false;
    if (evento.key === 'Control') this.ctrl = false;
    const tecla = teclaDe(evento);
    this.teclas.delete(tecla);
    if (emCampoEditavel(evento.target) || !this.focado) return;
    if (TECLAS_NAVEGACAO.has(tecla)) {
      evento.preventDefault();
      evento.stopPropagation();
    }
  }

  aoPonteiroDown(evento: EventoPonteiro): void {
    if (emCampoEditavel(evento.target)) return;
    if (evento.button !== 0 && evento.button !== 1 && evento.button !== 2) return;
    // O `preventDefault` abaixo impede o foco implícito do clique: sem isto, voltar de um painel
    // para o canvas deixaria o teclado morto (o rato andaria e o WASD não).
    this.alvoMontado?.focus?.();
    this.transicao.cancelar();
    this.ultimoX = evento.clientX;
    this.ultimoY = evento.clientY;
    this.ponteiro = evento.pointerId ?? -1;
    this.retangulo = this.alvoMontado?.getBoundingClientRect?.() ?? null;
    if (this.ponteiro >= 0) this.alvoMontado?.setPointerCapture?.(this.ponteiro);
    const atalho = this.acoes.aoCeu ? atalhoCeuDoEvento(evento) : null;
    if (atalho) {
      // W16c: o gesto de céu consome o arrasto; a câmera fica parada até soltar.
      this.arrastando = 'ceu';
      this.ceu = { tipo: atalho.tipo, px: 0 };
      this.acoes.aoCeu?.('inicio', atalho.tipo, 0);
      evento.preventDefault?.();
      evento.stopPropagation?.();
      return;
    }
    if (this.modoAtual === 'livre' || this.modoAtual === 'caminhada') {
      this.arrastando = 'livre';
      const ponto = this.coordenadaBuffer(evento);
      // Na caminhada `iniciar` escolhe olhar em qualquer botão (W28-C2).
      this.livre.iniciar(evento.button, ponto.x, ponto.y);
      this.acoes.aoAtividade?.();
      evento.preventDefault?.();
      evento.stopPropagation?.();
      return;
    }
    const olhar = this.modoAtual === 'fly' && (evento.button === 0 || evento.button === 2);
    this.arrastando = olhar ? 'olhar' : evento.button === 0 ? 'orbita' : 'pan';
    this.instantePonteiro = this.agora();
    this.legadoExec.reiniciarOrbita();
    evento.preventDefault?.();
  }

  aoPonteiroMove(evento: EventoPonteiro): void {
    if (!this.arrastando) return;
    if (this.arrastando === 'livre') {
      const ponto = this.coordenadaBuffer(evento);
      this.livre.mover(ponto.x, ponto.y);
      // O delta fica pendente até o quadro: acorda o rAF para ele compor com o teclado.
      this.acoes.aoAtividade?.();
      evento.preventDefault?.();
      return;
    }
    const dx = evento.clientX - this.ultimoX;
    const dy = evento.clientY - this.ultimoY;
    if (dx === 0 && dy === 0) return;
    this.ultimoX = evento.clientX;
    this.ultimoY = evento.clientY;
    if (this.arrastando === 'ceu' && this.ceu) {
      this.ceu.px += dx;
      this.acoes.aoCeu?.('arrasto', this.ceu.tipo, this.ceu.px);
      evento.preventDefault?.();
      evento.stopPropagation?.();
      return;
    }
    const agora = this.agora();
    const intervaloMs =
      this.instantePonteiro === null
        ? INTERVALO_NOMINAL_PONTEIRO_MS
        : Math.max(agora - this.instantePonteiro, INTERVALO_NOMINAL_PONTEIRO_MS / 4);
    this.instantePonteiro = agora;
    const camera = this.acoes.camera();
    if (this.arrastando === 'orbita') {
      const dAzimute = -dx * SENSIBILIDADE_ORBITA;
      const dElevacao = dy * SENSIBILIDADE_ORBITA;
      this.acoes.aoCamera(orbitar(camera, dx, dy, this.piso));
      this.legadoExec.definirInerciaOrbita(impulsoOrbita(dAzimute, dElevacao, intervaloMs));
    } else if (this.arrastando === 'pan') this.acoes.aoCamera(panOrbita(camera, dx, dy, this.alturaViewport, this.piso));
    else this.acoes.aoCamera(olhar(camera, -dx * SENSIBILIDADE_VOO, -dy * SENSIBILIDADE_VOO));
    evento.preventDefault?.();
  }

  aoPonteiroUp(evento?: EventoPonteiro): void {
    this.encerrarCeu();
    if (this.arrastando === 'livre') this.livre.soltar();
    this.arrastando = null;
    this.ponteiro = -1;
    this.instantePonteiro = null;
    if (this.modoAtual !== 'orbit') this.acoes.aoAtividade?.();
    if (evento) evento.preventDefault?.();
  }

  /** Solta o botão (ou perde o foco): entrega o `px` final e encerra o gesto de céu. */
  private encerrarCeu(): void {
    const ceu = this.ceu;
    if (!ceu) return;
    this.ceu = null;
    this.acoes.aoCeu?.('fim', ceu.tipo, ceu.px);
  }

  /**
   * Duplo clique: aproxima até `DISTANCIA_AO_PONTO` do ponto atingido, olhando para ele.
   * O ponto vem do BVH da W28-C1 (`pick.ts`); sem acerto, nada se move.
   */
  aoDuploClique(evento: EventoClique): boolean {
    if (emCampoEditavel(evento.target)) return false;
    const ponto = this.coordenadaBuffer(evento);
    const alvo = this.livre.pontoSob(ponto.x, ponto.y);
    if (!alvo) return false;
    this.iniciarTransicao(cameraParaPonto(this.acoes.camera(), alvo, { ...this.piso, distancia: DISTANCIA_AO_PONTO }));
    evento.preventDefault?.();
    evento.stopPropagation?.();
    return true;
  }

  aoRoda(evento: EventoRoda): void {
    if (emCampoEditavel(evento.target)) return;
    evento.preventDefault?.();
    this.transicao.cancelar();
    if (this.modoAtual === 'livre' || this.modoAtual === 'caminhada') {
      const ponto = coordenadaDaRoda(evento, this.retangulo, this.larguraViewport, this.alturaViewport);
      this.livre.roda(evento.deltaY, ponto.x, ponto.y);
      this.acoes.aoAtividade?.();
      return;
    }
    if (this.modoAtual === 'fly') {
      this.velocidade = ajustarVelocidadeRoda(this.velocidade, evento.deltaY);
      return;
    }
    const ponto = coordenadaDaRoda(evento, this.retangulo, this.larguraViewport, this.alturaViewport);
    const distanciaObstaculo = this.livre.distanciaSob(ponto.x, ponto.y);
    this.acoes.aoCamera(zoomOrbita(this.acoes.camera(), evento.deltaY, { ...this.piso, distanciaObstaculo }));
  }

  /**
   * Um quadro da navegação (a view chama no rAF). Devolve `true` enquanto ainda há movimento para
   * animar: no livre, tecla pressionada/gesto/inércia; no voo/órbita legados, o critério antigo.
   * `tauMs = 0` para na hora. No livre rato e teclado compõem **na mesma** pose (uma por quadro).
   */
  aoQuadro(dtMs: number): boolean {
    if (!this.focado || !(dtMs > 0)) return false;
    if (this.transicao.ativa()) {
      const pose = this.transicao.aoQuadro(dtMs);
      if (pose) this.acoes.aoCamera(pose);
      return this.transicao.ativa();
    }
    // O gesto de céu congela a câmera de propósito até soltar (W16c).
    if (this.arrastando === 'ceu') return false;
    if (this.modoAtual === 'livre' || this.modoAtual === 'caminhada') {
      return this.livre.quadro(
        dtMs,
        this.teclas,
        { shift: this.shift, alt: this.alt, ctrl: this.ctrl },
        this.velocidade,
      );
    }
    if (this.arrastando) return false;
    const camera = this.acoes.camera();
    const corrigida = elevarAoPiso(camera, { ...this.piso, moverAlvo: this.modoAtual !== 'orbit' });
    if (corrigida !== camera) this.acoes.aoCamera(corrigida);
    if (this.modoAtual === 'fly') return this.legadoExec.voo(this.contextoLegado(), dtMs);
    return this.legadoExec.orbita(this.contextoLegado(), dtMs);
  }

  private contextoLegado(): ContextoLegado {
    return {
      camera: () => this.acoes.camera(),
      aoCamera: (camera) => this.acoes.aoCamera(camera),
      teclas: () => this.teclas,
      modificadores: () => ({ shift: this.shift, alt: this.alt, ctrl: this.ctrl }),
      velocidade: () => this.velocidade,
      piso: this.piso,
      tauMs: this.tauMs,
    };
  }

  /** Registra os eventos no canvas e na janela (captura de teclado). */
  montar(alvo: AlvoCamera, janela: JanelaCamera): void {
    if (this.alvoMontado) return;
    this.alvoMontado = alvo;
    if (alvo.ownerDocument && alvo.ownerDocument.activeElement === alvo) this.focado = true;
    this.ouvintes = montarOuvintes(alvo, janela, this);
  }

  desmontar(): void {
    removerOuvintes(this.ouvintes);
    this.ouvintes = [];
    this.alvoMontado = null;
    this.soltarTudo();
  }

  private enquadrar(): void {
    const caixa = this.acoes.caixa();
    if (caixa) this.iniciarTransicao(enquadrarCaixa(this.acoes.camera(), caixa, this.larguraViewport / this.alturaViewport, this.piso));
  }

  /** Inicia uma transição de pose e liga o rAF da view (a câmera sai por `aoCamera` em `aoQuadro`). */
  private iniciarTransicao(para: SceneCamera): void {
    // Não limpa `teclas`: se o dono ainda segura W, o andar volta assim que a transição termina.
    this.legadoExec.reiniciar();
    // `reiniciar` também zera o pé da caminhada: o próximo quadro sonda o piso na pose nova.
    this.livre.reiniciar();
    this.transicao.iniciar(this.acoes.camera(), para);
    this.acoes.aoAtividade?.();
  }

  /** Converte o ponteiro (CSS) para pixels do buffer; sem retângulo, o teste usa os valores crus. */
  private coordenadaBuffer(evento: { clientX: number; clientY: number }): { x: number; y: number } {
    return coordenadaNoBuffer(evento, this.retangulo, this.larguraViewport, this.alturaViewport);
  }
}

/** Cria a entrada e monta no canvas; devolve o controlador para a view desmontar. */
export function montarEntradaCamera(
  alvo: AlvoCamera,
  janela: JanelaCamera,
  acoes: AcoesEntradaCamera,
  modoInicial: RenderNavMode = 'livre',
  opcoes: OpcoesEntrada = {},
): EntradaCamera {
  const entrada = new EntradaCamera(acoes, modoInicial, opcoes);
  entrada.montar(alvo, janela);
  return entrada;
}
