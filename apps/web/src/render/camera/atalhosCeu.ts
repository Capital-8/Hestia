/**
 * Atalhos de céu da view Render (W16c): hora do dia, época do ano e norte verdadeiro.
 *
 * As combinações vivem **uma única vez** em `ATALHOS_CEU` (fácil de trocar): Shift + botão direito
 * gira a hora; Ctrl + Shift + botão direito anda no calendário; Alt + Shift + botão direito gira o
 * norte. O arrasto é horizontal e o módulo é puro (sem DOM, sem React): o roteador de ponteiro está
 * em `input.ts`, a escrita no projeto em `ui/render/RenderView.tsx` e o aviso na HUD do palco.
 *
 * Regras de conversão (ficha W16c):
 * - hora: 4000 px = 24 h (1000 px = 6 h; ~170 px por hora), com volta circular em [0, 24);
 * - data: 4000 px = 365 dias (1000 px ≈ uma estação), com volta de calendário (31/12 → 01/01);
 *   (teste no app, 2026-11-26: 1000 px por volta inteira passava rápido demais)
 * - norte: 1000 px = 360°, gravado em [−180, 180].
 *
 * Um gesto inteiro é **um** passo de desfazer: o `GestoCeu` entrega cada atualização pelo mesmo
 * caminho do painel, agrupada pela `sessao` que o store usa para juntar transações, e limita os
 * envios a 30 Hz para não inundar o sidecar.
 */

import type { ProjectRender, RenderDeepPartial } from '@hestia/model';
import type { Lang } from '../../editor/i18n/tipos.ts';

export type TipoCeu = 'hora' | 'data' | 'norte';
/** Fase do gesto: início (mostra o valor atual), arrasto e fim (grava o valor final). */
export type FaseCeu = 'inicio' | 'arrasto' | 'fim';

/** Chaves do aviso curto na HUD (nos sete idiomas, em `editor/i18n/areas/render.ts`). */
export type ChaveRotuloCeu = 'rv_ceu_time' | 'rv_ceu_date' | 'rv_ceu_north';

/** Combinação de mouse que ajusta um valor do céu. */
export interface AtalhoCeu {
  tipo: TipoCeu;
  /** Botão do ponteiro que inicia o gesto (2 = direito). */
  botao: number;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  /** Pixels de arrasto horizontal para uma volta completa do valor. */
  pxPorVolta: number;
  rotulo: ChaveRotuloCeu;
  /** Rótulo de desfazer do painel (`render.undo.sun*`), o mesmo do gesto equivalente. */
  desfazer: string;
}

/** Tabela canônica das combinações (cada uma definida uma única vez). */
export const ATALHOS_CEU: readonly AtalhoCeu[] = [
  { tipo: 'hora', botao: 2, shift: true, ctrl: false, alt: false, pxPorVolta: 4000, rotulo: 'rv_ceu_time', desfazer: 'render.undo.sunTime' },
  { tipo: 'data', botao: 2, shift: true, ctrl: true, alt: false, pxPorVolta: 4000, rotulo: 'rv_ceu_date', desfazer: 'render.undo.sunDate' },
  { tipo: 'norte', botao: 2, shift: true, ctrl: false, alt: true, pxPorVolta: 1000, rotulo: 'rv_ceu_north', desfazer: 'render.undo.sunNorth' },
];

/** Envios do gesto por segundo (ficha W16c: ≈30 Hz). */
export const CEU_MAX_POR_SEGUNDO = 30;
/** Intervalo mínimo entre envios do gesto (ms). */
export const CEU_INTERVALO_MIN_MS = 1000 / CEU_MAX_POR_SEGUNDO;

/** Volta completa de cada valor (base das conversões px → valor). */
const VOLTA_CEU: Record<TipoCeu, number> = { hora: 24, data: 365, norte: 360 };

export const atalhoDoTipo = (tipo: TipoCeu): AtalhoCeu | undefined =>
  ATALHOS_CEU.find((atalho) => atalho.tipo === tipo);

/** Combinação para as teclas pressionadas neste `pointerdown`; `null` = não é atalho de céu. */
export function atalhoCeuDoEvento(evento: {
  button: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}): AtalhoCeu | null {
  const shift = evento.shiftKey === true;
  const ctrl = evento.ctrlKey === true || evento.metaKey === true;
  const alt = evento.altKey === true;
  return (
    ATALHOS_CEU.find(
      (atalho) =>
        atalho.botao === evento.button &&
        atalho.shift === shift &&
        atalho.ctrl === ctrl &&
        atalho.alt === alt,
    ) ?? null
  );
}

