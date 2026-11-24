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
 * O movimento do voo roda em `aoQuadro(dt)` (a view chama no rAF); a órbita responde direto ao
 * ponteiro. Em ambos os casos a câmera sai por `aoCamera`, sem React e sem `setState` por frame.
 */

import type { SceneCamera } from '@hestia/plugin-api';
import type { RenderNavMode } from '../session/types.ts';
import { panOrbita, orbitar, orbitarPorAngulo, zoomOrbita, enquadrarCaixa, comprimento, escalar, subtrair, vec3, SENSIBILIDADE_ORBITA, type Caixa3 } from './orbit.ts';
import { ajustarVelocidadeRoda, baseDaCamera, multiplicadorDeVelocidade, olhar, velocidadeSuavizada, voarInercial, VELOCIDADE_MAX, VELOCIDADE_MIN, VELOCIDADE_PADRAO } from './fly.ts';
import { inerciaParada, passoInercia, TAU_INERCIA_MS, type EstadoInercia } from './inercia.ts';
import { deslocarComPiso, elevarAoPiso, type OpcoesPiso } from './piso.ts';
import { atalhoCeuDoEvento, type FaseCeu, type TipoCeu } from './atalhosCeu.ts';

/** Teclas que a view consome; as demais seguem para os atalhos globais do app. */
export const TECLAS_NAVEGACAO: ReadonlySet<string> = new Set([
  'w', 's', 'a', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '+', '-', '=', '_',
  '1', '2', 'f', 'home', 'p', 'g', 'escape', '?',
]);
/** Teclas de ferramenta do editor que nunca podem escapar da view (`UI §6.4`). */
export const TECLAS_FERRAMENTA: ReadonlySet<string> = new Set(['w', 'd', 'a', 's', 'q', 'e', 'f', 'p', 'g', '1', '2']);

export interface EventoTecla {
  key: string;
  code?: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  target?: unknown;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation?(): void;
}

export interface EventoPonteiro {
  button: number;
  clientX: number;
  clientY: number;
  pointerId?: number;
  target?: unknown;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  preventDefault?(): void;
  stopPropagation?(): void;
}

export interface EventoRoda {
  deltaY: number;
  target?: unknown;
  preventDefault?(): void;
}

export interface AlvoCamera {
  addEventListener(tipo: string, ouvinte: (evento: never) => void, opcoes?: unknown): void;
  removeEventListener?(tipo: string, ouvinte: (evento: never) => void, opcoes?: unknown): void;
  ownerDocument?: { activeElement?: unknown } | null;
  setPointerCapture?(id: number): void;
  focus?(): void;
}

export interface JanelaCamera {
  addEventListener(tipo: string, ouvinte: (evento: never) => void, opcoes?: unknown): void;
  removeEventListener?(tipo: string, ouvinte: (evento: never) => void, opcoes?: unknown): void;
}

export interface OpcoesEntrada extends OpcoesPiso {
  /** τ da inércia ao soltar o botão/tecla (ms); `0` desliga. */
  tauMs?: number;
  /** Relógio monotônico (ms) para a velocidade angular do arrasto; testes injetam um falso. */
  agora?: () => number;
}

export interface AcoesEntradaCamera {
  camera(): SceneCamera;
  modo(): RenderNavMode;
  cameraInicial(): SceneCamera;
  caixa(): Caixa3 | null;
  aoCamera(camera: SceneCamera): void;
  aoModo(modo: RenderNavMode): void;
  aoPausar(): void;
  aoGaleria(): void;
  aoCapturar(): void;
  aoAjuda(): void;
  /** `Esc`: a view decide entre sair do voo, fechar a galeria ou voltar de `done`. */
  aoEscapar(): void;
  /**
   * Ajuste ao vivo de hora/data/norte com Shift + botão direito (W16c). Presente = a combinação
   * consome o arrasto e a câmera não se move; `px` é o acumulado desde o `pointerdown`.
   */
  aoCeu?: (fase: FaseCeu, tipo: TipoCeu, px: number) => void;
}

const TECLA_ORBITA = '1';
const TECLA_VOO = '2';
const PASSO_PAN_PX = 28;
const PASSO_ZOOM = 140;
const PASSO_OLHAR = 0.035;
const SENSIBILIDADE_VOO = 0.003;
/** Velocidade angular/linear abaixo da qual a inércia já parou (m/s ou rad/s). */
const INERCIA_PARADA = 1e-4;
/** Intervalo nominal entre eventos de ponteiro quando o relógio não avançou (ms). */
const INTERVALO_NOMINAL_PONTEIRO_MS = 1000 / 60;

const relogioPadrao = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.toLowerCase() : '';
}

