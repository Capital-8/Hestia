/**
 * Associação entrada → revisão de câmera → quadro na tela.
 *
 * Um único relógio (`performance.now`, o mesmo de `event.timeStamp`). Do motor vêm só durações.
 * O fim de uma amostra é o `requestAnimationFrame` seguinte ao desenho: **não inclui o monitor**.
 * Anéis de tamanho fixo; nada é alocado por quadro.
 */
import { TECLAS_MOVIMENTO } from '../camera/eventos.ts';
import type { EventoMedido, QuadroMedido, Sonda } from './sonda.ts';

export const ETAPAS = ['envio', 'transporte', 'espera', 'desenho', 'publica', 'exibicao'] as const;
export type Etapa = (typeof ETAPAS)[number];
export const COLUNAS = ['origem', 'fim', 'total', ...ETAPAS, 'nivel', 'escala', 'largura', 'altura'] as const;
export type Coluna = (typeof COLUNAS)[number];
export type Amostra = Record<Coluna, number>;

export const CAPACIDADE_AMOSTRAS = 2048;
const CAPACIDADE_PENDENTES = 128;
const CAPACIDADE_QUADROS = 2048;
/** Entrada sem pose nova em seguida deixa de valer. */
const VALIDADE_ENTRADA_MS = 500;
const VALIDADE_ORIGEM_MS = 2_000;
/** Revisão sem quadro depois disto (prévia parada/oculta) é descartada. */
export const VALIDADE_PENDENTE_MS = 10_000;

export interface RelogioMedidor {
  agora(): number;
  proximoQuadro(fn: () => void): void;
}

export const relogioDoNavegador: RelogioMedidor = {
  agora: () => performance.now(),
  proximoQuadro: (fn) => {
    requestAnimationFrame(fn);
  },
};

export class MedidorAtraso implements Sonda {
  /** Chamado quando a pessoa mexe (evento confiável): o roteiro para. */
  aoMexer: (() => void) | null = null;

  private entradaEm = Number.NaN;
  private origem = Number.NaN;
  private ultimaRev = 0;

  private readonly pRev = new Float64Array(CAPACIDADE_PENDENTES);
  private readonly pOrigem = new Float64Array(CAPACIDADE_PENDENTES);
  private readonly pEnvio = new Float64Array(CAPACIDADE_PENDENTES);
  private pInicio = 0;
  private pTotal = 0;

  private readonly dados = COLUNAS.map(() => new Float64Array(CAPACIDADE_AMOSTRAS));
  private amostras = 0;
  private readonly quadros = new Float64Array(CAPACIDADE_QUADROS);
  private nQuadros = 0;

  // Último quadro desenhado à espera do próximo `requestAnimationFrame` (é o que vai à tela).
  private agendado = false;
  private qRev = 0;
  private qChegada = 0;
  private qLargura = 0;
  private qAltura = 0;
  private qMotor: QuadroMedido['motor'];

  constructor(private readonly relogio: RelogioMedidor = relogioDoNavegador) {}

  entrada(evento: EventoMedido): void {
    if (evento.isTrusted === true) this.aoMexer?.();
    if (evento.type === 'pointerdown') return;
    if (evento.type === 'pointermove' && !evento.buttons) return;
    if (evento.type === 'keydown' && (evento.repeat || !TECLAS_MOVIMENTO.has((evento.key ?? '').toLowerCase()))) return;
    const agora = this.relogio.agora();
    const carimbo = evento.timeStamp;
    // Motor de página antigo usa época em `timeStamp`: fora do relógio, vale o agora.
    const t = carimbo !== undefined && Math.abs(agora - carimbo) < 10_000 ? carimbo : agora;
    if (!(t - this.entradaEm <= VALIDADE_ENTRADA_MS)) this.entradaEm = t;
  }

  mudouCamera(): void {
    const agora = this.relogio.agora();
    // A origem é a mais antiga ainda não enviada: uma revisão agrupa várias entradas.
    if (!(agora - this.origem <= VALIDADE_ORIGEM_MS)) {
      this.origem = agora - this.entradaEm <= VALIDADE_ENTRADA_MS ? this.entradaEm : agora;
    }
    this.entradaEm = Number.NaN;
  }

  enviada(cameraRev: number): void {
    // Sessão nova recomeça a contagem: as pendentes antigas não valem.
    if (cameraRev <= this.ultimaRev) this.pTotal = 0;
    this.ultimaRev = cameraRev;
    if (Number.isNaN(this.origem)) return;
    if (this.pTotal === CAPACIDADE_PENDENTES) this.soltarPendente();
    const i = (this.pInicio + this.pTotal) % CAPACIDADE_PENDENTES;
    this.pRev[i] = cameraRev;
    this.pOrigem[i] = this.origem;
    this.pEnvio[i] = this.relogio.agora();
    this.pTotal += 1;
    this.origem = Number.NaN;
  }

  chegou(): number {
    return this.relogio.agora();
  }