const pxPorVolta = (tipo: TipoCeu): number => atalhoDoTipo(tipo)?.pxPorVolta ?? 1000;

/** Hora local em [0, 24) para um arrasto de `px` a partir de `base` (0..24). */
export function horaDoArrasto(base: number, px: number): number {
  const bruta = base + (px / pxPorVolta('hora')) * VOLTA_CEU.hora;
  return ((bruta % 24) + 24) % 24;
}

/** Norte verdadeiro em [−180, 180] para um arrasto de `px` (1000 px = 360°). */
export function norteDoArrasto(base: number, px: number): number {
  const bruta = base + (px / pxPorVolta('norte')) * VOLTA_CEU.norte;
  const voltas = ((bruta + 180) % 360 + 360) % 360;
  return voltas - 180;
}

const DIA_MS = 86_400_000;
const DATA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function msDaData(dataIso: string): number | null {
  const partes = DATA_RE.exec(dataIso.trim());
  if (!partes) return null;
  return Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]));
}

const isoDeData = (ms: number): string => {
  const data = new Date(ms);
  const ano = String(data.getUTCFullYear()).padStart(4, '0');
  const mes = String(data.getUTCMonth() + 1).padStart(2, '0');
  const dia = String(data.getUTCDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
};

/** Soma dias de calendário (UTC, bissexto correto). Data inválida volta como veio. */
export function dataMaisDias(dataIso: string, dias: number): string {
  const ms = msDaData(dataIso);
  if (ms === null) return dataIso;
  return isoDeData(ms + Math.trunc(dias) * DIA_MS);
}

/** Data para um arrasto de `px` (4000 px = 365 dias), com volta de calendário. */
export function dataDoArrasto(baseIso: string, px: number): string {
  return dataMaisDias(baseIso, Math.round((px / pxPorVolta('data')) * VOLTA_CEU.data));
}

/** Estado do sol capturado no início do gesto. */
export interface EstadoCeu {
  timeOfDay: number;
  date: string;
  trueNorthOffset: number;
}

/** Patch de atmosfera enviado ao projeto (mesma forma do painel de sol). */
export interface PatchCeu {
  atmosphere: { timeOfDay?: number; date?: string; trueNorthOffset?: number };
}

/** Valor do gesto para o `px` acumulado desde o `pointerdown`. */
export function valorDoCeu(tipo: TipoCeu, base: EstadoCeu, px: number): number | string {
  if (tipo === 'hora') return horaDoArrasto(base.timeOfDay, px);
  if (tipo === 'data') return dataDoArrasto(base.date, px);
  return norteDoArrasto(base.trueNorthOffset, px);
}

/** Patch exato gravado por cada tipo (mesma via do painel). */
export function patchDoCeu(tipo: TipoCeu, valor: number | string): PatchCeu {
  if (tipo === 'hora') return { atmosphere: { timeOfDay: Number(valor) } };
  if (tipo === 'data') return { atmosphere: { date: String(valor) } };
  return { atmosphere: { trueNorthOffset: Number(valor) } };
}

const LOCALES: Record<Lang, string> = {
  pt: 'pt-BR',
  en: 'en-US',
  es: 'es-ES',
  de: 'de-DE',
  fr: 'fr-FR',
  it: 'it-IT',
  pl: 'pl-PL',
};

/** `HH:MM` da hora decimal (24 vira `00:00`). */
export function formatarHoraCeu(hora: number): string {
  if (!Number.isFinite(hora)) return '—';
  const normalizada = ((hora % 24) + 24) % 24;
  const horas = Math.floor(normalizada);
  const minutos = Math.round((normalizada - horas) * 60);
  if (minutos === 60) return `${String((horas + 1) % 24).padStart(2, '0')}:00`;
  return `${String(horas).padStart(2, '0')}:${String(minutos).padStart(2, '0')}`;
}

/** Valor humano do aviso: hora `14:30`, data por extenso no idioma, azimute inteiro. */
export function formatarValorCeu(tipo: TipoCeu, valor: number | string, lang: Lang): string {
  if (tipo === 'hora') return formatarHoraCeu(Number(valor));
  if (tipo === 'data') {
    const ms = msDaData(String(valor));
    if (ms === null) return String(valor);
    return new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
      new Date(ms),
    );
  }
  return String(Math.round(Number(valor)));
}

