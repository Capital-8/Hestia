import type { Id } from './types.ts';
import { SHEET_BINDING_MARGINS, type SheetMargins } from './sheetMargins.ts';
import {
  type Sheet,
  type SheetOrientation,
  type SheetSize,
} from './sheet.ts';
import { PRO_STAMPS, STAMP_PRO_CORNER_ID, STAMP_PRO_SIDE_ID, STAMP_PRO_STRIP_ID } from './stampPro.ts';
import type { Lang } from './i18n.ts';
import { PREVENTIVE_STAMP, SHEET_TEMPLATE_PREVENTIVO_ID, STAMP_PREVENTIVO_ID } from './stampPreventivo.ts';

/**
 * Carimbo personalizável e modelos de prancha (0.2.9). O carimbo é um desenho em mm de papel (origem no canto inferior
 * esquerdo do bloco, y para cima) feito de linhas, retângulos, textos fixos, CAMPOS e logotipo. Um modelo de carimbo
 * (`StampTemplate`) é reutilizável no projeto e exportável como arquivo; um modelo de prancha (`SheetTemplate`) junta
 * papel, margem, carimbo e posição.
 *
 * Projeto antigo não tem `Sheet.stamp`: a prancha usa o modelo embutido `STAMP_CLASSIC_ID`, que é exatamente o carimbo
 * de antes (mesmas linhas, textos e medidas), então a aparência não muda e não há migração de arquivo.
 */

/** Campos que um carimbo pode mostrar. `sheetTitle` é "número  nome  ·  disciplina" (o cabeçalho clássico). */
export const STAMP_FIELD_KEYS = [
  'project',
  'client',
  'address',
  'author',
  'responsible',
  'responsibleRegistration',
  'responsible2',
  'responsible2Registration',
  'sheetNumber',
  'sheetName',
  'sheetTitle',
  'revision',
  'date',
  'scale',
  'discipline',
  'status',
  'analysisStatus',
  'preventiveTitle',
  'free',
  'sheetOf',
  'office',
  'officeContact',
  'builtArea',
] as const;
export type StampFieldKey = (typeof STAMP_FIELD_KEYS)[number];

export type StampTextAlign = 'left' | 'center' | 'right';
export const STAMP_ALIGNS: readonly StampTextAlign[] = ['left', 'center', 'right'];

export type StampAnchor = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export const STAMP_ANCHORS: readonly StampAnchor[] = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];

export interface StampLineEl {
  id: string;
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  widthMm: number;
}

export interface StampRectEl {
  id: string;
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  widthMm: number;
  /** Cor de preenchimento #rrggbb; ausente = sem preenchimento. */
  fill?: string;
}

export interface StampTextEl {
  id: string;
  kind: 'text';
  /** Caixa do texto: o texto nasce no canto esquerdo (ou centro/direita, conforme `align`). */
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  /** Texto de rótulo traduzido pelo idioma ativo (modelos embutidos); ao editar o texto a chave sai. */
  textKey?: StampFieldKey;
  sizeMm: number;
  align?: StampTextAlign;
  /** Altura da linha de base acima do pé da caixa (mm). Ausente = centralizado na altura da caixa. */
  dy?: number;
  /** Reduz o texto para caber na largura da caixa. */
  fit?: boolean;
  /** Quebra em linhas dentro da caixa antes de reduzir a letra. */
  wrap?: boolean;
}

export interface StampFieldEl {
  id: string;
  kind: 'field';
  field: StampFieldKey;
  x: number;
  y: number;
  w: number;
  h: number;
  sizeMm: number;
  align?: StampTextAlign;
  /** Prefixo do campo: ausente = rótulo padrão do idioma ("Projeto: ..."); vazio = só o valor; outro = "{label}: valor". */
  label?: string;
  dy?: number;
  fit?: boolean;
  wrap?: boolean;
}

export interface StampLogoEl {
  id: string;
  kind: 'logo';
  x: number;
  y: number;
  w: number;
  h: number;
  /** Imagem (data URL PNG/JPEG). Ausente = a assinatura da prancha (`Sheet.logo`) ou o logotipo do projeto. */
  src?: string;
  /** Sem imagem, escreve o nome do escritório (ou o aviso de logotipo) no lugar. */
  fallback?: boolean;
}

