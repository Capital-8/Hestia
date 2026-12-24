/**
 * Recorte da paginação do piso na folha. A folha pinta todos os preenchimentos e só depois as linhas de hachura, então a
 * paginação sairia por cima dos móveis e louças; aqui cada linha perde o trecho que passa sob o que é opaco e vem depois
 * do piso, e o que passa atrás de um texto (sem caixa desenhada). A consulta é espacial (grade de caixas + caixa de
 * cada anel) antes do recorte exato: só os oclusores e as arestas que podem tocar o trecho são testados.
 */
import { textWidthMm } from '@hestia/model';
import type { SheetPath, SheetPoint, SheetText } from './types.ts';

/** Caixa envolvente em mm de papel. */
export interface CaixaOclusor {
  x0: number; y0: number; x1: number; y1: number;
}

/** Grade das caixas dos anéis de um oclusor com muitos anéis (ex.: parede única com os vãos). */
interface IndiceAneis {
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  celulas: Map<number, number[]>;
  vistos: Int32Array;
  selo: number;
}

/** Um polígono que esconde a paginação: anéis (par-ímpar) e a caixa envolvente. */
export interface Oclusor {
  aneis: SheetPoint[][];
  x0: number; y0: number; x1: number; y1: number;
  /** Caixa de cada anel (mesma ordem de `aneis`), para descartar anéis fora da consulta. */
  caixasAneis?: CaixaOclusor[];
  /** Grade das caixas dos anéis quando há muitos anéis; os oclusores pequenos continuam na varredura linear. */
  indiceAneis?: IndiceAneis;
}

/** A partir desta opacidade o preenchimento esconde a paginação (os véus de aéreo, de ambiente e o vidro ficam abaixo). */
export const ALFA_QUE_ESCONDE = 0.75;

/** Folga em mm de papel em torno do texto. */
export const FOLGA_DO_TEXTO_MM = 0.3;

function caixaDePontos(pontos: readonly SheetPoint[]): CaixaOclusor {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pontos) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

/** Lado da célula das grades de caixas (mesma unidade de papel do índice global). */
const LADO_CELULA_MM = 32;

function indiceDosAneis(caixas: readonly CaixaOclusor[]): IndiceAneis | undefined {
  if (caixas.length <= 8) return undefined;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of caixas) {
    if (c.x0 < x0) x0 = c.x0;
    if (c.y0 < y0) y0 = c.y0;
    if (c.x1 > x1) x1 = c.x1;
    if (c.y1 > y1) y1 = c.y1;
  }
  if (!Number.isFinite(x0)) return undefined;
  const nx = Math.max(1, Math.floor((x1 - x0) / LADO_CELULA_MM) + 1);
  const ny = Math.max(1, Math.floor((y1 - y0) / LADO_CELULA_MM) + 1);
  const celulas = new Map<number, number[]>();
  caixas.forEach((c, idx) => {
    const ix0 = Math.max(0, Math.min(nx - 1, Math.floor((c.x0 - x0) / LADO_CELULA_MM)));
    const ix1 = Math.max(0, Math.min(nx - 1, Math.floor((c.x1 - x0) / LADO_CELULA_MM)));
    const iy0 = Math.max(0, Math.min(ny - 1, Math.floor((c.y0 - y0) / LADO_CELULA_MM)));
    const iy1 = Math.max(0, Math.min(ny - 1, Math.floor((c.y1 - y0) / LADO_CELULA_MM)));
    for (let iy = iy0; iy <= iy1; iy++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const chave = ix + iy * nx;
        let lista = celulas.get(chave);
        if (!lista) {
          lista = [];
          celulas.set(chave, lista);
        }
        lista.push(idx);
      }
    }
  });
  return { x0, y0, nx, ny, celulas, vistos: new Int32Array(caixas.length), selo: 0 };
}

