import type { GraphicsCategory } from './graphics.ts';
import { t, type Lang } from './i18n.ts';
import type { LayerFunction } from './types.ts';

export { materiaisDeEstrutura } from './wallType.ts';

/**
 * Tabela única de penas (janela de penas, 0.3.0): UMA linha por elemento, o valor em mm de papel digitado direto.
 * Os valores guardados valem em 1:100; o modo "por escala" ajusta o que sai no papel (ver `penMm`). Fica em
 * `Project.graphics.penTable`: projeto sem ela continua com a tabela antiga (16 pesos), desenhando como sempre.
 */

/** Modo de escala da tabela: espessura fixa no papel ou ajustada pela escala da vista. */
export type PenMode = 'fixed' | 'byScale';

/** Grupos com três colunas (cortado, linhas de dentro e em vista). A parede tem estrutura e revestimento no lugar de "dentro". */
export const PEN_GROUPS = [
  'column', 'beam', 'footing', 'slab', 'floor', 'roof', 'stair', 'ramp', 'door', 'window', 'ceiling',
  'railing', 'brise', 'vegetacao', 'component', 'mass', 'pool', 'room', 'generic',
] as const;
export type PenGroup = (typeof PEN_GROUPS)[number];

/** Elementos compostos por camadas com função: a linha de cada camada cortada tem pena própria. */
export const PEN_LAYERED = ['wall', 'floor', 'slab', 'roof', 'ceiling'] as const;
export type PenLayered = (typeof PEN_LAYERED)[number];

/** Funções de camada, na ordem da janela. */
export const PEN_FUNCTIONS: readonly LayerFunction[] = ['structure', 'substrate', 'thermal', 'membrane', 'finish1', 'finish2'];

/** Pena da divisa de uma camada cortada: elemento e função. */
export type PenLayerKey = `${PenLayered}.layer.${LayerFunction}`;

export type PenKey =
  // Coluna "Todos" da janela: o valor que os elementos em camadas seguem enquanto não tiverem o próprio.
  | 'all.cut' | `all.layer.${LayerFunction}`
  | PenLayerKey
  | 'wall.cut' | 'wall.view' | 'wall.elev'
  // `view` é o contorno visto em planta; `elev`, o visto em elevação e ao fundo do corte.
  | `${PenGroup}.cut` | `${PenGroup}.inner` | `${PenGroup}.view` | `${PenGroup}.elev`
  | 'site.cut' | 'site.major' | 'site.minor' | 'site.elev'
  | 'lot.view'
  | 'dim' | 'hatch' | 'axis' | 'projection' | 'hidden'
  | 'cutMark.ends' | 'cutMark.mid'
  // Instalações: contorno de tubos, conexões, dutos, eletrodutos e símbolos das redes na planta.
  | 'mep.rede'
  // Detalhamento estrutural (ferragem): cada papel de traço é uma pena própria, com as espessuras do desenho de detalhe.
  | 'det.concreto' | 'det.barra' | 'det.arranque' | 'det.estribo' | 'det.forma' | 'det.cota' | 'det.tabela';

/** Traço de uma linha da tabela (só os de desenho técnico; o resto é contínuo). */
export type PenDash = 'solid' | 'dashed' | 'dash-dot' | 'dash-dot-dot';

export interface PenEntry {
  /** Espessura em mm de papel, em 1:100. */
  mm: number;
  /** Cor da linha (#rrggbb); ausente = a do tema. */
  color?: string;
  /** Traço; ausente = o da linha (eixo, projeção e escondido têm o seu). */
  dash?: PenDash;
}

export interface PenTable {
  mode: PenMode;
  rows: Record<PenKey, PenEntry>;
}

/** Todas as chaves da tabela, na ordem em que a janela as mostra. */
export const PEN_KEYS: readonly PenKey[] = [
  'all.cut', ...PEN_FUNCTIONS.map((f): PenKey => `all.layer.${f}`),
  ...PEN_LAYERED.flatMap((e) => PEN_FUNCTIONS.map((f): PenKey => `${e}.layer.${f}`)),
  'wall.cut', 'wall.view', 'wall.elev',
  ...PEN_GROUPS.flatMap((g): PenKey[] => [`${g}.cut`, `${g}.inner`, `${g}.view`, `${g}.elev`]),
  'site.cut', 'site.major', 'site.minor', 'site.elev',
  'lot.view',
  'dim', 'hatch', 'axis', 'projection', 'hidden',
  'cutMark.ends', 'cutMark.mid',
  'mep.rede',
  'det.concreto', 'det.barra', 'det.arranque', 'det.estribo', 'det.forma', 'det.cota', 'det.tabela',
];