export type StampElement = StampLineEl | StampRectEl | StampTextEl | StampFieldEl | StampLogoEl;
export type StampElementKind = StampElement['kind'];

/** Tabela de revisões do carimbo: uma linha por revisão, empilhada junto do bloco principal. */
export interface StampRevisionTable {
  rowMm: number;
  sizeMm: number;
  /** Posição x (mm, no bloco ou na área) do identificador, da data e da descrição. */
  cols: [number, number, number];
  /** Linha de cabeçalho; as linhas passam a crescer para longe do bloco principal. */
  header?: boolean;
  /** Posição x da coluna de autor; ausente = sem autor. */
  byCol?: number;
  /** Área fixa dentro do bloco (mm), para selos que não podem crescer. */
  area?: { x: number; y: number; w: number; h: number };
}

export interface StampTemplate {
  id: Id;
  name: string;
  /** Tamanho do bloco principal (mm de papel). */
  w: number;
  h: number;
  elements: StampElement[];
  /** Espessura do contorno externo (mm); 0 = sem contorno. Ausente = 0,5. */
  frameMm?: number;
  /** Fundo branco sob o bloco (cobre o que estiver embaixo). Ausente = sim. */
  fill?: boolean;
  revisions?: StampRevisionTable;
  /** `width`: o bloco ocupa a largura útil da folha; `height`: a altura útil. Os elementos acompanham a escala. */
  stretch?: 'width' | 'height';
  /**
   * Coordenada (mm, no eixo de `stretch`) a partir da qual o desenho só se desloca; o que sobra de papel abre nesse
   * ponto, sem deformar células. Ausente = os elementos acompanham a escala. Uma lista reparte a sobra entre várias
   * colunas, cada ponto com a sua fração (`share`).
   */
  stretchAt?: number | readonly { at: number; share: number }[];
  /** Encolhe o bloco na horizontal quando é mais largo que a área útil. */
  shrink?: boolean;
  /** Linhas extras acima do bloco, uma por grupo de campos que tenha valor. */
  optionalRows?: { rowMm: number; sizeMm: number; rows: StampFieldKey[][] };
}

/** Modelo de prancha: papel, margem, carimbo e posição. */
export interface SheetTemplate {
  id: Id;
  name: string;
  size: SheetSize;
  orientation: SheetOrientation;
  margin: number;
  /** Margem por lado; ausente = `margin` nos quatro. */
  margins?: SheetMargins;
  /** Papel personalizado (largura × altura em retrato, mm); ausente = ISO de `size`. */
  paperMm?: { w: number; h: number };
  stampId: Id;
  anchor?: StampAnchor;
}

/** Carimbo escolhido por uma prancha. */
export interface SheetStampRef {
  templateId: Id;
  anchor?: StampAnchor;
}

export * from './stampPlacement.ts';

export const STAMP_CLASSIC_ID = 'builtin:classic';
export const STAMP_STRIP_ID = 'builtin:strip';
export const STAMP_SIDE_ID = 'builtin:side';
export const STAMP_COMPACT_ID = 'builtin:compact';
export { PRO_STAMPS, STAMP_PRO_CORNER_ID, STAMP_PRO_SIDE_ID, STAMP_PRO_STRIP_ID } from './stampPro.ts';
export { PREVENTIVE_STAMP, SHEET_TEMPLATE_PREVENTIVO_ID, STAMP_PREVENTIVO_ID } from './stampPreventivo.ts';
export const BUILTIN_PREFIX = 'builtin:';
export const isBuiltinId = (id: string): boolean => id.startsWith(BUILTIN_PREFIX);

export const PAPER_MIN_MM = 50;
export const PAPER_MAX_MM = 5000;

const line = (id: string, x1: number, y1: number, x2: number, y2: number, widthMm = 0.25): StampLineEl => ({ id, kind: 'line', x1, y1, x2, y2, widthMm });
const text = (id: string, x: number, y: number, w: number, h: number, key: StampFieldKey, sizeMm = 2.5, extra: Partial<StampTextEl> = {}): StampTextEl => ({ id, kind: 'text', x, y, w, h, text: '', textKey: key, sizeMm, ...extra });
const field = (id: string, f: StampFieldKey, x: number, y: number, w: number, h: number, sizeMm = 2.5, extra: Partial<StampFieldEl> = {}): StampFieldEl => ({ id, kind: 'field', field: f, x, y, w, h, sizeMm, ...extra });

