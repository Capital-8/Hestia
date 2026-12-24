/**
 * Recorte da paginação do piso na folha. A folha pinta todos os preenchimentos e só depois as linhas de hachura, então a
 * paginação sairia por cima dos móveis e louças; aqui cada linha perde o trecho que passa sob o que é opaco e vem depois
 * do piso, e o que passa atrás de um texto (sem caixa desenhada).
 */
import type { SheetPath, SheetPoint, SheetText } from './types.ts';

/** Um polígono que esconde a paginação: anéis (par-ímpar) e a caixa envolvente. */
export interface Oclusor {
  aneis: SheetPoint[][];
  x0: number; y0: number; x1: number; y1: number;
}

/** A partir desta opacidade o preenchimento esconde a paginação (os véus de aéreo, de ambiente e o vidro ficam abaixo). */
export const ALFA_QUE_ESCONDE = 0.75;

/** Folga em mm de papel em torno do texto. */
export const FOLGA_DO_TEXTO_MM = 0.3;
const LARGURA_DA_LETRA = 0.62;

export function oclusorDe(aneis: SheetPoint[][]): Oclusor {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const anel of aneis) for (const p of anel) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { aneis, x0, y0, x1, y1 };
}

/** Caixa do texto na folha (mm, y para cima; `at` é a linha de base), já girada, com a folga. */
export function oclusorDoTexto(t: SheetText): Oclusor {
  const linhas = t.text.split('\n');
  const w = Math.max(1, ...linhas.map((s) => s.length)) * t.sizeMm * LARGURA_DA_LETRA;
  const esq = (t.center ? -w / 2 : 0) - FOLGA_DO_TEXTO_MM;
  const dir = (t.center ? w / 2 : w) + FOLGA_DO_TEXTO_MM;
  const topo = t.sizeMm * 0.75 + FOLGA_DO_TEXTO_MM;
  const base = -t.sizeMm * (0.2 + 1.15 * (linhas.length - 1)) - FOLGA_DO_TEXTO_MM;
  const a = (t.rotation * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const anel = ([[esq, base], [dir, base], [dir, topo], [esq, topo]] as const).map(([x, y]) => ({ x: t.at.x + x * c - y * s, y: t.at.y + x * s + y * c }));
  return oclusorDe([anel]);
}

function dentro(o: Oclusor, x: number, y: number): boolean {
  if (x < o.x0 || x > o.x1 || y < o.y0 || y > o.y1) return false;
  let d = false;
  for (const anel of o.aneis) {
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const a = anel[i]!, b = anel[j]!;
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) d = !d;
    }
  }
  return d;
}

function recortarSegmento(a: SheetPoint, b: SheetPoint, oclusores: readonly Oclusor[]): Array<[SheetPoint, SheetPoint]> {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  const perto = oclusores.filter((o) => o.x0 <= x1 && o.x1 >= x0 && o.y0 <= y1 && o.y1 >= y0);
  if (perto.length === 0) return [[a, b]];
  const dx = b.x - a.x, dy = b.y - a.y;
  const cortes = [0, 1];
  for (const o of perto) {
    for (const anel of o.aneis) {
      for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
        const p = anel[j]!, q = anel[i]!;
        const ex = q.x - p.x, ey = q.y - p.y;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / den;
        const u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) cortes.push(t);
      }
    }
  }
  cortes.sort((m, n) => m - n);
  const em = (t: number): SheetPoint => ({ x: a.x + dx * t, y: a.y + dy * t });
  const livres: Array<[number, number]> = [];
  for (let i = 0; i + 1 < cortes.length; i++) {
    const de = cortes[i]!, ate = cortes[i + 1]!;
    if (ate - de < 1e-9) continue;
    const m = em((de + ate) / 2);
    if (perto.some((o) => dentro(o, m.x, m.y))) continue;
    const ultimo = livres[livres.length - 1];
    if (ultimo && Math.abs(ultimo[1] - de) < 1e-9) ultimo[1] = ate;
    else livres.push([de, ate]);
  }
  return livres.map(([de, ate]) => [em(de), em(ate)]);
}

/** As linhas da paginação sem os trechos escondidos. */
export function recortarPaginacao(paths: readonly SheetPath[], oclusores: readonly Oclusor[]): SheetPath[] {
  if (oclusores.length === 0) return [...paths];
  const out: SheetPath[] = [];
  for (const p of paths) {
    if (p.closed || p.pts.length !== 2) {
      out.push(p);
      continue;
    }
    for (const [a, b] of recortarSegmento(p.pts[0]!, p.pts[1]!, oclusores)) out.push({ ...p, pts: [a, b] });
  }
  return out;
}