export function oclusorDe(aneis: SheetPoint[][]): Oclusor {
  const caixasAneis = aneis.map(caixaDePontos);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of caixasAneis) {
    if (c.x0 < x0) x0 = c.x0;
    if (c.y0 < y0) y0 = c.y0;
    if (c.x1 > x1) x1 = c.x1;
    if (c.y1 > y1) y1 = c.y1;
  }
  return { aneis, x0, y0, x1, y1, caixasAneis, ...(caixasAneis.length > 8 ? { indiceAneis: indiceDosAneis(caixasAneis) } : {}) };
}

/** Caixa do texto na folha (mm, y para cima; `at` é a linha de base), já girada, com a folga. */
export function oclusorDoTexto(t: SheetText): Oclusor {
  const linhas = t.text.split('\n');
  const w = Math.max(...linhas.map((s) => textWidthMm(s, t.sizeMm)));
  const esq = (t.center ? -w / 2 : 0) - FOLGA_DO_TEXTO_MM;
  const dir = (t.center ? w / 2 : w) + FOLGA_DO_TEXTO_MM;
  const topo = t.sizeMm * 0.75 + FOLGA_DO_TEXTO_MM;
  const base = -t.sizeMm * (0.2 + 1.15 * (linhas.length - 1)) - FOLGA_DO_TEXTO_MM;
  const a = (t.rotation * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const anel = ([[esq, base], [dir, base], [dir, topo], [esq, topo]] as const).map(([x, y]) => ({ x: t.at.x + x * c - y * s, y: t.at.y + x * s + y * c }));
  return oclusorDe([anel]);
}

function cruzaAnel(anel: readonly SheetPoint[], x: number, y: number): boolean {
  let d = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!, b = anel[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) d = !d;
  }
  return d;
}

function dentro(o: Oclusor, x: number, y: number): boolean {
  if (x < o.x0 || x > o.x1 || y < o.y0 || y > o.y1) return false;
  const indice = o.indiceAneis;
  if (indice) {
    const ix = Math.max(0, Math.min(indice.nx - 1, Math.floor((x - indice.x0) / LADO_CELULA_MM)));
    const iy = Math.max(0, Math.min(indice.ny - 1, Math.floor((y - indice.y0) / LADO_CELULA_MM)));
    const lista = indice.celulas.get(ix + iy * indice.nx);
    if (!lista) return false;
    let d = false;
    for (const r of lista) {
      const caixa = o.caixasAneis![r]!;
      if (x < caixa.x0 || x > caixa.x1 || y < caixa.y0 || y > caixa.y1) continue;
      if (cruzaAnel(o.aneis[r]!, x, y)) d = !d;
    }
    return d;
  }
  let d = false;
  const caixas = o.caixasAneis;
  for (let r = 0; r < o.aneis.length; r++) {
    const caixa = caixas?.[r];
    if (caixa && (x < caixa.x0 || x > caixa.x1 || y < caixa.y0 || y > caixa.y1)) continue;
    if (cruzaAnel(o.aneis[r]!, x, y)) d = !d;
  }
  return d;
}

/** Contadores do trabalho do recorte (testes de fluidez: contam consultas e arestas, não relógio). */
export interface EstatisticasRecorte {
  /** Chamadas a `recortarPaginacao`. */
  chamadas: number;
  /** Trechos retos de entrada processados. */
  segmentos: number;
  /** Oclusores consultados (depois da grade espacial, quando houver). */
  candidatos: number;
  /** Oclusores cuja caixa encosta no trecho. */
  perto: number;
  /** Arestas testadas no recorte exato (depois da caixa do anel). */
  arestas: number;
  /** Trechos devolvidos (visíveis). */
  saidas: number;
}

const estatisticas: EstatisticasRecorte = { chamadas: 0, segmentos: 0, candidatos: 0, perto: 0, arestas: 0, saidas: 0 };

export function estatisticasRecorteHachura(): EstatisticasRecorte {
  return { ...estatisticas };
}

export function zerarEstatisticasRecorteHachura(): void {
  estatisticas.chamadas = 0;
  estatisticas.segmentos = 0;
  estatisticas.candidatos = 0;
  estatisticas.perto = 0;
  estatisticas.arestas = 0;
  estatisticas.saidas = 0;
}