/** O carimbo de antes (120 × 44 mm), idêntico ao desenho fixo das versões anteriores. */
export const CLASSIC_STAMP: StampTemplate = {
  id: STAMP_CLASSIC_ID,
  name: 'Classic',
  w: 120,
  h: 44,
  frameMm: 0.5,
  fill: true,
  revisions: { rowMm: 8, sizeMm: 2.2, cols: [3, 22, 48] },
  optionalRows: { rowMm: 8, sizeMm: 2.5, rows: [['address'], ['responsible', 'responsibleRegistration'], ['responsible2', 'responsible2Registration']] },
  elements: [
    line('l1', 0, 32, 120, 32),
    line('l2', 0, 24, 120, 24),
    line('l3', 0, 16, 120, 16),
    line('l4', 0, 8, 120, 8),
    field('head', 'sheetTitle', 3, 32, 114, 12, 4.5, { label: '', dy: 4, wrap: true }),
    field('project', 'project', 3, 24, 114, 8, 2.5, { dy: 3, wrap: true }),
    field('client', 'client', 3, 16, 114, 8, 2.5, { dy: 3, wrap: true }),
    field('author', 'author', 3, 8, 59, 8, 2.5, { dy: 3, wrap: true }),
    field('date', 'date', 62, 8, 55, 8, 2.5, { dy: 3, wrap: true }),
    field('revision', 'revision', 3, 0, 59, 8, 2.5, { dy: 3, wrap: true }),
    field('scale', 'scale', 62, 0, 55, 8, 2.5, { dy: 3, wrap: true }),
  ],
};

/** Faixa inferior: ocupa toda a largura útil, com logotipo à esquerda e os campos em colunas. */
export const STRIP_STAMP: StampTemplate = {
  id: STAMP_STRIP_ID,
  name: 'Strip',
  w: 280,
  h: 24,
  frameMm: 0.5,
  stretch: 'width',
  stretchAt: 100,
  revisions: { rowMm: 6, sizeMm: 2.2, cols: [3, 22, 48] },
  elements: [
    { id: 'logo', kind: 'logo', x: 2, y: 2, w: 28, h: 20, fallback: true },
    line('v1', 32, 0, 32, 24),
    line('v2', 140, 0, 140, 24),
    line('v3', 200, 0, 200, 24),
    line('v4', 240, 0, 240, 24),
    line('h1', 32, 12, 240, 12),
    text('t-project', 34, 17.5, 100, 5, 'project', 2),
    field('project', 'project', 34, 12.5, 104, 5.5, 3.2, { label: '', fit: true, wrap: true, dy: 1 }),
    text('t-client', 34, 5.5, 100, 5, 'client', 2),
    field('client', 'client', 34, 0.5, 104, 5.5, 3, { label: '', fit: true, wrap: true, dy: 1 }),
    text('t-sheet', 142, 17.5, 56, 5, 'sheetName', 2),
    field('sheet', 'sheetName', 142, 12.5, 56, 5.5, 3, { label: '', fit: true, wrap: true, dy: 1 }),
    text('t-author', 142, 5.5, 56, 5, 'author', 2),
    field('author', 'author', 142, 0.5, 56, 5.5, 2.6, { label: '', fit: true, wrap: true, dy: 1 }),
    text('t-scale', 202, 17.5, 36, 5, 'scale', 2),
    field('scale', 'scale', 202, 12.5, 36, 5.5, 3, { label: '', fit: true, wrap: true, dy: 1 }),
    text('t-date', 202, 5.5, 36, 5, 'date', 2),
    field('date', 'date', 202, 0.5, 36, 5.5, 2.6, { label: '', dy: 1, wrap: true }),
    text('t-number', 242, 19, 36, 4, 'sheetNumber', 2),
    field('number', 'sheetNumber', 242, 6, 36, 12, 7, { label: '', align: 'left', fit: true, wrap: true, dy: 3 }),
    text('t-rev', 242, 0.5, 36, 4, 'revision', 2),
    field('rev', 'revision', 258, 0.5, 20, 4, 2.4, { label: '', dy: 0.8 }),
  ],
};

