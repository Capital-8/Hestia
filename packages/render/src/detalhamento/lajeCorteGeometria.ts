import type { Vec2 } from '@hestia/geom';
import {
  beamElevationSpan,
  beamPolygon,
  columnElevationSpan,
  columnPolygon,
  findBeamType,
  findColumnType,
  isBeam,
  isColumn,
} from '@hestia/model';
import { chamadaDaPosicao, corDaMalha } from './chamadas.ts';
import { type BarraLocal, type GrupoBarras, extensao } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import type { ContextoLaje } from './laje.ts';
import { faceDe, TOL_CORTE_M, type EixoCorte, type PlanoCorte } from './lajeCorte.ts';
import { marcaDaPeca } from './iguais.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Largura útil (mm de papel) das linhas de planta e corte na composição do detalhamento. */
export const LARGURA_MAX_CORTE_MM = 640;

interface BarraNoCorte {
  barra: BarraLocal;
  /** Perfil longitudinal no plano do corte: x já relativo ao início do corte (m), y = altura (m). */
  perfil?: Vec2[];
  /** Pontos de barras transversais cortadas: x relativo ao início do corte, y = altura. */
  pontos: Vec2[];
}

export interface ItemNoCorte {
  grupo: GrupoBarras;
  dir: EixoCorte;
  papel: 'barra' | 'barra-negativa';
  face: 'sup' | 'inf';
  raio: number;
  barras: BarraNoCorte[];
}

export interface Intervalo {
  a: number;
  b: number;
}

interface TrechoMapeado extends Intervalo {
  /** Início do trecho no desenho (coordenada x do corte, m). */
  x: number;
}

export interface LayoutCorte {
  quebrado: boolean;
  trechos: TrechoMapeado[];
  gapM: number;
  larguraM: number;
  contem: (s: number) => boolean;
  paraX: (s: number) => number;
}

export interface ApoioCorte {
  id: string;
  marca: string;
  tipo: 'viga' | 'pilar';
  s0: number;
  s1: number;
  z0: number;
  z1: number;
}

function intersectaSegmentoPlano(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  posicao: number,
  dentroIntervalos: (x: number) => boolean,
): Vec2 | null {
  const da = a.y - posicao;
  const db = b.y - posicao;
  const tocandoA = Math.abs(da) <= TOL_CORTE_M;
  const tocandoB = Math.abs(db) <= TOL_CORTE_M;
  if (tocandoA && tocandoB) return null;
  if (!((da > TOL_CORTE_M && db < -TOL_CORTE_M) || (da < -TOL_CORTE_M && db > TOL_CORTE_M) || tocandoA || tocandoB)) return null;
  const denom = db - da;
  if (Math.abs(denom) < 1e-12) return null;
  const t = -da / denom;
  if (t < -1e-9 || t > 1 + 1e-9) return null;
  const tt = Math.max(0, Math.min(1, t));
  const x = a.x + (b.x - a.x) * tt;
  const z = a.z + (b.z - a.z) * tt;
  if (!dentroIntervalos(x)) return null;
  return { x, y: z };
}