/** `true` para campos de texto e sliders — onde `WASD` não pode mover a câmera (`UI §6.2/§6.4`). */
export function emCampoEditavel(alvo: unknown): boolean {
  if (alvo === null || typeof alvo !== 'object') return false;
  const elemento = alvo as Record<string, unknown>;
  const tag = texto(elemento.tagName).toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') return true;
  if (elemento.isContentEditable === true) return true;
  const ler = elemento.getAttribute;
  const papel = typeof ler === 'function' ? texto((ler as (nome: string) => unknown).call(elemento, 'role')) : '';
  return papel === 'slider' || papel === 'spinbutton' || papel === 'textbox';
}

function teclaDe(evento: EventoTecla): string {
  const bruta = evento.key ?? '';
  if (bruta === ' ') return ' ';
  return bruta.length === 1 ? bruta.toLowerCase() : bruta.toLowerCase();
}

/** Estado da entrada: modo, foco, botões e teclas pressionadas. Sem DOM obrigatório (testável). */
export class EntradaCamera {
  private modoAtual: RenderNavMode;
  private focado = false;
  private arrastando: 'orbita' | 'pan' | 'olhar' | 'ceu' | null = null;
  private ceu: { tipo: TipoCeu; px: number } | null = null;
  private ultimoX = 0;
  private ultimoY = 0;
  private ponteiro = -1;
  private alturaViewport = 1080;
  private teclas = new Set<string>();
  private shift = false;
  private alt = false;
  private velocidade = VELOCIDADE_PADRAO;
  private velocidadeAtual = 0;
  private inerciaVoo = vec3();
  private inerciaOrbita: EstadoInercia = inerciaParada();
  private instantePonteiro: number | null = null;
  private readonly tauMs: number;
  private readonly piso: OpcoesPiso;
  private readonly agora: () => number;
  private alvoMontado: AlvoCamera | null = null;
  private ouvintes: Array<{ alvo: AlvoCamera | JanelaCamera; tipo: string; fn: (evento: never) => void; opcoes?: unknown }> = [];

  constructor(
    private readonly acoes: AcoesEntradaCamera,
    modoInicial: RenderNavMode = 'orbit',
    opcoes: OpcoesEntrada = {},
  ) {
    this.modoAtual = modoInicial;
    this.tauMs = opcoes.tauMs ?? TAU_INERCIA_MS;
    this.piso = { alturaMin: opcoes.alturaMin, pisoZ: opcoes.pisoZ };
    this.agora = opcoes.agora ?? relogioPadrao;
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
    this.acoes.aoModo(modo);
  }

  definirFoco(focado: boolean): void {
    this.focado = focado;
    if (!focado) this.soltarTudo();
  }

  definirAlturaViewport(altura: number): void {
    if (Number.isFinite(altura) && altura > 0) this.alturaViewport = altura;
  }

  /** `Esc`/perda de foco: nenhuma tecla fica presa (`E6`). */
  soltarTudo(): void {
    this.encerrarCeu();
    this.teclas.clear();
    this.shift = false;
    this.alt = false;
    this.arrastando = null;
    this.instantePonteiro = null;
    this.velocidadeAtual = 0;
    this.inerciaVoo = vec3();
    this.inerciaOrbita = inerciaParada();
  }

  aoKeyDown(evento: EventoTecla): boolean {
    if (evento.key === 'Shift') this.shift = true;
    if (evento.key === 'Alt') this.alt = true;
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
      // Ctrl+S/Z/Y continuam do app (`UI §6.4`).
      return false;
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
    // Teclas de ferramenta (`w`, `d`…) são consumidas mesmo sem ação na órbita: o editor não as vê.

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
    const olhar = this.modoAtual === 'fly' && (evento.button === 0 || evento.button === 2);
    this.arrastando = olhar ? 'olhar' : evento.button === 0 ? 'orbita' : 'pan';
    this.instantePonteiro = this.agora();
    this.inerciaOrbita = inerciaParada();
    evento.preventDefault?.();
  }