/** Lateral direita: bloco estreito na altura útil da folha, com os campos empilhados. */
export const SIDE_STAMP: StampTemplate = {
  id: STAMP_SIDE_ID,
  name: 'Side',
  w: 62,
  h: 200,
  frameMm: 0.5,
  stretch: 'height',
  stretchAt: 96,
  elements: [
    { id: 'logo', kind: 'logo', x: 4, y: 160, w: 54, h: 36, fallback: true },
    line('h1', 0, 156, 62, 156),
    text('t-project', 3, 148, 56, 5, 'project', 2.2),
    field('project', 'project', 3, 138, 56, 10, 3.2, { label: '', fit: true, wrap: true, dy: 2 }),
    line('h2', 0, 136, 62, 136),
    text('t-client', 3, 128, 56, 5, 'client', 2.2),
    field('client', 'client', 3, 118, 56, 10, 3, { label: '', fit: true, wrap: true, dy: 2 }),
    line('h3', 0, 116, 62, 116),
    text('t-address', 3, 108, 56, 5, 'address', 2.2),
    field('address', 'address', 3, 98, 56, 10, 2.6, { label: '', fit: true, wrap: true, dy: 2 }),
    line('h4', 0, 96, 62, 96),
    text('t-author', 3, 88, 56, 5, 'author', 2.2),
    field('author', 'author', 3, 80, 56, 8, 2.6, { label: '', fit: true, wrap: true, dy: 2 }),
    text('t-resp', 3, 74, 56, 5, 'responsible', 2.2),
    field('resp', 'responsible', 3, 66, 56, 8, 2.6, { label: '', fit: true, wrap: true, dy: 2 }),
    line('h5', 0, 64, 62, 64),
    text('t-sheet', 3, 56, 56, 5, 'sheetName', 2.2),
    field('sheet', 'sheetName', 3, 44, 56, 12, 3.2, { label: '', fit: true, wrap: true, dy: 3 }),
    line('h6', 0, 42, 62, 42),
    text('t-scale', 3, 34, 26, 5, 'scale', 2.2),
    field('scale', 'scale', 3, 28, 26, 6, 2.8, { label: '', fit: true, wrap: true, dy: 1.5 }),
    text('t-date', 33, 34, 26, 5, 'date', 2.2),
    field('date', 'date', 33, 28, 26, 6, 2.8, { label: '', fit: true, wrap: true, dy: 1.5 }),
    line('h7', 0, 26, 62, 26),
    text('t-rev', 3, 18, 26, 5, 'revision', 2.2),
    field('rev', 'revision', 3, 12, 26, 6, 2.8, { label: '', fit: true, wrap: true, dy: 1.5 }),
    text('t-disc', 33, 18, 26, 5, 'discipline', 2.2),
    field('disc', 'discipline', 33, 12, 26, 6, 2.8, { label: '', fit: true, wrap: true, dy: 1.5 }),
    line('h8', 0, 10, 62, 10),
    field('number', 'sheetNumber', 3, 0, 56, 10, 6, { label: '', align: 'center', fit: true, wrap: true, dy: 2.4 }),
  ],
};

/** Compacto: bloco pequeno (90 × 24 mm) para folhas A4 ou desenhos curtos. */
export const COMPACT_STAMP: StampTemplate = {
  id: STAMP_COMPACT_ID,
  name: 'Compact',
  w: 90,
  h: 24,
  frameMm: 0.5,
  elements: [
    line('h1', 0, 12, 90, 12),
    line('v1', 62, 0, 62, 24),
    field('project', 'project', 2, 14, 58, 8, 3, { label: '', fit: true, wrap: true, dy: 2.5 }),
    field('sheet', 'sheetName', 2, 6, 58, 6, 2.6, { label: '', fit: true, wrap: true, dy: 1.5 }),
    field('author', 'author', 2, 0.5, 58, 5, 2, { label: '', fit: true, wrap: true, dy: 1.5 }),
    field('number', 'sheetNumber', 64, 13, 24, 10, 4.6, { label: '', align: 'center', fit: true, wrap: true, dy: 2.5 }),
    field('scale', 'scale', 64, 6.5, 24, 5, 2.4, { label: '', align: 'center', fit: true, wrap: true, dy: 1.5 }),
    field('date', 'date', 64, 0.5, 24, 5, 2, { label: '', align: 'center', fit: true, wrap: true, dy: 1.5 }),
  ],
};