export function extrairBarrasNoCorte(c: ContextoLaje, plano: PlanoCorte): { itens: ItemNoCorte[]; emendas: Intervalo[] } {
  const { eixo, cruz, posicao, min, intervalos } = plano;
  const dentroIntervalos = (x: number): boolean => intervalos.some(([lo, hi]) => x >= lo - TOL_CORTE_M && x <= hi + TOL_CORTE_M);
  const itens: ItemNoCorte[] = [];
  const emendas: Intervalo[] = [];
  for (const g of malhasPorDirecao(c.base.grupos)) {
    const dir = direcaoDoGrupo(g);
    const barras: BarraNoCorte[] = [];
    if (dir === eixo) {
      // Uma barra física pode ser formada por duas peças emendadas, com um pequeno afastamento lateral no modelo.
      const fisicas: BarraLocal[][] = [];
      const porEmenda = new Map<string, BarraLocal[]>();
      for (const b of g.barras) {
        const k = b.barra.emenda;
        if (k === undefined) fisicas.push([b]);
        else {
          const l = porEmenda.get(k);
          if (l) l.push(b);
          else porEmenda.set(k, [b]);
        }
      }
      fisicas.push(...porEmenda.values());
      const estacoes = fisicas.map((peças) => {
        const cs = peças.map((b) => {
          const e = extensao(b, cruz);
          return (e.min + e.max) / 2;
        });
        const minC = Math.min(...cs);
        const maxC = Math.max(...cs);
        return { peças, minC, maxC, dist: Math.min(...cs.map((s) => Math.abs(s - posicao))) };
      });
      const exatas = estacoes.filter((e) => e.dist <= TOL_CORTE_M);
      let escolhidas = exatas;
      if (escolhidas.length === 0 && estacoes.length > 0) {
        const minEst = Math.min(...estacoes.map((e) => Math.min(e.minC, e.maxC)));
        const maxEst = Math.max(...estacoes.map((e) => Math.max(e.minC, e.maxC)));
        const espM = (g.posicao.espacamentoCm ?? g.barras[0]?.barra.espacamentoCm ?? 20) / 100;
        const tolProx = Math.max(0.12, espM * 0.75);
        if (posicao >= minEst - tolProx && posicao <= maxEst + tolProx) {
          const dist = Math.min(...estacoes.map((e) => e.dist));
          if (dist <= tolProx) escolhidas = estacoes.filter((e) => Math.abs(e.dist - dist) <= 1e-6);
        }
      }
      for (const e of escolhidas) {
        const perfis: { pts: Vec2[]; eixoMin: number; eixoMax: number }[] = [];
        for (const b of e.peças) {
          const eb = extensao(b, eixo);
          if (!intervalos.some(([lo, hi]) => eb.max >= lo - TOL_CORTE_M && eb.min <= hi + TOL_CORTE_M)) continue;
          const pts = b.pts.map((q) => ({
            x: (eixo === 'u' ? q.u : q.v) - min,
            y: q.z,
          }));
          if (pts.length < 2) continue;
          perfis.push({ pts, eixoMin: eb.min - min, eixoMax: eb.max - min });
          barras.push({ barra: b, perfil: pts, pontos: [] });
        }
        if (perfis.length >= 2) {
          const inicio = Math.max(...perfis.map((p) => p.eixoMin));
          const fim = Math.min(...perfis.map((p) => p.eixoMax));
          if (fim - inicio > 1e-4) emendas.push({ a: inicio, b: fim });
        }
      }
    } else {
      for (const b of g.barras) {
        const pts = b.pts.map((q) => ({
          x: eixo === 'u' ? q.u : q.v,
          y: cruz === 'u' ? q.u : q.v,
          z: q.z,
        }));
        const hit: Vec2[] = [];
        for (let i = 0; i + 1 < pts.length; i++) {
          const q = intersectaSegmentoPlano(pts[i]!, pts[i + 1]!, posicao, dentroIntervalos);
          if (q && !hit.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 1e-5)) hit.push({ x: q.x - min, y: q.y });
        }
        if (hit.length > 0) barras.push({ barra: b, pontos: hit });
      }
    }
    if (barras.length === 0) continue;
    itens.push({
      grupo: g,
      dir,
      papel: corDaMalha(g),
      face: faceDe(g),
      raio: g.barras[0]?.barra.raioM ?? (g.barras[0]?.barra.bitolaMm ?? 8) / 2000,
      barras,
    });
  }
  return { itens, emendas };
}

