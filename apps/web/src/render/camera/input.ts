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
 * O movimento roda em `aoQuadro(dt)` (a view chama no rAF) e a câmera sai por `aoCamera`, sem React
 * e sem `setState` por frame.
 */

import type { RenderNavMode } from '../session/types.ts';
import {
  panOrbita,
  orbitar,
  zoomOrbita,
  enquadrarCaixa,
  vec3,
  SENSIBILIDADE_ORBITA,
} from './orbit.ts';
import {
  ajustarVelocidadeRoda,
  olhar,
  VELOCIDADE_MAX,
  VELOCIDADE_MIN,
  VELOCIDADE_PADRAO,
} from './fly.ts';
import { inerciaParada, TAU_INERCIA_MS, type EstadoInercia } from './inercia.ts';
import { elevarAoPiso, type OpcoesPiso } from './piso.ts';
import { atalhoCeuDoEvento, type TipoCeu } from './atalhosCeu.ts';
import {
  coordenadaDaRoda,
  coordenadaNoBuffer,
  emCampoEditavel,
  teclaDe,
  TECLAS_FERRAMENTA,
  TECLAS_NAVEGACAO,
  TECLAS_CTRL_NAVEGACAO,
  TECLAS_MOVIMENTO,
  type AlvoCamera,
  type EventoPonteiro,
  type EventoRoda,
  type EventoTecla,
  type JanelaCamera,
  type RetanguloAlvo,
} from './eventos.ts';
import {
  impulsoOrbita,
  olharPorTeclaLegado,
  panPorTeclaLegado,
  quadroOrbitaLegado,
  quadroVooLegado,
} from './legado.ts';
import { NavegacaoLivre } from './navegacaoLivre.ts';
import type { AcoesEntradaCamera, OpcoesEntrada } from './tiposEntrada.ts';

export { emCampoEditavel, TECLAS_FERRAMENTA, TECLAS_NAVEGACAO } from './eventos.ts';
export type {
  AlvoCamera,
  EventoPonteiro,
  EventoRoda,
  EventoTecla,
  JanelaCamera,
  RetanguloAlvo,
} from './eventos.ts';
export type { AcoesEntradaCamera, OpcoesEntrada } from './tiposEntrada.ts';

const TECLA_ORBITA = '1';
const TECLA_VOO = '2';
const PASSO_ZOOM = 140;
const SENSIBILIDADE_VOO = 0.003;
/** Intervalo nominal entre eventos de ponteiro quando o relógio não avançou (ms). */
const INTERVALO_NOMINAL_PONTEIRO_MS = 1000 / 60;

const relogioPadrao = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Estado da entrada: modo, foco, botões e teclas pressionadas. Sem DOM obrigatório (testável). */
export class EntradaCamera {
  private modoAtual: RenderNavMode;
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
  private velocidadeAtual = 0;
  private inerciaVoo = vec3();
  private inerciaOrbita: EstadoInercia = inerciaParada();
  private instantePonteiro: number | null = null;
  private readonly tauMs: number;
  private readonly piso: OpcoesPiso;
  private readonly agora: () => number;
  private readonly livre: NavegacaoLivre;
  private alvoMontado: AlvoCamera | null = null;
  private ouvintes: Array<{ alvo: AlvoCamera | JanelaCamera; tipo: string; fn: (evento: never) => void; opcoes?: unknown }> = [];

  constructor(
    private readonly acoes: AcoesEntradaCamera,
    modoInicial: RenderNavMode = 'livre',
    opcoes: OpcoesEntrada = {},
  ) {
    this.modoAtual = modoInicial;
    this.tauMs = opcoes.tauMs ?? TAU_INERCIA_MS;
    this.piso = { alturaMin: opcoes.alturaMin, pisoZ: opcoes.pisoZ };
    this.agora = opcoes.agora ?? relogioPadrao;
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
    this.modoAtual = modo;
    this.teclas.clear();
    this.encerrarCeu();
    this.arrastando = null;
    this.velocidadeAtual = 0;
    this.inerciaVoo = vec3();
    this.inerciaOrbita = inerciaParada();
    this.instantePonteiro = null;
    this.livre.reiniciar();
    this.acoes.aoModo(modo);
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
    this.encerrarCeu();
    this.teclas.clear();
    this.shift = false;
    this.alt = false;
    this.ctrl = false;
    this.arrastando = null;
    this.instantePonteiro = null;
    this.velocidadeAtual = 0;
    this.inerciaVoo = vec3();
    this.inerciaOrbita = inerciaParada();
    this.livre.reiniciar();
  }