/** Série de espessuras de papel; o ajuste por escala anda por ela. */
export const PEN_SERIES: readonly number[] = [0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1.0];

const r2 = (x: number): number => Math.round(x * 100) / 100;

/** Valores iniciais (1:100): cortado | linhas de dentro | em vista. */
function defaultMm(): Record<PenKey, number> {
  const out = {} as Record<PenKey, number>;
  out['all.cut'] = 0.5; out['wall.cut'] = 0.5; out['wall.view'] = 0.25; out['wall.elev'] = 0.25;
  // Um reboco de 2 cm mede 0,4 mm em 1:50: com estes valores a linha da estrutura não encosta no contorno (0,50).
  const camada: Record<LayerFunction, number> = { structure: 0.25, substrate: 0.18, thermal: 0.13, membrane: 0.13, finish1: 0.18, finish2: 0.13 };
  for (const f of PEN_FUNCTIONS) {
    out[`all.layer.${f}`] = camada[f];
    for (const e of PEN_LAYERED) out[`${e}.layer.${f}`] = camada[f];
  }
  const set = (g: PenGroup, cut: number, inner: number, view: number): void => {
    out[`${g}.cut`] = cut; out[`${g}.inner`] = inner; out[`${g}.view`] = view; out[`${g}.elev`] = view;
  };
  for (const g of ['column', 'beam', 'footing', 'slab', 'floor'] as const) set(g, 0.5, 0.13, g === 'column' || g === 'beam' || g === 'footing' ? 0.25 : 0.13);
  for (const g of ['roof', 'stair', 'ramp'] as const) set(g, 0.5, 0.13, 0.25);
  for (const g of ['door', 'window'] as const) set(g, 0.25, 0.13, 0.13);
  for (const g of ['ceiling', 'railing', 'brise', 'vegetacao', 'component', 'mass', 'pool', 'generic'] as const) set(g, 0.25, 0.13, 0.13);
  set('room', 0.13, 0.13, 0.13);
  out['site.cut'] = 0.5; out['site.major'] = 0.25; out['site.minor'] = 0.13; out['site.elev'] = 0.25;
  out['lot.view'] = 0.5;
  out.dim = 0.18; out.hatch = 0.13; out.axis = 0.13; out.projection = 0.13; out.hidden = 0.13;
  out['cutMark.ends'] = 0.5; out['cutMark.mid'] = 0.13;
  out['mep.rede'] = 0.18;
  out['det.concreto'] = 0.25; out['det.barra'] = 0.7; out['det.arranque'] = 0.7; out['det.estribo'] = 0.22;
  out['det.forma'] = 0.5; out['det.cota'] = 0.13; out['det.tabela'] = 0.18;
  return out;
}

const DEFAULT_DASH: Partial<Record<PenKey, PenDash>> = { axis: 'dash-dot', projection: 'dash-dot-dot', hidden: 'dashed' };

/** Tabela padrão (cópia nova a cada chamada). */
export function defaultPenTable(mode: PenMode = 'fixed'): PenTable {
  const mm = defaultMm();
  const rows = {} as Record<PenKey, PenEntry>;
  for (const k of PEN_KEYS) rows[k] = { mm: mm[k], ...(DEFAULT_DASH[k] ? { dash: DEFAULT_DASH[k] } : {}) };
  return { mode, rows };
}

/** Passo da série (1 = mais grosso), com os extremos presos. Valor fora da série devolve `null`. */
function noDaSerie(mm: number): number | null {
  const i = PEN_SERIES.findIndex((s) => Math.abs(s - mm) < 0.005);
  return i < 0 ? null : i;
}

/** Quantos passos de série a escala soma: até 1:25 = 2; até 1:50 = 1; de 1:75 em diante = 0. */
export function penSteps(scale: number): number {
  return scale <= 25 ? 2 : scale <= 50 ? 1 : 0;
}

/** Valor de `mm` (em 1:100) na escala 1:`scale`, no modo por escala. Fora da série: ×2 e ×1,4, a 0,01. */
export function penScaled(mm: number, scale: number): number {
  const steps = penSteps(scale);
  if (steps === 0) return mm;
  const i = noDaSerie(mm);
  if (i !== null) return PEN_SERIES[Math.min(PEN_SERIES.length - 1, i + steps)]!;
  return r2(mm * (steps === 2 ? 2 : 1.4));
}

/** Chaves de anotação: cotas, textos e chamadas não mudam com a escala. */
const FIXA_NA_ESCALA: ReadonlySet<PenKey> = new Set<PenKey>(['dim', 'det.concreto', 'det.barra', 'det.arranque', 'det.estribo', 'det.forma', 'det.cota', 'det.tabela']);