/** Patch exato e rótulo de desfazer entregues ao store (mesmo caminho do painel). */
export interface CommitCeu {
  transaction(label: string, fn: () => void, session?: object): void;
  exec(command: { type: 'setRender'; patch: RenderDeepPartial<ProjectRender> }, label?: string): void;
}

/**
 * Grava um passo do gesto no mesmo caminho do painel (`setRender`), dentro de uma transação com a
 * `sessao` do gesto: o store junta todas as atualizações enquanto forem o passo mais recente.
 */
export function aplicarPatchCeu(loja: CommitCeu, patch: PatchCeu, rotulo: string, sessao: object): void {
  loja.transaction(rotulo, () => loja.exec({ type: 'setRender', patch }, rotulo), sessao);
}

export interface AcoesGestoCeu {
  /** Estado atual do sol (lido no `pointerdown`, base do arrasto). */
  estado(): EstadoCeu;
  aplicar(patch: PatchCeu, rotulo: string, sessao: object): void;
  /** Relógio monotônico (ms); testes injetam um falso. */
  agora?(): number;
}

/**
 * Estado de um gesto de céu: captura a base no início, converte o `px` acumulado e aplica com teto
 * de 30 Hz. No fim, aplica o valor final (uma única entrada de desfazer graças à `sessao`).
 */
export class GestoCeu {
  private tipo: TipoCeu | null = null;
  private base: EstadoCeu | null = null;
  private sessao: object | null = null;
  private atual: number | string | null = null;
  private enviado: number | string | null = null;
  private ultimo = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly acoes: AcoesGestoCeu,
    private readonly intervaloMs: number = CEU_INTERVALO_MIN_MS,
  ) {}

  iniciar(tipo: TipoCeu): void {
    this.tipo = tipo;
    this.base = this.acoes.estado();
    this.sessao = {};
    this.atual = valorDoCeu(tipo, this.base, 0);
    this.enviado = null;
    this.ultimo = Number.NEGATIVE_INFINITY;
  }

  ajustar(pxTotal: number): void {
    if (this.tipo === null || this.base === null) return;
    this.atual = valorDoCeu(this.tipo, this.base, pxTotal);
    const agora = this.acoes.agora?.() ?? Date.now();
    if (agora - this.ultimo < this.intervaloMs) return;
    this.enviar(agora);
  }

  /** Solta o botão: aplica o valor final e encerra o agrupamento de desfazer. */
  encerrar(pxTotal: number): void {
    if (this.tipo === null || this.base === null) return;
    this.atual = valorDoCeu(this.tipo, this.base, pxTotal);
    this.enviar(this.acoes.agora?.() ?? Date.now());
    this.tipo = null;
    this.base = null;
    this.sessao = null;
    this.atual = null;
    this.enviado = null;
    this.ultimo = Number.NEGATIVE_INFINITY;
  }

  /** Perda de foco/modo: descarta o gesto sem gravar o valor final. */
  cancelar(): void {
    this.tipo = null;
    this.base = null;
    this.sessao = null;
    this.atual = null;
    this.enviado = null;
    this.ultimo = Number.NEGATIVE_INFINITY;
  }

  ativo(): TipoCeu | null {
    return this.tipo;
  }

  valor(): number | string | null {
    return this.atual;
  }

  private enviar(agora: number): void {
    if (this.tipo === null || this.sessao === null || this.atual === null) return;
    if (this.atual === this.enviado) return;
    const rotulo = atalhoDoTipo(this.tipo)?.desfazer ?? '';
    this.acoes.aplicar(patchDoCeu(this.tipo, this.atual), rotulo, this.sessao);
    this.enviado = this.atual;
    this.ultimo = agora;
  }
}

/** Contrato do palco: `'inicio'`/`'arrasto'` devolvem o aviso; `'fim'` encerra o gesto. */
export interface AcoesCeuPalco {
  iniciar(tipo: TipoCeu): string;
  ajustar(tipo: TipoCeu, px: number): string;
  encerrar(tipo: TipoCeu, px: number): void;
}