function intervaloPoligonoNaLinha(poly: readonly Vec2[], eixo: EixoCorte, posicao: number): Intervalo | null {
  const cruz = (q: Vec2): number => (eixo === 'u' ? q.y : q.x);
  const ao = (q: Vec2): number => (eixo === 'u' ? q.x : q.y);
  const vals: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const da = cruz(a) - posicao;
    const db = cruz(b) - posicao;
    if (Math.abs(da) <= TOL_CORTE_M) vals.push(ao(a));
    if (Math.abs(db) <= TOL_CORTE_M) vals.push(ao(b));
    if ((da > TOL_CORTE_M && db < -TOL_CORTE_M) || (da < -TOL_CORTE_M && db > TOL_CORTE_M)) {
      const t = da / (da - db);
      vals.push(ao(a) + (ao(b) - ao(a)) * t);
    }
  }
  if (vals.length < 2) return null;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return hi - lo > 1e-4 ? { a: lo, b: hi } : null;
}

export function apoiosNoCorte(c: ContextoLaje, plano: PlanoCorte): ApoioCorte[] {
  const { eixo, posicao, min, intervalos } = plano;
  const out: ApoioCorte[] = [];
  const noPano = (a: number, b: number): boolean => intervalos.some(([lo, hi]) => b >= lo - min - 0.02 && a <= hi - min + 0.02);
  for (const e of Object.values(c.project.elements)) {
    if (!e) continue;
    if (isBeam(e)) {
      if (e.levelId !== c.slab.levelId) continue;
      const dx = e.b.x - e.a.x;
      const dy = e.b.y - e.a.y;
      const comp = Math.hypot(dx, dy);
      if (comp > 1e-9) {
        // Viga paralela ao corte não é cortada pelo plano: não vira bloco de concreto cortado.
        const along = eixo === 'u' ? Math.abs(dx) / comp : Math.abs(dy) / comp;
        if (along > 0.985) continue;
      }
      const tipo = findBeamType(c.project, e.typeId);
      const poly = beamPolygon(e, tipo).map((q) => c.local(q));
      const iv = intervaloPoligonoNaLinha(poly, eixo, posicao);
      if (!iv) continue;
      const z = beamElevationSpan(c.project, e, tipo);
      const z0 = z.z0 - c.zBase;
      const z1 = z.z1 - c.zBase;
      if (z1 < -0.05 || z0 > c.espessura + 0.05) continue;
      const s0 = iv.a - min;
      const s1 = iv.b - min;
      if (!noPano(s0, s1)) continue;
      out.push({ id: e.id, marca: marcaDaPeca(e, c.project), tipo: 'viga', s0, s1, z0, z1 });
    } else if (isColumn(e)) {
      const tipo = findColumnType(c.project, e.typeId);
      const poly = columnPolygon(e, tipo).map((q) => c.local(q));
      const iv = intervaloPoligonoNaLinha(poly, eixo, posicao);
      if (!iv) continue;
      const z = columnElevationSpan(c.project, e);
      const z0 = z.z0 - c.zBase;
      const z1 = z.z1 - c.zBase;
      // Só pilares que chegam por baixo da laje (os do pavimento de cima não entram no corte da laje).
      if (!(z0 < -0.02 && z1 > -0.02 && z1 <= c.espessura + 0.05)) continue;
      const s0 = iv.a - min;
      const s1 = iv.b - min;
      if (!noPano(s0, s1)) continue;
      out.push({ id: e.id, marca: marcaDaPeca(e, c.project), tipo: 'pilar', s0, s1, z0, z1 });
    }
  }
  out.sort((a, b) => a.s0 - b.s0 || a.id.localeCompare(b.id));
  return out;
}

function mesclarIntervalos(intervalos: readonly Intervalo[], eps = 1e-6): Intervalo[] {
  const ord = intervalos.filter((i) => i.b > i.a + 1e-9).sort((a, b) => a.a - b.a || a.b - b.b);
  const out: Intervalo[] = [];
  for (const iv of ord) {
    const last = out[out.length - 1];
    if (last && iv.a <= last.b + eps) last.b = Math.max(last.b, iv.b);
    else out.push({ a: iv.a, b: iv.b });
  }
  return out;
}