/** Espessura de uma linha da tabela, em mm de papel, na escala 1:`scale`. */
export function penMm(table: PenTable, key: PenKey, scale: number): number {
  const base = table.rows[key]?.mm ?? defaultMm()[key];
  if (table.mode === 'fixed' || FIXA_NA_ESCALA.has(key)) return base;
  return penScaled(base, scale);
}

/** Valores já resolvidos de todas as linhas na escala (o que o desenho e o DXF usam). */
export function penResolved(table: PenTable, scale: number): Record<PenKey, number> {
  const out = {} as Record<PenKey, number>;
  for (const k of PEN_KEYS) out[k] = penMm(table, k, scale);
  return out;
}

/** Chaves de uma categoria gráfica: o que cada uma usa no corte e na vista (e as linhas de dentro). */
export interface PenCategoryKeys { cut: PenKey; view: PenKey; elev: PenKey; inner?: PenKey }

export function penKeysOfCategory(c: GraphicsCategory): PenCategoryKeys {
  switch (c) {
    case 'wall': return { cut: 'wall.cut', view: 'wall.view', elev: 'wall.elev' };
    case 'site': return { cut: 'site.cut', view: 'site.major', elev: 'site.elev', inner: 'site.minor' };
    case 'lot': return { cut: 'lot.view', view: 'lot.view', elev: 'lot.view' };
    case 'annotation': return { cut: 'dim', view: 'dim', elev: 'dim' };
    case 'plumbingFixture':
    case 'electricalFixture':
    case 'mechanicalEquipment':
    case 'component': return { cut: 'component.cut', view: 'component.view', elev: 'component.elev', inner: 'component.inner' };
    default: {
      const g = c as PenGroup;
      return { cut: `${g}.cut`, view: `${g}.view`, elev: `${g}.elev`, inner: `${g}.inner` };
    }
  }
}

/** Tabela salva no projeto, completada com os valores iniciais onde faltar. `undefined` = projeto antigo (tabela legada). */
export function penTableOf(p: { graphics?: { penTable?: PenTable } | undefined }): PenTable | undefined {
  const s = p.graphics?.penTable;
  if (!s) return undefined;
  const base = defaultPenTable(s.mode === 'fixed' ? 'fixed' : 'byScale');
  const rows = { ...base.rows };
  for (const k of PEN_KEYS) {
    const e = s.rows?.[k];
    if (e && typeof e.mm === 'number') rows[k] = { ...base.rows[k], ...e };
  }
  completarDaTabelaAnterior(s.rows as Partial<Record<string, PenEntry>> | undefined, rows);
  return { mode: base.mode, rows };
}

/**
 * Tabela gravada antes das penas por função: a parede traz `wall.structure` e `wall.finish`, os demais elementos desenhavam as
 * camadas com a pena de cortado, e a elevação usava a mesma linha da planta. O que faltar sai daí, para o desenho não mudar.
 */
function completarDaTabelaAnterior(salvas: Partial<Record<string, PenEntry>> | undefined, rows: Record<PenKey, PenEntry>): void {
  if (!salvas) return;
  const falta = (k: PenKey): boolean => typeof salvas[k]?.mm !== 'number';
  for (const g of ['wall', ...PEN_GROUPS] as const) if (falta(`${g}.elev`) && !falta(`${g}.view`)) rows[`${g}.elev`] = { ...rows[`${g}.view`] };
  if (falta('site.elev') && !falta('site.major')) rows['site.elev'] = { ...rows['site.major'] };
  if (salvas['all.cut']) return;
  if (salvas['wall.cut']) rows['all.cut'] = { mm: rows['wall.cut'].mm };
  for (const f of PEN_FUNCTIONS) {
    const antiga = salvas[f === 'structure' ? 'wall.structure' : 'wall.finish'];
    if (typeof antiga?.mm === 'number' && falta(`wall.layer.${f}`)) {
      rows[`wall.layer.${f}`] = { ...antiga };
      rows[`all.layer.${f}`] = { mm: antiga.mm };
    }
    for (const e of PEN_LAYERED) if (e !== 'wall' && falta(`${e}.layer.${f}`) && !falta(`${e}.cut`)) rows[`${e}.layer.${f}`] = { mm: rows[`${e}.cut`].mm };
  }
}