export const BUILTIN_STAMPS: readonly StampTemplate[] = [CLASSIC_STAMP, STRIP_STAMP, SIDE_STAMP, COMPACT_STAMP, PREVENTIVE_STAMP, ...PRO_STAMPS];

/** Modelos de prancha embutidos. */
export const BUILTIN_SHEET_TEMPLATES: readonly SheetTemplate[] = [
  { id: 'builtin:a1-corner', name: 'A1 corner', size: 'A1', orientation: 'landscape', margin: 10, margins: SHEET_BINDING_MARGINS, stampId: STAMP_PRO_CORNER_ID, anchor: 'bottom-right' },
  { id: 'builtin:a2-strip-full', name: 'A2 full strip', size: 'A2', orientation: 'landscape', margin: 10, margins: SHEET_BINDING_MARGINS, stampId: STAMP_PRO_STRIP_ID, anchor: 'bottom-right' },
  { id: 'builtin:a1-side-full', name: 'A1 full side', size: 'A1', orientation: 'landscape', margin: 10, margins: SHEET_BINDING_MARGINS, stampId: STAMP_PRO_SIDE_ID, anchor: 'bottom-right' },
  { id: 'builtin:a3-classic', name: 'A3 classic', size: 'A3', orientation: 'landscape', margin: 10, margins: SHEET_BINDING_MARGINS, stampId: STAMP_CLASSIC_ID, anchor: 'bottom-right' },
  { id: 'builtin:a2-strip', name: 'A2 strip', size: 'A2', orientation: 'landscape', margin: 10, margins: SHEET_BINDING_MARGINS, stampId: STAMP_STRIP_ID, anchor: 'bottom-right' },
  { id: 'builtin:a1-side', name: 'A1 side', size: 'A1', orientation: 'landscape', margin: 10, margins: SHEET_BINDING_MARGINS, stampId: STAMP_SIDE_ID, anchor: 'bottom-right' },
  { id: 'builtin:a4-compact', name: 'A4 compact', size: 'A4', orientation: 'portrait', margin: 8, margins: SHEET_BINDING_MARGINS, stampId: STAMP_COMPACT_ID, anchor: 'bottom-right' },
  { id: SHEET_TEMPLATE_PREVENTIVO_ID, name: 'A1 preventive', size: 'A1', orientation: 'landscape', margin: 10, margins: SHEET_BINDING_MARGINS, stampId: STAMP_PREVENTIVO_ID, anchor: 'bottom-right' },
];

type WithTemplates = { stampTemplates?: StampTemplate[]; sheetTemplates?: SheetTemplate[] };

/** Modelos de carimbo disponíveis: os embutidos e os do projeto. */
export const allStampTemplates = (p: WithTemplates): StampTemplate[] => [...BUILTIN_STAMPS, ...(p.stampTemplates ?? [])];
export const allSheetTemplates = (p: WithTemplates): SheetTemplate[] => [...BUILTIN_SHEET_TEMPLATES, ...(p.sheetTemplates ?? [])];

export const stampTemplateOf = (p: WithTemplates, id: Id): StampTemplate | undefined => allStampTemplates(p).find((t) => t.id === id);
export const sheetTemplateOf = (p: WithTemplates, id: Id): SheetTemplate | undefined => allSheetTemplates(p).find((t) => t.id === id);

/**
 * Modelo de carimbo de uma prancha. Sem `stamp` (arquivo antigo) ou com modelo que não existe mais, vale o clássico,
 * que é o carimbo das versões anteriores.
 */
export function resolveStampTemplate(p: WithTemplates, s: Pick<Sheet, 'stamp'>): StampTemplate {
  return (s.stamp ? stampTemplateOf(p, s.stamp.templateId) : undefined) ?? CLASSIC_STAMP;
}

const msg = (lang: Lang, pt: string, en: string, es: string): string => (lang === 'pt' ? pt : lang === 'es' ? es : en);
const fin = (...n: number[]): boolean => n.every((v) => Number.isFinite(v));
const HEX = /^#[0-9a-fA-F]{6}$/;
const IMG = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
/** Teto de uma imagem embutida (data URL), em caracteres: protege o arquivo do projeto. */
export const STAMP_IMAGE_MAX_CHARS = 1_500_000;

