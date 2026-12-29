import { PEN_KEYS, penKeysOfCategory, penMm, type GraphicsCategory, type PenDash, type PenKey, type PenTable } from '@hestia/model';
import { espessuraDePapel } from './espessura.ts';
import type { Espessura, StrokeOp } from './types.ts';

/**
 * Espessuras de papel da tabela única de penas já resolvidas para a escala e o zoom de construção: a MESMA conta para a
 * tela, a prancha (PDF) e o DXF (o DXF usa `penMm` do modelo). Projeto sem tabela não passa por aqui.
 */
export type PenEspessuras = Readonly<Record<PenKey, Espessura>>;

export function penEspessuras(table: PenTable, zoom: number, scale: number): PenEspessuras {
  const out = {} as Record<PenKey, Espessura>;
  for (const k of PEN_KEYS) out[k] = espessuraDePapel(penMm(table, k, scale), zoom, scale);
  return out;
}

/** Espessuras de corte, vista e "de dentro" de uma categoria gráfica, pela tabela: `view` na planta, `elev` no corte e na elevação. */
export function penDaCategoria(pen: PenEspessuras, c: GraphicsCategory, vista: 'view' | 'elev' = 'view'): { cut: Espessura; proj: Espessura; inner?: Espessura } {
  const k = penKeysOfCategory(c);
  return { cut: pen[k.cut], proj: pen[k[vista]], ...(k.inner ? { inner: pen[k.inner] } : {}) };
}

/** mm de papel de uma linha da tabela no estilo da categoria, ou `fallback` quando o projeto ainda usa a tabela antiga. */
export function penOuMm(pt: { pen?: PenEspessuras } | undefined, key: PenKey, fallback: number): number {
  return pt?.pen?.[key]?.papel?.mm ?? fallback;
}

/** Cor e traço próprios de uma linha da tabela (só as linhas em que o usuário, ou o padrão, definiu um dos dois). */
export type PenTracos = Readonly<Partial<Record<PenKey, { color?: string; dash?: PenDash }>>>;

export function penTracos(table: PenTable): PenTracos {
  const out: Partial<Record<PenKey, { color?: string; dash?: PenDash }>> = {};
  for (const k of PEN_KEYS) {
    const e = table.rows[k];
    if (e.color || e.dash) out[k] = { ...(e.color ? { color: e.color } : {}), ...(e.dash ? { dash: e.dash } : {}) };
  }
  return out;
}

/** Padrões de traço em mm de papel (cheio, vazio, cheio, vazio...); o ponto é um traço de 0,5 mm. */
const PADRAO_MM: Record<Exclude<PenDash, 'solid'>, readonly number[]> = {
  dashed: [3, 1.2],
  'dash-dot': [8, 1.5, 0.5, 1.5],
  'dash-dot-dot': [8, 1.5, 0.5, 1.5, 0.5, 1.5],
};

/**
 * Divide uma polilinha em pedaços cheios segundo o padrão (em metros do mundo). O traço sai da geometria, portanto vale igual
 * na tela, no PDF e no DXF, e permite "traço e ponto", que o tracejado de dois números não representa.
 */
export function tracejar(pts: ReadonlyArray<{ x: number; y: number }>, closed: boolean, padraoM: readonly number[]): Array<Array<{ x: number; y: number }>> {
  const linha = closed && pts.length > 1 ? [...pts, pts[0]!] : [...pts];
  const out: Array<Array<{ x: number; y: number }>> = [];
  if (linha.length < 2 || padraoM.length < 2 || padraoM.some((x) => !(x > 0))) return [[...pts]];
  let i = 0;
  let resto = padraoM[0]!;
  let cheio = true;
  let atual: Array<{ x: number; y: number }> = [{ ...linha[0]! }];
  for (let k = 0; k < linha.length - 1; k++) {
    const a = linha[k]!;
    const b = linha[k + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let pos = 0;
    while (len - pos > resto + 1e-12) {
      pos += resto;
      const q = { x: a.x + ((b.x - a.x) * pos) / len, y: a.y + ((b.y - a.y) * pos) / len };
      if (cheio) { atual.push(q); out.push(atual); atual = []; } else atual = [q];
      cheio = !cheio;
      i = (i + 1) % padraoM.length;
      resto = padraoM[i]!;
    }
    resto -= len - pos;
    if (cheio) atual.push({ ...b });
  }
  if (cheio && atual.length > 1) out.push(atual);
  return out.length > 0 ? out : [[...pts]];
}

export interface PenaDoTraco { pen?: PenEspessuras; penTraco?: PenTracos; escala?: number }

/**
 * Aplica a linha `key` da tabela a um traço: a espessura de papel, a cor própria e o traço (cheio, tracejado, traço e ponto,
 * traço e dois pontos). Sem tabela no projeto, devolve o traço como veio.
 */
export function comPena(s: StrokeOp, key: PenKey, pt: PenaDoTraco | undefined): StrokeOp[] {
  const e = pt?.pen?.[key];
  if (!pt || !e) return [s];
  const t = pt.penTraco?.[key];
  const base: StrokeOp = { ...s, ...e, ...(t?.color ? { color: t.color } : {}) };
  // O traço da tabela substitui o tracejado do desenho; uma linha contínua por natureza (pavimento de baixo) segue contínua.
  if (!t?.dash || !s.dash) return [base];
  const { dash: _nativo, ...semTraco } = base;
  void _nativo;
  if (t.dash === 'solid') return [semTraco];
  const escala = pt.escala ?? e.papel?.escala ?? 100;
  const padrao = PADRAO_MM[t.dash].map((mm) => (mm * escala) / 1000);
  return tracejar(s.pts, s.closed, padrao).map((p) => ({ ...semTraco, pts: p, closed: false }));
}