  aoKeyDown(evento: EventoTecla): boolean {
    if (evento.key === 'Shift') this.shift = true;
    if (evento.key === 'Alt') this.alt = true;
    if (evento.key === 'Control' || evento.ctrlKey === true) this.ctrl = true;
    if (emCampoEditavel(evento.target)) return false;
    if (!this.focado) return false;
    const tecla = teclaDe(evento);
    const ctrl = evento.ctrlKey === true || evento.metaKey === true;

    if (ctrl) {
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
    if (tecla === TECLA_ORBITA) this.definirModo('orbit');
    else if (tecla === TECLA_VOO) this.definirModo('fly');
    else if (tecla === 'f') this.enquadrar();
    else if (tecla === 'home') this.acoes.aoCamera(this.acoes.cameraInicial());
    else if (tecla === 'p') this.acoes.aoPausar();
    else if (tecla === 'g') this.acoes.aoGaleria();
    else if (tecla === '?') this.acoes.aoAjuda();
    else if (tecla === 'escape') {
      if (this.modoAtual === 'fly') this.definirModo('orbit');
      this.acoes.aoEscapar();
    } else if (this.modoAtual === 'livre') {
      if (TECLAS_MOVIMENTO.has(tecla)) {
        this.teclas.add(tecla);
        this.acoes.aoAtividade?.();
      }
      // `+`/`-` continuam consumidos para não vazar para o editor (sem zoom no modo livre).
    } else if (this.modoAtual === 'fly') {
      this.teclas.add(tecla);
      if (tecla === 'arrowleft' || tecla === 'arrowright' || tecla === 'arrowup' || tecla === 'arrowdown') {
        this.olharPorTecla(tecla);
      }
    } else if (tecla === 'arrowleft' || tecla === 'arrowright' || tecla === 'arrowup' || tecla === 'arrowdown') {
      this.panPorTecla(tecla);
    } else if (tecla === '+' || tecla === '=') {
      this.acoes.aoCamera(zoomOrbita(this.acoes.camera(), -PASSO_ZOOM));
    } else if (tecla === '-' || tecla === '_') {
      this.acoes.aoCamera(zoomOrbita(this.acoes.camera(), PASSO_ZOOM));
    } else if (!TECLAS_FERRAMENTA.has(tecla)) {
      consumida = false;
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
    if (this.modoAtual === 'livre') {
      this.arrastando = 'livre';
      const ponto = this.coordenadaBuffer(evento);
      this.livre.iniciar(evento.button, ponto.x, ponto.y);
      this.acoes.aoAtividade?.();
      evento.preventDefault?.();
      evento.stopPropagation?.();
      return;
    }
    const olhar = this.modoAtual === 'fly' && (evento.button === 0 || evento.button === 2);
    this.arrastando = olhar ? 'olhar' : evento.button === 0 ? 'orbita' : 'pan';
    this.instantePonteiro = this.agora();
    this.inerciaOrbita = inerciaParada();
    evento.preventDefault?.();
  }

  aoPonteiroMove(evento: EventoPonteiro): void {
    if (!this.arrastando) return;
    if (this.arrastando === 'livre') {
      const ponto = this.coordenadaBuffer(evento);
      this.livre.mover(ponto.x, ponto.y);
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
      this.inerciaOrbita = impulsoOrbita(dAzimute, dElevacao, intervaloMs);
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

  aoRoda(evento: EventoRoda): void {
    if (emCampoEditavel(evento.target)) return;
    evento.preventDefault?.();
    if (this.modoAtual === 'livre') {
      const ponto = this.coordenadaRoda(evento);
      this.livre.roda(evento.deltaY, ponto.x, ponto.y);
      this.acoes.aoAtividade?.();
      return;
    }
    if (this.modoAtual === 'fly') {
      this.velocidade = ajustarVelocidadeRoda(this.velocidade, evento.deltaY);
      return;
    }
    this.acoes.aoCamera(zoomOrbita(this.acoes.camera(), evento.deltaY, this.piso));
  }

  /**
   * Um quadro da navegação (a view chama no rAF). Devolve `true` enquanto ainda há movimento para
   * animar: no livre, tecla pressionada/inércia; no voo/órbita legados, o mesmo critério antigo.
   * `tauMs = 0` para na hora.
   */
  aoQuadro(dtMs: number): boolean {
    if (!this.focado || this.arrastando || !(dtMs > 0)) return false;
    const camera = this.acoes.camera();
    const corrigida = elevarAoPiso(camera, { ...this.piso, moverAlvo: this.modoAtual !== 'orbit' });
    if (corrigida !== camera) this.acoes.aoCamera(corrigida);
    if (this.modoAtual === 'livre') {
      return this.livre.quadro(
        dtMs,
        this.teclas,
        { shift: this.shift, alt: this.alt, ctrl: this.ctrl },
        this.velocidade,
      );
    }
    if (this.modoAtual === 'fly') return this.quadroVoo(dtMs);
    return this.quadroOrbita(dtMs);
  }

  private quadroVoo(dtMs: number): boolean {
    const camera = this.acoes.camera();
    const resultado = quadroVooLegado(
      camera,
      this.inerciaVoo,
      this.teclas,
      dtMs,
      this.velocidade,
      this.velocidadeAtual,
      { shift: this.shift, alt: this.alt, ctrl: this.ctrl },
      { ...this.piso, tauMs: this.tauMs },
    );
    this.inerciaVoo = resultado.estado;
    this.velocidadeAtual = resultado.velocidadeAtual;
    if (resultado.camera !== camera) this.acoes.aoCamera(resultado.camera);
    return resultado.continua;
  }

  private quadroOrbita(dtMs: number): boolean {
    const camera = this.acoes.camera();
    const resultado = quadroOrbitaLegado(camera, this.inerciaOrbita, dtMs, {
      ...this.piso,
      tauMs: this.tauMs,
    });
    this.inerciaOrbita = resultado.estado;
    if (resultado.camera !== camera) this.acoes.aoCamera(resultado.camera);
    return resultado.continua;
  }

  /** Registra os eventos no canvas e na janela (captura de teclado). */
  montar(alvo: AlvoCamera, janela: JanelaCamera): void {
    if (this.alvoMontado) return;
    this.alvoMontado = alvo;
    if (alvo.ownerDocument && alvo.ownerDocument.activeElement === alvo) this.focado = true;
    this.escutar(alvo, 'pointerdown', (e) => this.aoPonteiroDown(e as EventoPonteiro));
    this.escutar(alvo, 'pointermove', (e) => this.aoPonteiroMove(e as EventoPonteiro));
    this.escutar(alvo, 'pointerup', (e) => this.aoPonteiroUp(e as EventoPonteiro));
    this.escutar(alvo, 'pointercancel', () => this.aoPonteiroUp());
    this.escutar(alvo, 'wheel', (e) => this.aoRoda(e as EventoRoda), { passive: false });
    this.escutar(alvo, 'focus', () => this.definirFoco(true));
    this.escutar(alvo, 'blur', () => this.definirFoco(false));
    this.escutar(janela, 'keydown', (e) => this.aoKeyDown(e as EventoTecla), true);
    this.escutar(janela, 'keyup', (e) => this.aoKeyUp(e as EventoTecla), true);
    this.escutar(janela, 'blur', () => this.soltarTudo());
  }

  desmontar(): void {
    for (const ouvinte of this.ouvintes) {
      ouvinte.alvo.removeEventListener?.(ouvinte.tipo, ouvinte.fn, ouvinte.opcoes);
    }
    this.ouvintes = [];
    this.alvoMontado = null;
    this.soltarTudo();
  }

  private escutar(alvo: AlvoCamera | JanelaCamera, tipo: string, fn: (evento: never) => void, opcoes?: unknown): void {
    (alvo as AlvoCamera).addEventListener(tipo, fn, opcoes);
    this.ouvintes.push({ alvo, tipo, fn, opcoes });
  }

  private enquadrar(): void {
    const caixa = this.acoes.caixa();
    if (caixa) this.acoes.aoCamera(enquadrarCaixa(this.acoes.camera(), caixa, 16 / 9, this.piso));
  }

  private panPorTecla(tecla: string): void {
    this.acoes.aoCamera(panPorTeclaLegado(this.acoes.camera(), tecla, this.alturaViewport, this.piso));
  }

  private olharPorTecla(tecla: string): void {
    this.acoes.aoCamera(olharPorTeclaLegado(this.acoes.camera(), tecla));
  }

  /** Converte o ponteiro (CSS) para pixels do buffer; sem retângulo, o teste usa os valores crus. */
  private coordenadaBuffer(evento: { clientX: number; clientY: number }): { x: number; y: number } {
    return coordenadaNoBuffer(evento, this.retangulo, this.larguraViewport, this.alturaViewport);
  }

  private coordenadaRoda(evento: EventoRoda): { x: number; y: number } {
    return coordenadaDaRoda(evento, this.retangulo, this.larguraViewport, this.alturaViewport);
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