/** Linhas da coluna "Todos" e quem as segue: a pena do elemento segue enquanto tiver o mesmo valor. */
export type PenAllKey = 'all.cut' | `all.layer.${LayerFunction}`;
export const penDoElemento = (e: PenLayered, all: PenAllKey): PenKey => (all === 'all.cut' ? `${e}.cut` : `${e}.layer.${all.slice(10) as LayerFunction}`);
export const penSegueTodos = (table: PenTable, e: PenLayered, all: PenAllKey): boolean => Math.abs(table.rows[penDoElemento(e, all)].mm - table.rows[all].mm) < 0.0005;

/** O que gravar ao mudar "Todos": a própria linha e a de cada elemento que a seguia. As exceções ficam como estão. */
export function valoresAoMudarTodos(table: PenTable, all: PenAllKey, mm: number): Map<PenKey, number> {
  const out = new Map<PenKey, number>([[all, mm]]);
  for (const e of PEN_LAYERED) if (penSegueTodos(table, e, all)) out.set(penDoElemento(e, all), mm);
  return out;
}

/** Pena da divisa de uma camada pelas funções que ela junta (várias = a mais grossa). */
export function penDaCamada(table: { rows: Record<PenKey, PenEntry> }, e: PenLayered, funcoes: Iterable<LayerFunction>): PenLayerKey | undefined {
  let melhor: PenLayerKey | undefined;
  for (const f of funcoes) {
    const k: PenLayerKey = `${e}.layer.${f}`;
    if (!melhor || table.rows[k].mm > table.rows[melhor].mm) melhor = k;
  }
  return melhor;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const DASHES: readonly string[] = ['solid', 'dashed', 'dash-dot', 'dash-dot-dot'];

/** Problemas da tabela de penas no idioma pedido (vazio = válida). */
export function penTableIssues(table: PenTable, lang: Lang = 'pt'): string[] {
  const out: string[] = [];
  if (table.mode !== 'fixed' && table.mode !== 'byScale') out.push(t(lang, 'md_pen_mode'));
  for (const k of PEN_KEYS) {
    const e = table.rows?.[k];
    if (!e || !(typeof e.mm === 'number' && Number.isFinite(e.mm) && e.mm >= 0.01 && e.mm <= 10)) out.push(t(lang, 'md_pen_value', { key: k }));
    else if ((e.color !== undefined && !HEX.test(e.color)) || (e.dash !== undefined && !DASHES.includes(e.dash))) out.push(t(lang, 'md_pen_style', { key: k }));
  }
  return out;
}

/** Conjuntos prontos da tabela nova: padrão, leve (um passo da série abaixo) e forte (um passo acima). */
export type PenTablePresetId = 'standard' | 'light' | 'heavy';

function deslocada(table: PenTable, passo: number): PenTable {
  const rows = {} as Record<PenKey, PenEntry>;
  for (const k of PEN_KEYS) {
    const e = table.rows[k];
    const i = noDaSerie(e.mm);
    rows[k] = k === 'dim' || k.startsWith('det.') || i === null ? { ...e } : { ...e, mm: PEN_SERIES[Math.max(0, Math.min(PEN_SERIES.length - 1, i + passo))]! };
  }
  return { mode: table.mode, rows };
}

export function penTablePreset(id: PenTablePresetId, mode: PenMode = 'fixed'): PenTable {
  const base = defaultPenTable(mode);
  return id === 'light' ? deslocada(base, -1) : id === 'heavy' ? deslocada(base, 1) : base;
}

/** Tabelas iguais (valor, cor, traço e modo)? */
export function samePenTable(a: PenTable, b: PenTable): boolean {
  return a.mode === b.mode && PEN_KEYS.every((k) => a.rows[k].mm === b.rows[k].mm && a.rows[k].color === b.rows[k].color && a.rows[k].dash === b.rows[k].dash);
}

/**
 * Cabe a divisa entre camadas no papel? A camada tem `espessuraM` (m) e, na escala 1:`scale`, `espessuraM·1000/scale` mm de
 * papel; as duas linhas que a limitam somam `2·mm`. Se a camada é mais fina que as linhas, a divisa vira mancha e não se desenha.
 */
export function divisaCabeNoPapel(espessuraM: number, scale: number, mm: number): boolean {
  return (espessuraM * 1000) / scale >= 2 * mm;
}

/** Espessura equivalente (2·área/perímetro, em metros) de um polígono com furos: decide se a divisa de uma camada cabe no papel. */
export function espessuraDoPoligono(poly: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>): number {
  const outer = poly[0];
  if (!outer || outer.length < 3) return 0;
  let per = 0;
  let area = 0;
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i]!;
    const b = outer[(i + 1) % outer.length]!;
    per += Math.hypot(a.x - b.x, a.y - b.y);
    area += a.x * b.y - b.x * a.y;
  }
  return per > 0 ? Math.abs(area) / per : 0;
}