  desenhado(quadro: QuadroMedido, chegada: number): void {
    const rev = quadro.cameraRev ?? 0;
    // Um quadro antigo que chega depois não rebaixa a revisão já à espera.
    if (!this.agendado || rev >= this.qRev) {
      this.qRev = rev;
      this.qChegada = chegada;
      this.qLargura = quadro.width;
      this.qAltura = quadro.height;
      this.qMotor = quadro.motor;
    }
    if (this.agendado) return;
    this.agendado = true;
    this.relogio.proximoQuadro(this.naTela);
  }

  private readonly naTela = (): void => {
    this.agendado = false;
    const fim = this.relogio.agora();
    this.quadros[this.nQuadros % CAPACIDADE_QUADROS] = fim;
    this.nQuadros += 1;
    while (this.pTotal > 0) {
      const i = this.pInicio;
      const origem = this.pOrigem[i]!;
      if (fim - origem <= VALIDADE_PENDENTE_MS) {
        if (this.pRev[i]! > this.qRev) break;
        this.registrar(this.pRev[i]!, origem, this.pEnvio[i]!, fim);
      }
      this.soltarPendente();
    }
  };

  private soltarPendente(): void {
    this.pInicio = (this.pInicio + 1) % CAPACIDADE_PENDENTES;
    this.pTotal -= 1;
  }

  private registrar(rev: number, origem: number, envio: number, fim: number): void {
    const i = this.amostras % CAPACIDADE_AMOSTRAS;
    // As etapas só se separam quando o quadro é exatamente o desta revisão.
    const motor = rev === this.qRev ? this.qMotor : undefined;
    const exata = rev === this.qRev;
    this.gravar(i, 'origem', origem);
    this.gravar(i, 'fim', fim);
    this.gravar(i, 'total', fim - origem);
    this.gravar(i, 'envio', envio - origem);
    this.gravar(i, 'espera', motor ? motor.esperaMs : Number.NaN);
    this.gravar(i, 'desenho', motor ? motor.desenhoMs : Number.NaN);
    this.gravar(i, 'publica', motor ? motor.publicaMs : Number.NaN);
    this.gravar(i, 'transporte', motor ? Math.max(0, this.qChegada - envio - motor.esperaMs - motor.desenhoMs - motor.publicaMs) : Number.NaN);
    this.gravar(i, 'exibicao', exata ? fim - this.qChegada : Number.NaN);
    this.gravar(i, 'nivel', motor ? motor.nivel : Number.NaN);
    this.gravar(i, 'escala', motor ? motor.escalaPct : Number.NaN);
    this.gravar(i, 'largura', this.qLargura);
    this.gravar(i, 'altura', this.qAltura);
    this.amostras += 1;
  }

  private gravar(i: number, coluna: Coluna, valor: number): void {
    this.dados[COLUNAS.indexOf(coluna)]![i] = valor;
  }

  private ler(i: number, coluna: Coluna): number {
    return this.dados[COLUNAS.indexOf(coluna)]![i]!;
  }

  /** Amostras com origem em `[de, ate)`, da mais antiga para a mais nova (cópia, para o resumo). */
  amostrasEntre(de: number, ate: number): Amostra[] {
    const lista: Amostra[] = [];
    for (let n = Math.max(0, this.amostras - CAPACIDADE_AMOSTRAS); n < this.amostras; n += 1) {
      const i = n % CAPACIDADE_AMOSTRAS;
      const origem = this.ler(i, 'origem');
      if (origem < de || origem >= ate) continue;
      lista.push(Object.fromEntries(COLUNAS.map((c) => [c, this.ler(i, c)])) as Amostra);
    }
    return lista;
  }

  /** Quadros que foram à tela em `[de, ate)`. */
  quadrosEntre(de: number, ate: number): number {
    let total = 0;
    for (let n = Math.max(0, this.nQuadros - CAPACIDADE_QUADROS); n < this.nQuadros; n += 1) {
      const t = this.quadros[n % CAPACIDADE_QUADROS]!;
      if (t >= de && t < ate) total += 1;
    }
    return total;
  }

  /** Números do painel: quadros no último segundo, atraso atual e pior dos últimos `janelaMs`. */
  aoVivo(janelaMs = 5_000): { qps: number; atual: number; pior: number } {
    const agora = this.relogio.agora();
    let atual = Number.NaN;
    let pior = Number.NaN;
    for (let n = this.amostras - 1; n >= Math.max(0, this.amostras - CAPACIDADE_AMOSTRAS); n -= 1) {
      const i = n % CAPACIDADE_AMOSTRAS;
      if (agora - this.ler(i, 'fim') > janelaMs) break;
      const total = this.ler(i, 'total');
      if (Number.isNaN(atual)) atual = total;
      if (!(total <= pior)) pior = total;
    }
    return { qps: this.quadrosEntre(agora - 1_000, Number.POSITIVE_INFINITY), atual, pior };
  }
}