  aoPonteiroMove(evento: EventoPonteiro): void {
    if (!this.arrastando) return;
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
      this.inerciaOrbita = {
        velocidade: escalar(vec3(dAzimute, dElevacao, 0), 1000 / intervaloMs),
        deslocamento: vec3(),
      };
    } else if (this.arrastando === 'pan') this.acoes.aoCamera(panOrbita(camera, dx, dy, this.alturaViewport, this.piso));
    else this.acoes.aoCamera(olhar(camera, -dx * SENSIBILIDADE_VOO, -dy * SENSIBILIDADE_VOO));
    evento.preventDefault?.();
  }

  aoPonteiroUp(evento?: EventoPonteiro): void {
    this.encerrarCeu();
    this.arrastando = null;
    this.ponteiro = -1;
    this.instantePonteiro = null;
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
    if (this.modoAtual === 'fly') {
      this.velocidade = ajustarVelocidadeRoda(this.velocidade, evento.deltaY);
      return;
    }
    this.acoes.aoCamera(zoomOrbita(this.acoes.camera(), evento.deltaY, this.piso));
  }

  /**
   * Um quadro da navegação (a view chama no rAF). No voo, sem tecla pressionada o estado desliza e
   * para pela inércia; na órbita, o arrasto solto continua girando e para. `tauMs = 0` para na hora.
   */
  aoQuadro(dtMs: number): void {
    if (!this.focado || this.arrastando || !(dtMs > 0)) return;
    const camera = this.acoes.camera();
    const corrigida = elevarAoPiso(camera, { ...this.piso, moverAlvo: this.modoAtual === 'fly' });
    if (corrigida !== camera) this.acoes.aoCamera(corrigida);
    if (this.modoAtual === 'fly') this.quadroVoo(dtMs);
    else this.quadroOrbita(dtMs);
  }

  private quadroVoo(dtMs: number): void {
    const camera = this.acoes.camera();
    const eixos = {
      frente: (this.teclas.has('w') ? 1 : 0) - (this.teclas.has('s') ? 1 : 0),
      direita: (this.teclas.has('d') ? 1 : 0) - (this.teclas.has('a') ? 1 : 0),
      cima: (this.teclas.has('e') ? 1 : 0) - (this.teclas.has('q') ? 1 : 0),
    };
    const pressionado = eixos.frente !== 0 || eixos.direita !== 0 || eixos.cima !== 0;
    if (!pressionado && comprimento(this.inerciaVoo) < INERCIA_PARADA) {
      this.inerciaVoo = vec3();
      this.velocidadeAtual = 0;
      return;
    }
    if (pressionado) {
      const alvo = this.velocidade * multiplicadorDeVelocidade(this.shift, this.alt);
      this.velocidadeAtual = velocidadeSuavizada(this.velocidadeAtual || alvo, alvo, dtMs);
    }
    const resultado = voarInercial(
      camera,
      { velocidade: this.inerciaVoo, deslocamento: vec3() },
      eixos,
      dtMs / 1000,
      this.velocidadeAtual,
      { ...this.piso, tauMs: this.tauMs },
    );
    this.inerciaVoo = resultado.estado.velocidade;
    this.velocidadeAtual = comprimento(this.inerciaVoo);
    if (resultado.camera !== camera) this.acoes.aoCamera(resultado.camera);
  }

  private quadroOrbita(dtMs: number): void {
    if (comprimento(this.inerciaOrbita.velocidade) < INERCIA_PARADA) {
      this.inerciaOrbita = inerciaParada();
      return;
    }
    const camera = this.acoes.camera();
    const passo = passoInercia(this.inerciaOrbita, vec3(), dtMs / 1000, this.tauMs);
    this.inerciaOrbita = passo;
    if (comprimento(passo.deslocamento) < 1e-12) return;
    const girada = orbitarPorAngulo(camera, passo.deslocamento.x, passo.deslocamento.y);
    const { camera: movida } = deslocarComPiso(camera, subtrair(girada.position, camera.position), {
      ...this.piso,
      moverAlvo: false,
    });
    this.acoes.aoCamera({ ...girada, position: movida.position });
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
    const camera = this.acoes.camera();
    const dx = tecla === 'arrowleft' ? PASSO_PAN_PX : tecla === 'arrowright' ? -PASSO_PAN_PX : 0;
    const dy = tecla === 'arrowup' ? PASSO_PAN_PX : tecla === 'arrowdown' ? -PASSO_PAN_PX : 0;
    this.acoes.aoCamera(panOrbita(camera, dx, dy, this.alturaViewport, this.piso));
  }

  private olharPorTecla(tecla: string): void {
    const camera = this.acoes.camera();
    const dyaw = tecla === 'arrowleft' ? -PASSO_OLHAR : tecla === 'arrowright' ? PASSO_OLHAR : 0;
    const dpitch = tecla === 'arrowup' ? PASSO_OLHAR : tecla === 'arrowdown' ? -PASSO_OLHAR : 0;
    this.acoes.aoCamera(olhar(camera, dyaw, dpitch));
  }
}

/** Cria a entrada e monta no canvas; devolve o controlador para a view desmontar. */
export function montarEntradaCamera(
  alvo: AlvoCamera,
  janela: JanelaCamera,
  acoes: AcoesEntradaCamera,
  modoInicial: RenderNavMode = 'orbit',
  opcoes: OpcoesEntrada = {},
): EntradaCamera {
  const entrada = new EntradaCamera(acoes, modoInicial, opcoes);
  entrada.montar(alvo, janela);
  return entrada;
}

/** Base da câmera exposta para o HUD (velocidade/direção sem recalcular no componente). */
export function baseParaHud(camera: SceneCamera): ReturnType<typeof baseDaCamera> {
  return baseDaCamera(camera);
}