interface EntradaIndice {
  o: Oclusor;
  /** Ordem na pintura: o oclusor esconde a paginação cujo preenchimento tem índice menor que este; -1 = por cima de tudo. */
  ordem: number;
}

/** Índice espacial de oclusores: grade uniforme das caixas, com a ordem de pintura de cada um. */
export interface IndiceOclusores {
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  celulas: Map<number, number[]>;
  entradas: EntradaIndice[];
  vistos: Int32Array;
  selo: number;
}

/** Monta a grade espacial dos oclusores (caixa de cada um nas células que ela toca). */
export function indiceDeOclusores(entradas: readonly EntradaIndice[]): IndiceOclusores {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of entradas) {
    if (e.o.x0 < x0) x0 = e.o.x0;
    if (e.o.y0 < y0) y0 = e.o.y0;
    if (e.o.x1 > x1) x1 = e.o.x1;
    if (e.o.y1 > y1) y1 = e.o.y1;
  }
  if (!Number.isFinite(x0)) return { x0: 0, y0: 0, nx: 0, ny: 0, celulas: new Map(), entradas: [...entradas], vistos: new Int32Array(entradas.length), selo: 0 };
  const nx = Math.max(1, Math.floor((x1 - x0) / LADO_CELULA_MM) + 1);
  const ny = Math.max(1, Math.floor((y1 - y0) / LADO_CELULA_MM) + 1);
  const celulas = new Map<number, number[]>();
  const indexadas = [...entradas];
  indexadas.forEach((e, idx) => {
    const ix0 = Math.max(0, Math.min(nx - 1, Math.floor((e.o.x0 - x0) / LADO_CELULA_MM)));
    const ix1 = Math.max(0, Math.min(nx - 1, Math.floor((e.o.x1 - x0) / LADO_CELULA_MM)));
    const iy0 = Math.max(0, Math.min(ny - 1, Math.floor((e.o.y0 - y0) / LADO_CELULA_MM)));
    const iy1 = Math.max(0, Math.min(ny - 1, Math.floor((e.o.y1 - y0) / LADO_CELULA_MM)));
    for (let iy = iy0; iy <= iy1; iy++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const chave = ix + iy * nx;
        let lista = celulas.get(chave);
        if (!lista) {
          lista = [];
          celulas.set(chave, lista);
        }
        lista.push(idx);
      }
    }
  });
  return { x0, y0, nx, ny, celulas, entradas: indexadas, vistos: new Int32Array(indexadas.length), selo: 0 };
}

/** Entrada do índice: o oclusor e a ordem de pintura (preenchimentos posteriores à paginação). */
export function entradaDoIndice(o: Oclusor, ordem: number): EntradaIndice {
  return { o, ordem };
}

function candidatosDoIndice(indice: IndiceOclusores, x0: number, y0: number, x1: number, y1: number, ordemMinima: number): Oclusor[] {
  if (indice.entradas.length === 0 || indice.nx === 0 || indice.ny === 0) return [];
  const ix0 = Math.max(0, Math.min(indice.nx - 1, Math.floor((x0 - indice.x0) / LADO_CELULA_MM)));
  const ix1 = Math.max(0, Math.min(indice.nx - 1, Math.floor((x1 - indice.x0) / LADO_CELULA_MM)));
  const iy0 = Math.max(0, Math.min(indice.ny - 1, Math.floor((y0 - indice.y0) / LADO_CELULA_MM)));
  const iy1 = Math.max(0, Math.min(indice.ny - 1, Math.floor((y1 - indice.y0) / LADO_CELULA_MM)));
  const selo = ++indice.selo;
  const out: Oclusor[] = [];
  for (let iy = iy0; iy <= iy1; iy++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      const lista = indice.celulas.get(ix + iy * indice.nx);
      if (!lista) continue;
      for (const idx of lista) {
        if (indice.vistos[idx] === selo) continue;
        indice.vistos[idx] = selo;
        const e = indice.entradas[idx]!;
        if (!(e.ordem < 0 || e.ordem > ordemMinima)) continue;
        estatisticas.candidatos++;
        if (e.o.x0 <= x1 && e.o.x1 >= x0 && e.o.y0 <= y1 && e.o.y1 >= y0) out.push(e.o);
      }
    }
  }
  return out;
}