export function planejarLayoutCorte(W: number, escala: number, eventos: readonly Intervalo[]): LayoutCorte {
  const identidade = (): LayoutCorte => ({
    quebrado: false,
    trechos: [{ a: 0, b: W, x: 0 }],
    gapM: 0,
    larguraM: W,
    contem: (s) => s >= -1e-9 && s <= W + 1e-9,
    paraX: (s) => s,
  });
  const lmax = (LARGURA_MAX_CORTE_MM * escala) / 1000;
  if (W * 1000 / escala <= LARGURA_MAX_CORTE_MM + 1e-9) return identidade();
  const clipped = eventos
    .map((iv) => ({ a: Math.max(0, iv.a), b: Math.min(W, iv.b) }))
    .filter((iv) => iv.b > iv.a + 1e-6);
  const base = mesclarIntervalos(clipped);
  if (base.length <= 1 && base[0] && base[0].a <= 1e-6 && base[0].b >= W - 1e-6) return identidade();
  const gaps: { i: number; a: number; b: number }[] = [];
  for (let i = 0; i + 1 < base.length; i++) {
    const a = base[i]!.b;
    const b = base[i + 1]!.a;
    if (b - a > 1e-6) gaps.push({ i, a, b });
  }
  const gapM = (2 * E.simbolo.rupturaMm * escala) / 1000;
  const baseLen = base.reduce((s, iv) => s + iv.b - iv.a, 0);
  const totalGap = gaps.reduce((s, g) => s + g.b - g.a, 0);
  // Reserva o vão visual de uma ruptura por trecho omitido; o que sobra mostra um pedaço de cada trecho repetido.
  const extra = Math.max(0, lmax - baseLen - gaps.length * gapM);
  if (totalGap > 1e-9 && extra >= totalGap - 1e-9) return identidade();
  const ratio = totalGap > 1e-9 ? extra / totalGap : 0;
  const trechosBase = base.map((iv) => ({ ...iv }));
  for (const g of gaps) {
    const gLen = g.b - g.a;
    if (gLen <= 1e-9) continue;
    const mostra = Math.min(gLen, gLen * ratio);
    if (mostra >= gLen - 1e-9) continue;
    const half = mostra / 2;
    if (half > 1e-6) {
      trechosBase[g.i]!.b = Math.min(g.a + gLen, trechosBase[g.i]!.b + half);
      trechosBase[g.i + 1]!.a = Math.max(g.b - gLen, trechosBase[g.i + 1]!.a - half);
    }
  }
  const merged = mesclarIntervalos(trechosBase);
  if (merged.length <= 1 && merged[0] && merged[0].a <= 1e-6 && merged[0].b >= W - 1e-6) return identidade();
  const trechos: TrechoMapeado[] = [];
  let x = 0;
  for (let i = 0; i < merged.length; i++) {
    const iv = merged[i]!;
    if (i > 0) x += gapM;
    trechos.push({ a: iv.a, b: iv.b, x });
    x += iv.b - iv.a;
  }
  const larguraM = x;
  const contem = (s: number): boolean => trechos.some((t) => s >= t.a - 1e-9 && s <= t.b + 1e-9);
  const paraX = (s: number): number => {
    const first = trechos[0]!;
    if (s < first.a) return first.x + (s - first.a);
    const last = trechos[trechos.length - 1]!;
    if (s > last.b) return last.x + (s - last.a);
    for (const t of trechos) if (s >= t.a - 1e-9 && s <= t.b + 1e-9) return t.x + Math.max(0, Math.min(t.b - t.a, s - t.a));
    // Ponto no vão omitido: encosta no trecho à esquerda (só usado em extensões externas).
    const antes = [...trechos].reverse().find((t) => t.b <= s + 1e-9);
    if (antes) return antes.x + (antes.b - antes.a);
    return 0;
  };
  return { quebrado: true, trechos, gapM, larguraM, contem, paraX };
}