export function stampImageIssue(src: string | undefined, lang: Lang = 'pt'): string | null {
  if (src === undefined) return null;
  if (src.length > STAMP_IMAGE_MAX_CHARS) return msg(lang, 'A imagem é grande demais (use até cerca de 1 MB).', 'The image is too large (use up to about 1 MB).', 'La imagen es demasiado grande (use hasta 1 MB).');
  if (!IMG.test(src)) return msg(lang, 'A imagem deve ser PNG ou JPEG.', 'The image must be PNG or JPEG.', 'La imagen debe ser PNG o JPEG.');
  return null;
}

function elementIssue(e: StampElement, lang: Lang): string | null {
  const bad = msg(lang, 'Elemento do carimbo inválido.', 'Invalid title block element.', 'Elemento del cajetín no válido.');
  switch (e.kind) {
    case 'line':
      return fin(e.x1, e.y1, e.x2, e.y2, e.widthMm) && e.widthMm >= 0 ? null : bad;
    case 'rect':
      return fin(e.x, e.y, e.w, e.h, e.widthMm) && e.w >= 0 && e.h >= 0 && e.widthMm >= 0 && (e.fill === undefined || HEX.test(e.fill)) ? null : bad;
    case 'text':
      return fin(e.x, e.y, e.w, e.h, e.sizeMm) && e.w >= 0 && e.h >= 0 && e.sizeMm > 0 && typeof e.text === 'string' && (e.dy === undefined || Number.isFinite(e.dy)) ? null : bad;
    case 'field':
      return fin(e.x, e.y, e.w, e.h, e.sizeMm) && e.w >= 0 && e.h >= 0 && e.sizeMm > 0 && STAMP_FIELD_KEYS.includes(e.field) && (e.dy === undefined || Number.isFinite(e.dy)) ? null : bad;
    case 'logo':
      return fin(e.x, e.y, e.w, e.h) && e.w > 0 && e.h > 0 ? stampImageIssue(e.src, lang) : bad;
    default:
      return bad;
  }
}

/** Motivo de recusa de um modelo de carimbo, ou null. */
export function stampTemplateIssue(t: StampTemplate, lang: Lang = 'pt'): string | null {
  if (!t.name?.trim()) return msg(lang, 'O modelo de carimbo precisa de um nome.', 'The title block template needs a name.', 'La plantilla de cajetín necesita un nombre.');
  if (!(fin(t.w, t.h) && t.w >= 10 && t.h >= 5 && t.w <= PAPER_MAX_MM && t.h <= PAPER_MAX_MM)) {
    return msg(lang, 'O tamanho do carimbo é inválido.', 'The title block size is invalid.', 'El tamaño del cajetín no es válido.');
  }
  if (t.frameMm !== undefined && !(Number.isFinite(t.frameMm) && t.frameMm >= 0)) return msg(lang, 'Espessura do contorno inválida.', 'Invalid outline width.', 'Grosor de contorno no válido.');
  if (t.stretch !== undefined && t.stretch !== 'width' && t.stretch !== 'height') return msg(lang, 'Ajuste do carimbo inválido.', 'Invalid title block stretch.', 'Ajuste del cajetín no válido.');
  if (t.revisions && !(fin(t.revisions.rowMm, t.revisions.sizeMm, ...t.revisions.cols) && t.revisions.rowMm > 0 && t.revisions.sizeMm > 0)) {
    return msg(lang, 'Tabela de revisões inválida.', 'Invalid revision table.', 'Tabla de revisiones no válida.');
  }
  const ids = new Set<string>();
  for (const e of t.elements) {
    if (!e.id || ids.has(e.id)) return msg(lang, 'Elementos do carimbo com identificador repetido.', 'Title block elements with a repeated id.', 'Elementos del cajetín con id repetido.');
    ids.add(e.id);
    const issue = elementIssue(e, lang);
    if (issue) return issue;
  }
  return null;
}