interface OpcoesRecorte {
  indice?: IndiceOclusores;
  ordemMinima?: number;
}

function recortarSegmento(a: SheetPoint, b: SheetPoint, oclusores: readonly Oclusor[], opcoes?: OpcoesRecorte): Array<[SheetPoint, SheetPoint]> {
  estatisticas.segmentos++;
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  let perto: Oclusor[];
  if (opcoes?.indice) {
    perto = candidatosDoIndice(opcoes.indice, x0, y0, x1, y1, opcoes.ordemMinima ?? -1);
  } else {
    perto = [];
    for (const o of oclusores) {
      estatisticas.candidatos++;
      if (o.x0 <= x1 && o.x1 >= x0 && o.y0 <= y1 && o.y1 >= y0) perto.push(o);
    }
  }
  if (perto.length === 0) return [[a, b]];
  estatisticas.perto += perto.length;
  const dx = b.x - a.x, dy = b.y - a.y;
  const cortes = [0, 1];
  const cortarAnel = (anel: readonly SheetPoint[]): void => {
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const p = anel[j]!, q = anel[i]!;
      estatisticas.arestas++;
      const ex = q.x - p.x, ey = q.y - p.y;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / den;
      const u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cortes.push(t);
    }
  };
  for (const o of perto) {
    const indice = o.indiceAneis;
    if (indice) {
      const ix0 = Math.max(0, Math.min(indice.nx - 1, Math.floor((x0 - indice.x0) / LADO_CELULA_MM)));
      const ix1 = Math.max(0, Math.min(indice.nx - 1, Math.floor((x1 - indice.x0) / LADO_CELULA_MM)));
      const iy0 = Math.max(0, Math.min(indice.ny - 1, Math.floor((y0 - indice.y0) / LADO_CELULA_MM)));
      const iy1 = Math.max(0, Math.min(indice.ny - 1, Math.floor((y1 - indice.y0) / LADO_CELULA_MM)));
      const selo = ++indice.selo;
      for (let iy = iy0; iy <= iy1; iy++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const lista = indice.celulas.get(ix + iy * indice.nx);
          if (!lista) continue;
          for (const r of lista) {
            if (indice.vistos[r] === selo) continue;
            indice.vistos[r] = selo;
            const caixa = o.caixasAneis![r]!;
            if (caixa.x0 > x1 || caixa.x1 < x0 || caixa.y0 > y1 || caixa.y1 < y0) continue;
            cortarAnel(o.aneis[r]!);
          }
        }
      }
    } else {
      for (let r = 0; r < o.aneis.length; r++) {
        const caixa = o.caixasAneis?.[r];
        if (caixa && (caixa.x0 > x1 || caixa.x1 < x0 || caixa.y0 > y1 || caixa.y1 < y0)) continue;
        cortarAnel(o.aneis[r]!);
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

/** As linhas da paginação sem os trechos escondidos. Com `opcoes.indice`, usa a grade espacial e a ordem de pintura. */
export function recortarPaginacao(paths: readonly SheetPath[], oclusores: readonly Oclusor[], opcoes?: OpcoesRecorte): SheetPath[] {
  estatisticas.chamadas++;
  if (oclusores.length === 0 && !opcoes?.indice) return [...paths];
  const out: SheetPath[] = [];
  for (const p of paths) {
    if (p.closed || p.pts.length !== 2) {
      out.push(p);
      continue;
    }
    for (const [a, b] of recortarSegmento(p.pts[0]!, p.pts[1]!, oclusores, opcoes)) out.push({ ...p, pts: [a, b] });
  }
  estatisticas.saidas += out.length;
  return out;
}