/** Recorta uma polilinha (x, y) nos trechos mantidos e devolve os pedaços já mapeados para o desenho. */
export function recortarPolilinha(pts: readonly Vec2[], layout: LayoutCorte): Vec2[][] {
  const out: Vec2[][] = [];
  const mapear = (q: Vec2): Vec2 => ({ x: layout.paraX(q.x), y: q.y });
  if (!layout.quebrado) {
    // Emenda pares consecutivos com mesmo x (perfil dobrado) num traço só, como no desenho inteiro.
    const unico: Vec2[] = [];
    for (const q of pts) if (unico.length === 0 || Math.hypot(unico[unico.length - 1]!.x - q.x, unico[unico.length - 1]!.y - q.y) > 1e-9) unico.push(q);
    out.push(unico.map(mapear));
    return out;
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const dx = b.x - a.x;
    if (Math.abs(dx) < 1e-9) {
      if (layout.contem(a.x)) out.push([mapear(a), mapear(b)]);
      continue;
    }
    for (const t of layout.trechos) {
      const ta = (t.a - a.x) / dx;
      const tb = (t.b - a.x) / dx;
      const lo = Math.max(0, Math.min(ta, tb));
      const hi = Math.min(1, Math.max(ta, tb));
      if (hi - lo <= 1e-9) continue;
      const p0 = { x: a.x + dx * lo, y: a.y + (b.y - a.y) * lo };
      const p1 = { x: a.x + dx * hi, y: a.y + (b.y - a.y) * hi };
      out.push([mapear(p0), mapear(p1)]);
    }
  }
  return out;
}

export function pontoNoPerfil(pts: readonly Vec2[], frac: number): Vec2 {
  const segs: number[] = [];
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y);
    segs.push(d);
    total += d;
  }
  if (!(total > 1e-9)) return pts[0] ?? { x: 0, y: 0 };
  let alvo = total * frac;
  for (let i = 0; i < segs.length; i++) {
    const d = segs[i]!;
    if (alvo <= d || i === segs.length - 1) {
      const t = d > 1e-12 ? Math.max(0, Math.min(1, alvo / d)) : 0;
      const a = pts[i]!;
      const b = pts[i + 1]!;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    alvo -= d;
  }
  return pts[pts.length - 1]!;
}

/** Círculo cheio no raio real da barra (sem o mínimo de legibilidade que encostaria na camada vizinha). */
export function pontoDoCorte(p: Pincel, centro: Vec2, raio: number, cor: string): void {
  const r = Math.max(raio, p.m(0.12));
  const pts: Vec2[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (2 * Math.PI * i) / 14;
    pts.push({ x: centro.x + r * Math.cos(a), y: centro.y + r * Math.sin(a) });
  }
  p.preencher(pts, cor);
}

/** `N3 ø8 c/15`: a chamada da posição sem a quantidade e sem o comprimento. */
export function chamadaNoCorte(posicao: Parameters<typeof chamadaDaPosicao>[0], lang: Parameters<typeof chamadaDaPosicao>[1]): string {
  return chamadaDaPosicao(posicao, lang, posicao.quantidade).replace(/^\S+ /, '').replace(/ (C=\d+(-\d+)?|VAR)$/, '');
}

export function cruzaSegmentos(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const orient = (p: Vec2, q: Vec2, r: Vec2): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  const eps = 1e-9;
  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) return true;
  const noSeg = (p: Vec2, q: Vec2, r: Vec2): boolean =>
    Math.abs(orient(p, q, r)) <= eps && r.x >= Math.min(p.x, q.x) - eps && r.x <= Math.max(p.x, q.x) + eps && r.y >= Math.min(p.y, q.y) - eps && r.y <= Math.max(p.y, q.y) + eps;
  return noSeg(a, b, c) || noSeg(a, b, d) || noSeg(c, d, a) || noSeg(c, d, b);
}

export function segmentoCruzaCaixa(a: Vec2, b: Vec2, c: { x0: number; y0: number; x1: number; y1: number }, folga = 0): boolean {
  const x0 = c.x0 - folga;
  const y0 = c.y0 - folga;
  const x1 = c.x1 + folga;
  const y1 = c.y1 + folga;
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [pp, qq] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (Math.abs(pp) < 1e-12) {
      if (qq < 0) return false;
      continue;
    }
    const t = qq / pp;
    if (pp < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}