/** Motivo de recusa de um modelo de prancha, ou null. `stampOk` diz se o carimbo citado existe. */
export function sheetTemplateIssue(t: SheetTemplate, stampOk: boolean, lang: Lang = 'pt'): string | null {
  if (!t.name?.trim()) return msg(lang, 'O modelo de prancha precisa de um nome.', 'The sheet template needs a name.', 'La plantilla de hoja necesita un nombre.');
  if (!stampOk) return msg(lang, 'O carimbo do modelo não existe.', 'The template title block does not exist.', 'El cajetín de la plantilla no existe.');
  if (t.margins && !Object.values(t.margins).every((n) => Number.isFinite(n) && n >= 0)) return msg(lang, 'Margem inválida.', 'Invalid margin.', 'Margen no válido.');
  if (!(Number.isFinite(t.margin) && t.margin >= 0)) return msg(lang, 'Margem inválida.', 'Invalid margin.', 'Margen no válido.');
  if (t.anchor !== undefined && !STAMP_ANCHORS.includes(t.anchor)) return msg(lang, 'Posição do carimbo inválida.', 'Invalid title block position.', 'Posición del cajetín no válida.');
  if (t.paperMm && !paperMmValid(t.paperMm)) return msg(lang, 'Tamanho de papel inválido.', 'Invalid paper size.', 'Tamaño de papel no válido.');
  return null;
}

export const paperMmValid = (p: { w: number; h: number }): boolean =>
  fin(p.w, p.h) && p.w >= PAPER_MIN_MM && p.h >= PAPER_MIN_MM && p.w <= PAPER_MAX_MM && p.h <= PAPER_MAX_MM;

/** Cópia profunda de um modelo de carimbo com id e nome novos. */
export function cloneStampTemplate(t: StampTemplate, id: Id, name: string): StampTemplate {
  return { ...structuredCloneJson(t), id, name };
}

function structuredCloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Formato do arquivo de modelo de carimbo (exportar/importar). */
export interface StampTemplateFile {
  format: 'hestia-stamp';
  version: 1;
  template: StampTemplate;
}

export function exportStampTemplate(t: StampTemplate): string {
  const file: StampTemplateFile = { format: 'hestia-stamp', version: 1, template: structuredCloneJson(t) };
  return JSON.stringify(file, null, 2);
}

/** Lê um arquivo de modelo; devolve o modelo (com id novo) ou o motivo da recusa. */
export function parseStampTemplateFile(raw: string, newId: Id, lang: Lang = 'pt'): { template: StampTemplate } | { error: string } {
  const invalid = msg(lang, 'Arquivo de modelo de carimbo inválido.', 'Invalid title block template file.', 'Archivo de plantilla de cajetín no válido.');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: invalid };
  }
  const file = data as Partial<StampTemplateFile> | null;
  if (!file || file.format !== 'hestia-stamp' || file.version !== 1 || !file.template || !Array.isArray(file.template.elements)) return { error: invalid };
  const template: StampTemplate = { ...structuredCloneJson(file.template), id: newId };
  const issue = stampTemplateIssue(template, lang);
  return issue ? { error: issue } : { template };
}

/** Texto do valor de um campo para uma prancha (a escala resumida vem pronta de quem desenha). */
export function stampFieldValue(key: StampFieldKey, s: Pick<Sheet, 'number' | 'name' | 'discipline' | 'titleBlock'>, scaleText: string, sheetOfText = ''): string {
  const tb = s.titleBlock;
  switch (key) {
    case 'project': return tb.project;
    case 'client': return tb.client;
    case 'address': return tb.address ?? '';
    case 'author': return tb.author;
    case 'responsible': return tb.responsible ?? '';
    case 'responsibleRegistration': return tb.responsibleRegistration ?? '';
    case 'responsible2': return tb.responsible2 ?? '';
    case 'responsible2Registration': return tb.responsible2Registration ?? '';
    case 'sheetNumber': return s.number;
    case 'sheetName': return s.name;
    case 'sheetTitle': return s.discipline?.trim() ? `${s.number}  ${s.name}  ·  ${s.discipline.trim()}` : `${s.number}  ${s.name}`;
    case 'revision': return tb.revision;
    case 'date': return tb.date;
    case 'scale': return tb.scaleNote?.trim() ? tb.scaleNote : scaleText;
    case 'discipline': return s.discipline?.trim() ?? '';
    case 'status': return tb.status ?? '';
    case 'analysisStatus': return tb.analysisStatus ?? tb.status ?? '';
    case 'preventiveTitle': return tb.preventiveTitle ?? tb.project;
    case 'free': return tb.free ?? '';
    case 'sheetOf': return sheetOfText;
    case 'office': return tb.officeName ?? '';
    case 'officeContact': return tb.officeContact ?? '';
    case 'builtArea': return tb.builtArea ?? '';
  }
}
