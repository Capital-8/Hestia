/* eslint-disable max-lines -- acompanhamento da laje pelas vigas: lote, contorno do grupo, redividisão e herança de dados no mesmo módulo coeso. */
import { boxOf, difference, intersection, multiArea, ringArea, union, type Box, type MultiPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import { beamAxisPolyline, beamJustifyOffsets, findBeamType } from './beam.ts';
import { PREFIXOS_MARCA_ESTRUTURAL } from './camposEstruturais.ts';
import { dividirLajePorVigas } from './lajePaineis.ts';
import { copiarAnel, normalizarPoligono } from './lajePaineisGeometria.ts';
import { motivoAlturaOk } from './lajePaineisVigas.ts';
import { levelElevation } from './queries.ts';
import { slabTypeThickness } from './slab.ts';
import { isBeam, isSlab, type Beam, type Id, type Project, type Slab } from './types.ts';

const EPS_AREA = 1e-7;
const EPS_CONTATO = 1e-6;
const TOL_LINHA_CONTATO = 1e-5;

type VigaRef = Pick<Beam, 'id' | 'a' | 'b' | 'justify' | 'typeId' | 'levelId' | 'zOffset' | 'sag'>;
type DadosPainel = Omit<
  Slab,
  | 'id'
  | 'boundary'
  | 'holes'
  | 'apoiosBorda'
  | 'balanco'
  | 'grupoLancamento'
  | 'grupoContorno'
  | 'grupoFuros'
  | 'contornoEditado'
  | 'avisoPainelUnido'
  | 'avisoAcompanhamento'
  | 'order'
>;

let supressaoAcompanhamento = 0;

/** Executa um lote sem refazer grupos de laje no meio (o lote já traz os painéis prontos). */
export function semAcompanhamentoVigas<T>(fn: () => T): T {
  supressaoAcompanhamento += 1;
  try {
    return fn();
  } finally {
    supressaoAcompanhamento -= 1;
  }
}

interface LoteVigas {
  profundidade: number;
  vigas: VigaRef[];
  antigas: Map<Id, VigaRef>;
  ignorar: Set<string>;
  espelhadas: Set<Id>;
}

let loteVigas: LoteVigas | null = null;

/** Marca um grupo de laje tocado pelo próprio lote (painéis criados, divididos ou trocados): não refazer no fim. */
export function marcarGrupoNoLoteAcompanhamento(grupoId: string | undefined): void {
  if (grupoId !== undefined && loteVigas) loteVigas.ignorar.add(grupoId);
}

function copiarVigaRef(v: VigaRef): VigaRef {
  return { id: v.id, a: { x: v.a.x, y: v.a.y }, b: { x: v.b.x, y: v.b.y }, justify: v.justify, typeId: v.typeId, levelId: v.levelId, zOffset: v.zOffset, sag: v.sag };
}

function mesmaGeometriaViga(a: VigaRef, b: VigaRef): boolean {
  return (
    Math.abs(a.a.x - b.a.x) <= 1e-9 &&
    Math.abs(a.a.y - b.a.y) <= 1e-9 &&
    Math.abs(a.b.x - b.b.x) <= 1e-9 &&
    Math.abs(a.b.y - b.b.y) <= 1e-9 &&
    (a.sag ?? 0) === (b.sag ?? 0) &&
    (a.zOffset ?? 0) === (b.zOffset ?? 0) &&
    a.justify === b.justify &&
    a.typeId === b.typeId &&
    a.levelId === b.levelId
  );
}

function separarVigasAntigas(p: Project, vigas: readonly VigaRef[]): { atuais: VigaRef[]; antigas: Map<Id, VigaRef> } {
  const atuais: VigaRef[] = [];
  const antigas = new Map<Id, VigaRef>();
  for (const v of vigas) {
    const copia = copiarVigaRef(v);
    atuais.push(copia);
    const atual = p.elements[v.id];
    if (!isBeam(atual) || !mesmaGeometriaViga(v, atual)) antigas.set(v.id, copia);
  }
  return { atuais, antigas };
}

/** Executa um `batch` anotando só as vigas alteradas e refazendo os grupos uma única vez no fim, no mesmo desfazer. */
export function executarLoteVigas<T>(p: Project, fn: () => T): T {
  if (!loteVigas) loteVigas = { profundidade: 0, vigas: [], antigas: new Map(), ignorar: new Set(), espelhadas: new Set() };
  const lote = loteVigas;
  lote.profundidade += 1;
  let ok = false;
  try {
    const resultado = fn();
    ok = true;
    return resultado;
  } finally {
    lote.profundidade -= 1;
    if (lote.profundidade <= 0) {
      if (loteVigas === lote) loteVigas = null;
      if (ok && lote.vigas.length > 0) {
        let vigas = lote.vigas;
        if (lote.ignorar.size > 0) {
          const referenciadas = new Set<Id>();
          for (const e of Object.values(p.elements)) {
            if (!isSlab(e) || e.grupoLancamento === undefined || !lote.ignorar.has(e.grupoLancamento)) continue;
            for (const a of e.apoiosBorda ?? []) if (a.vigaId !== undefined) referenciadas.add(a.vigaId);
          }
          vigas = vigas.filter((v) => lote.antigas.has(v.id) || !referenciadas.has(v.id));
        }
        if (vigas.length > 0) {
          aplicarVigasAlteradas(p, vigas, {
            ignorarGrupos: lote.ignorar,
            antigas: lote.antigas,
            espelhadas: lote.espelhadas,
          });
        }
      }
    }
  }
}

interface GrupoAtivo {
  id: string;
  paineis: Slab[];
  niveis: Set<Id>;
  caixa: Box;
}

function expandirCaixa(caixa: Box, pontos: readonly Vec2[]): void {
  for (const q of pontos) {
    if (q.x < caixa.minX) caixa.minX = q.x;
    if (q.x > caixa.maxX) caixa.maxX = q.x;
    if (q.y < caixa.minY) caixa.minY = q.y;
    if (q.y > caixa.maxY) caixa.maxY = q.y;
  }
}

function caixasTocam(a: Box, b: Box, folga = 0): boolean {
  return !(a.maxX + folga < b.minX || a.minX - folga > b.maxX || a.maxY + folga < b.minY || a.minY - folga > b.maxY);
}

function caixaDaViga(p: Project, viga: VigaRef): Box & { levelId: Id } {
  const tipo = findBeamType(p, viga.typeId);
  const folga = Math.max(0.05, (tipo?.width ?? 0.2) / 2 + 0.05) + Math.abs(viga.sag ?? 0);
  const box: Box = {
    minX: Math.min(viga.a.x, viga.b.x) - folga,
    minY: Math.min(viga.a.y, viga.b.y) - folga,
    maxX: Math.max(viga.a.x, viga.b.x) + folga,
    maxY: Math.max(viga.a.y, viga.b.y) + folga,
  };
  return { ...box, levelId: viga.levelId };
}

function gruposAtivos(p: Project): Map<string, GrupoAtivo> {
  const out = new Map<string, GrupoAtivo>();
  for (const id in p.elements) {
    const e = p.elements[id];
    if (!isSlab(e) || e.grupoLancamento === undefined || e.contornoEditado === true) continue;
    let g = out.get(e.grupoLancamento);
    if (!g) {
      g = {
        id: e.grupoLancamento,
        paineis: [],
        niveis: new Set(),
        caixa: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
      };
      out.set(e.grupoLancamento, g);
    }
    g.paineis.push(e);
    g.niveis.add(e.levelId);
    expandirCaixa(g.caixa, e.boundary);
    if (e.grupoContorno) expandirCaixa(g.caixa, e.grupoContorno);
  }
  return out;
}

function maiorPoligono(m: MultiPolygon): Polygon | null {
  let melhor: Polygon | null = null;
  let areaMelhor = 0;
  for (const poly of m) {
    if (!poly[0] || poly[0].length < 3) continue;
    const area = multiArea([poly]);
    if (area > areaMelhor) {
      melhor = poly;
      areaMelhor = area;
    }
  }
  return melhor;
}

function contornoDosPaineis(paineis: readonly Slab[]): { boundary: Vec2[]; holes: Vec2[][] } | null {
  if (paineis.length === 0) return null;
  const uni = union(...paineis.map((s) => [normalizarPoligono(s.boundary, s.holes)]));
  const poly = maiorPoligono(uni);
  if (!poly) return null;
  return { boundary: copiarAnel(poly[0]!), holes: poly.slice(1).map(copiarAnel) };
}

function recortarSegmentoCaixa(a: Vec2, b: Vec2, caixa: Box): { a: Vec2; b: Vec2 } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - caixa.minX, caixa.maxX - a.x, a.y - caixa.minY, caixa.maxY - a.y];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i++) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (Math.abs(pi) < 1e-12) {
      if (qi < -1e-9) return null;
      continue;
    }
    const r = qi / pi;
    if (pi < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  if (t1 - t0 < 1e-9) return null;
  return {
    a: { x: a.x + dx * t0, y: a.y + dy * t0 },
    b: { x: a.x + dx * t1, y: a.y + dy * t1 },
  };
}

function dadosDoPainel(s: Slab): DadosPainel {
  const {
    id: _id,
    boundary: _boundary,
    holes: _holes,
    apoiosBorda: _apoios,
    balanco: _balanco,
    grupoLancamento: _grupo,
    grupoContorno: _contorno,
    grupoFuros: _furos,
    contornoEditado: _editado,
    avisoPainelUnido: _aviso,
    order: _order,
    ...dados
  } = s;
  return dados;
}

function idLivre(p: Project, base: string, usados: Set<Id>): Id {
  let id = base;
  let n = 2;
  while (usados.has(id) || p.elements[id]) {
    id = `${base}_${n}`;
    n += 1;
  }
  return id;
}

/** Comprimento de contato ao longo das arestas coincidentes de dois contornos. */
function contatoEntre(a: readonly Vec2[], b: readonly Vec2[]): number {
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i]!;
    const a1 = a[(i + 1) % a.length]!;
    const dax = a1.x - a0.x;
    const day = a1.y - a0.y;
    const la = Math.hypot(dax, day);
    if (la < 1e-9) continue;
    const ux = dax / la;
    const uy = day / la;
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j]!;
      const b1 = b[(j + 1) % b.length]!;
      const dbx = b1.x - b0.x;
      const dby = b1.y - b0.y;
      const lb = Math.hypot(dbx, dby);
      if (lb < 1e-9) continue;
      const vx = dbx / lb;
      const vy = dby / lb;
      if (Math.abs(ux * vy - uy * vx) > 1e-4) continue;
      const distLinha = Math.abs((b0.x - a0.x) * uy - (b0.y - a0.y) * ux);
      if (distLinha > TOL_LINHA_CONTATO) continue;
      const t0 = (b0.x - a0.x) * ux + (b0.y - a0.y) * uy;
      const t1 = (b1.x - a0.x) * ux + (b1.y - a0.y) * uy;
      const ini = Math.max(0, Math.min(t0, t1));
      const fim = Math.min(la, Math.max(t0, t1));
      if (fim - ini > 1e-7) total += fim - ini;
    }
  }
  return total;
}

interface ContextoRedivisao {
  antigas?: ReadonlyMap<Id, VigaRef>;
  espelhadas?: ReadonlySet<Id>;
}

interface ApoioSegmento {
  a: Vec2;
  b: Vec2;
  tipo: 'face' | 'eixo';
  vigaId: Id;
}

interface LinhaReta {
  p: Vec2;
  d: Vec2;
}

function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

function addEsc(a: Vec2, d: Vec2, k: number): Vec2 {
  return { x: a.x + d.x * k, y: a.y + d.y * k };
}

function cross2(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

function distPontoSegmento(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function projetarNoSegmento(p: Vec2, a: Vec2, b: Vec2, tol: number): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-18) return null;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  if (t <= 1e-7 || t >= 1 - 1e-7) return null;
  const q = { x: a.x + dx * t, y: a.y + dy * t };
  if (Math.hypot(p.x - q.x, p.y - q.y) > tol) return null;
  return t;
}

function segmentosApoiados(antigos: readonly Slab[]): ApoioSegmento[] {
  const out: ApoioSegmento[] = [];
  for (const s of antigos) {
    const n = s.boundary.length;
    for (let i = 0; i < n; i++) {
      const apoio = s.apoiosBorda?.find((a) => a.borda === i);
      if (!apoio || apoio.tipo === 'livre' || apoio.vigaId === undefined) continue;
      out.push({
        a: s.boundary[i]!,
        b: s.boundary[(i + 1) % n]!,
        tipo: apoio.tipo,
        vigaId: apoio.vigaId,
      });
    }
  }
  return out;
}

function acharApoioNoPonto(mid: Vec2, dir: Vec2, segmentos: readonly ApoioSegmento[]): ApoioSegmento | null {
  let melhor: ApoioSegmento | null = null;
  let melhorDist = 5e-4;
  for (const seg of segmentos) {
    const sd = sub(seg.b, seg.a);
    const ls = Math.hypot(sd.x, sd.y);
    if (ls < 1e-9) continue;
    if (Math.abs(cross2(dir, sd)) / ls > 1e-4) continue;
    const d = distPontoSegmento(mid, seg.a, seg.b);
    if (d < melhorDist - 1e-9) {
      melhorDist = d;
      melhor = seg;
    }
  }
  return melhor;
}

function linhaDaVigaSuporte(
  p: Project,
  apoio: ApoioSegmento,
  dirBorda: Vec2,
  base: Slab,
  topo: number,
  fundo: number,
  ctx: ContextoRedivisao,
  linhaAntiga: LinhaReta,
): LinhaReta {
  const viga = p.elements[apoio.vigaId];
  if (!isBeam(viga) || viga.levelId !== base.levelId || !motivoAlturaOk(p, viga, topo, fundo)) return linhaAntiga;
  const tipo = findBeamType(p, viga.typeId);
  const off = beamJustifyOffsets(viga, tipo);
  let s: number;
  if (apoio.tipo === 'eixo') {
    s = off.sMid;
  } else {
    const antiga = ctx.antigas?.get(viga.id);
    const dirRef = antiga
      ? { x: antiga.b.x - antiga.a.x, y: antiga.b.y - antiga.a.y }
      : { x: viga.b.x - viga.a.x, y: viga.b.y - viga.a.y };
    const alinhada = dirRef.x * dirBorda.x + dirRef.y * dirBorda.y >= 0;
    let o1 = alinhada;
    if (ctx.espelhadas?.has(viga.id)) o1 = !o1;
    s = o1 ? off.o1 : off.o2;
  }
  const pts = beamAxisPolyline(viga, s);
  if (pts.length < 2) return linhaAntiga;
  const p0 = pts[0]!;
  const p1 = pts[pts.length - 1]!;
  const d = sub(p1, p0);
  const len = Math.hypot(d.x, d.y);
  if (len < 1e-9) return linhaAntiga;
  return { p: { x: p0.x, y: p0.y }, d: { x: d.x / len, y: d.y / len } };
}

function mesmaLinha(a: LinhaReta, b: LinhaReta): boolean {
  if (Math.abs(cross2(a.d, b.d)) > 1e-6) return false;
  const dist = Math.abs(cross2(sub(b.p, a.p), a.d));
  return dist <= 1e-5;
}

function intersectarLinhas(a: LinhaReta, b: LinhaReta): Vec2 | null {
  const den = cross2(a.d, b.d);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross2(sub(b.p, a.p), b.d) / den;
  const q = addEsc(a.p, a.d, t);
  if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return null;
  return q;
}

function segmentosCruzam(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const r = sub(b, a);
  const s = sub(d, c);
  const den = cross2(r, s);
  const qp = sub(c, a);
  if (Math.abs(den) > 1e-12) {
    const t = cross2(qp, s) / den;
    const u = cross2(qp, r) / den;
    return t > 1e-7 && t < 1 - 1e-7 && u > 1e-7 && u < 1 - 1e-7;
  }
  if (Math.abs(cross2(qp, r)) > 1e-9) return false;
  const l2 = r.x * r.x + r.y * r.y;
  if (l2 < 1e-18) return false;
  const t0 = (qp.x * r.x + qp.y * r.y) / l2;
  const t1 = ((d.x - a.x) * r.x + (d.y - a.y) * r.y) / l2;
  const lo = Math.max(0, Math.min(t0, t1));
  const hi = Math.min(1, Math.max(t0, t1));
  return hi - lo > 1e-7;
}

function anelSimplesValido(ring: Vec2[]): boolean {
  if (ring.length < 3) return false;
  if (!ring.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))) return false;
  if (!(ringArea(ring) > 1e-6)) return false;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-7) return false;
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || j === (i + 1) % n) continue;
      const c = ring[j]!;
      const d = ring[(j + 1) % n]!;
      if (segmentosCruzam(a, b, c, d)) return false;
    }
  }
  return true;
}

function linhaVigaAntigaCoincide(
  viga: VigaRef,
  offset: number,
  mid: Vec2,
  dir: Vec2,
): boolean {
  const pts = beamAxisPolyline(viga as Beam, offset);
  if (pts.length < 2) return false;
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const lx = b.x - a.x;
  const ly = b.y - a.y;
  const len = Math.hypot(lx, ly);
  if (len < 1e-9) return false;
  if (Math.abs(cross2(dir, { x: lx / len, y: ly / len })) > 1e-4) return false;
  const dist = Math.abs(cross2(sub(mid, a), { x: lx / len, y: ly / len }));
  return dist <= 1e-4;
}

function inferirApoioAntigo(
  p: Project,
  mid: Vec2,
  dir: Vec2,
  base: Slab,
  topo: number,
  fundo: number,
  ctx: ContextoRedivisao,
): ApoioSegmento | null {
  if (!ctx.antigas) return null;
  for (const [vigaId, viga] of ctx.antigas) {
    if (viga.levelId !== base.levelId || !motivoAlturaOk(p, viga as Beam, topo, fundo)) continue;
    const tipo = findBeamType(p, viga.typeId);
    const off = beamJustifyOffsets(viga as Beam, tipo);
    if (linhaVigaAntigaCoincide(viga, off.sMid, mid, dir)) {
      return { a: mid, b: { x: mid.x + dir.x, y: mid.y + dir.y }, tipo: 'eixo', vigaId };
    }
    if (linhaVigaAntigaCoincide(viga, off.o1, mid, dir) || linhaVigaAntigaCoincide(viga, off.o2, mid, dir)) {
      return { a: mid, b: { x: mid.x + dir.x, y: mid.y + dir.y }, tipo: 'face', vigaId };
    }
  }
  return null;
}

/**
 * Recompõe o contorno externo do grupo a partir das bordas apoiadas: face/eixo acompanha a viga atual,
 * borda livre fica na linha antiga e só estende/encolhe até cruzar as vizinhas.
 */
function atualizarContornoDoGrupo(
  p: Project,
  antigos: readonly Slab[],
  boundaryAntigo: readonly Vec2[],
  holesAntigos: readonly (readonly Vec2[])[],
  base: Slab,
  ctx: ContextoRedivisao,
): { boundary: Vec2[]; holes: Vec2[][] } | null {
  const anel = copiarAnel(boundaryAntigo);
  if (anel.length < 3 || !(ringArea(anel) > 1e-12)) return null;
  if (ringArea(anel) < 0) anel.reverse();
  const holes = holesAntigos.map(copiarAnel);
  const segmentos = segmentosApoiados(antigos);
  if (segmentos.length === 0) return { boundary: anel, holes };
  const tipoLaje = p.slabTypes?.[base.typeId];
  const espessura = tipoLaje ? slabTypeThickness(tipoLaje) : 0;
  const topo = levelElevation(p, base.levelId) + base.heightOffset;
  const fundo = topo - espessura;
  const verticesPainel: Vec2[] = [];
  for (const s of antigos) for (const q of s.boundary) verticesPainel.push(q);
  const linhas: LinhaReta[] = [];
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i]!;
    const b = anel[(i + 1) % anel.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-9) continue;
    const dirEdge = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const ts = [0, 1];
    for (const q of verticesPainel) {
      const t = projetarNoSegmento(q, a, b, 1e-4);
      if (t !== null) ts.push(t);
    }
    ts.sort((x, y) => x - y);
    const unicos: number[] = [];
    for (const t of ts) if (unicos.length === 0 || t - unicos[unicos.length - 1]! > 1e-6) unicos.push(t);
    for (let k = 0; k + 1 < unicos.length; k++) {
      const t0 = unicos[k]!;
      const t1 = unicos[k + 1]!;
      const p0 = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
      const p1 = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1e-7) continue;
      const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
      const apoio = acharApoioNoPonto(mid, dirEdge, segmentos);
      const linhaAntiga: LinhaReta = { p: p0, d: dirEdge };
      const apoioFinal = apoio ?? inferirApoioAntigo(p, mid, dirEdge, base, topo, fundo, ctx);
      const linha = apoioFinal
        ? linhaDaVigaSuporte(p, apoioFinal, dirEdge, base, topo, fundo, ctx, linhaAntiga)
        : linhaAntiga;
      if (linhas.length > 0 && mesmaLinha(linhas[linhas.length - 1]!, linha)) continue;
      linhas.push(linha);
    }
  }
  while (linhas.length > 2 && mesmaLinha(linhas[0]!, linhas[linhas.length - 1]!)) linhas.pop();
  if (linhas.length < 3) return null;
  const novo: Vec2[] = [];
  for (let i = 0; i < linhas.length; i++) {
    const q = intersectarLinhas(linhas[(i - 1 + linhas.length) % linhas.length]!, linhas[i]!);
    if (!q) return null;
    novo.push(q);
  }
  for (let i = 0; i < novo.length; i++) {
    const a = novo[i]!;
    const b = novo[(i + 1) % novo.length]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-7) return null;
  }
  if (!anelSimplesValido(novo)) return null;
  return { boundary: novo, holes };
}

function avisarSemSolucao(p: Project, antigos: readonly Slab[]): void {
  for (const s of antigos) {
    const atual = p.elements[s.id];
    if (!isSlab(atual) || (atual.avisoAcompanhamento === true && atual.avisoPainelUnido === true)) continue;
    p.elements[s.id] = { ...atual, avisoAcompanhamento: true, avisoPainelUnido: true };
  }
}

function proximaMarcaEstruturalLivre(usadas: Set<string>): string {
  const prefixo = PREFIXOS_MARCA_ESTRUTURAL.slab;
  let n = 1;
  let marca = `${prefixo}${n}`;
  while (usadas.has(marca)) {
    n += 1;
    marca = `${prefixo}${n}`;
  }
  usadas.add(marca);
  return marca;
}

function proximaMarcaTextoDeLaje(usadas: Set<string>): string {
  let n = 1;
  let mark = `L${n}`;
  while (usadas.has(mark)) {
    n += 1;
    mark = `L${n}`;
  }
  usadas.add(mark);
  return mark;
}

function solucaoValida(
  antigos: readonly Slab[],
  novos: ReadonlyArray<{ boundary: Vec2[]; holes: Vec2[][]; apoiosBorda: Slab['apoiosBorda'] }>,
  shapesNovos: readonly MultiPolygon[],
): boolean {
  let areaSoma = 0;
  for (const s of novos) {
    const a = multiArea([normalizarPoligono(s.boundary, s.holes)]);
    if (!(a > EPS_AREA)) return false;
    areaSoma += a;
  }
  if (!(areaSoma > 1e-6)) return false;
  const tol = Math.max(1e-4, areaSoma * 1e-3);
  const areaUniao = multiArea(union(...shapesNovos));
  if (Math.abs(areaUniao - areaSoma) > tol) return false;
  if (novos.length === 1 && antigos.length > 1) {
    const temApoio = (novos[0]!.apoiosBorda ?? []).some((a) => a.tipo !== 'livre');
    if (!temApoio) return false;
  }
  return true;
}

function redividirGrupo(p: Project, grupo: GrupoAtivo, ctx: ContextoRedivisao = {}): void {
  const antigos = grupo.paineis
    .slice()
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  if (antigos.length === 0) return;
  const base = antigos[0]!;
  const comContorno = antigos.find((s) => Array.isArray(s.grupoContorno) && s.grupoContorno.length >= 3);
  let fonteContorno: { boundary: Vec2[]; holes: Vec2[][] } | null = contornoDosPaineis(antigos)
    ?? (comContorno && comContorno.grupoContorno
      ? { boundary: copiarAnel(comContorno.grupoContorno), holes: (comContorno.grupoFuros ?? []).map(copiarAnel) }
      : null);
  if (!fonteContorno) return;

  const atualizado = atualizarContornoDoGrupo(p, antigos, fonteContorno.boundary, fonteContorno.holes, base, ctx);
  if (!atualizado) {
    avisarSemSolucao(p, antigos);
    return;
  }
  fonteContorno = atualizado;

  // Painéis que saíram do acompanhamento continuam ocupando o lugar: a parte acompanhada é o contorno menos eles.
  let fonteMulti: MultiPolygon = [normalizarPoligono(fonteContorno.boundary, fonteContorno.holes)];
  let houveDetached = false;
  for (const id in p.elements) {
    const e = p.elements[id];
    if (!isSlab(e) || e.grupoLancamento !== grupo.id || e.contornoEditado !== true || e.levelId !== base.levelId) continue;
    houveDetached = true;
    fonteMulti = difference(fonteMulti, [normalizarPoligono(e.boundary, e.holes)]);
    if (fonteMulti.length === 0) return;
  }
  const fonte = maiorPoligono(fonteMulti);
  if (!fonte) return;
  const boundary = copiarAnel(fonte[0]!);
  const holes = fonte.slice(1).map(copiarAnel);
  fonteContorno = { boundary, holes };

  const entrada: Parameters<typeof dividirLajePorVigas>[1] = {
    boundary: copiarAnel(boundary),
    holes: holes.map(copiarAnel),
    typeId: base.typeId,
    levelId: base.levelId,
    heightOffset: base.heightOffset,
    grupoLancamento: grupo.id,
    dividir: true,
    ignorarGrupoVizinho: grupo.id,
  };
  if (houveDetached) {
    const caixa = boxOf(boundary);
    const vigas: Beam[] = [];
    for (const id in p.elements) {
      const e = p.elements[id];
      if (!isBeam(e) || e.levelId !== base.levelId) continue;
      if (e.sag) {
        vigas.push(e);
        continue;
      }
      const recorte = recortarSegmentoCaixa(e.a, e.b, caixa);
      if (!recorte) continue;
      vigas.push({ ...e, a: recorte.a, b: recorte.b });
    }
    entrada.vigas = vigas;
  }
  const res = dividirLajePorVigas(p, entrada);
  const novos = res.paineis;
  if (novos.length === 0) {
    avisarSemSolucao(p, antigos);
    return;
  }

  const m = antigos.length;
  const n = novos.length;
  const shapesAntigos = antigos.map((s) => [normalizarPoligono(s.boundary, s.holes)]);
  const shapesNovos = novos.map((s) => [normalizarPoligono(s.boundary, s.holes)]);
  if (!solucaoValida(antigos, novos, shapesNovos)) {
    avisarSemSolucao(p, antigos);
    return;
  }
  const boxesAntigos = antigos.map((s) => boxOf(s.boundary));
  const boxesNovos = novos.map((s) => boxOf(s.boundary));
  const comum = Array.from({ length: m }, () => new Float64Array(n));
  const pares: Array<{ oi: number; ni: number; area: number }> = [];
  for (let oi = 0; oi < m; oi++) {
    for (let ni = 0; ni < n; ni++) {
      if (!caixasTocam(boxesAntigos[oi]!, boxesNovos[ni]!)) continue;
      const area = multiArea(intersection(shapesAntigos[oi]!, shapesNovos[ni]!));
      if (!(area > EPS_AREA)) continue;
      comum[oi]![ni] = area;
      pares.push({ oi, ni, area });
    }
  }
  pares.sort((a, b) => b.area - a.area || a.ni - b.ni || a.oi - b.oi);
  const casouAntigo = new Int32Array(m).fill(-1);
  const casouNovo = new Int32Array(n).fill(-1);
  for (const par of pares) {
    if (casouAntigo[par.oi]! >= 0 || casouNovo[par.ni]! >= 0) continue;
    casouAntigo[par.oi] = par.ni;
    casouNovo[par.ni] = par.oi;
  }

  // Painéis sumidos que caíram dentro de um novo painel: dois (ou mais) viraram um, com aviso.
  const unidos = new Uint8Array(n);
  for (let oi = 0; oi < m; oi++) {
    if (casouAntigo[oi]! >= 0) continue;
    for (let ni = 0; ni < n; ni++) {
      if (comum[oi]![ni]! > 1e-5) unidos[ni] = 1;
    }
  }

  const dados = new Array<DadosPainel | null>(n).fill(null);
  const ids = new Array<Id | null>(n).fill(null);
  const ordens = new Array<number | null>(n).fill(null);
  const avisos = new Array<boolean>(n).fill(false);
  let resolvidos = 0;
  for (let ni = 0; ni < n; ni++) {
    const oi = casouNovo[ni]!;
    if (oi < 0) continue;
    const velho = antigos[oi]!;
    dados[ni] = dadosDoPainel(velho);
    ids[ni] = velho.id;
    ordens[ni] = velho.order;
    avisos[ni] = velho.avisoPainelUnido === true && velho.avisoAcompanhamento !== true;
    resolvidos += 1;
  }
  for (let ni = 0; ni < n; ni++) if (unidos[ni]) avisos[ni] = true;

  const contatos = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (!caixasTocam(boxesNovos[i]!, boxesNovos[j]!, 1e-4)) continue;
      const c = contatoEntre(novos[i]!.boundary, novos[j]!.boundary);
      contatos[i]![j] = c;
      contatos[j]![i] = c;
    }
  }
  while (resolvidos < n) {
    let melhorI = -1;
    let melhorJ = -1;
    let melhorContato = EPS_CONTATO;
    for (let i = 0; i < n; i++) {
      if (dados[i]) continue;
      for (let j = 0; j < n; j++) {
        if (!dados[j]) continue;
        const c = contatos[i]![j]!;
        if (c > melhorContato) {
          melhorContato = c;
          melhorI = i;
          melhorJ = j;
        }
      }
    }
    if (melhorI < 0) {
      // Sem contato com painel já resolvido: herda os dados do painel de base do grupo.
      const i = dados.findIndex((x) => !x);
      if (i < 0) break;
      dados[i] = dadosDoPainel(base);
      resolvidos += 1;
      continue;
    }
    dados[melhorI] = dados[melhorJ]!;
    resolvidos += 1;
  }

  const usadasEstruturais = new Set<string>();
  const usadosTexto = new Set<string>();
  for (const e of Object.values(p.elements)) {
    if (!isSlab(e)) continue;
    const m = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (m !== '') usadasEstruturais.add(m);
    const mk = typeof e.mark === 'string' ? e.mark.trim() : '';
    if (mk !== '') usadosTexto.add(mk);
  }

  const usados = new Set<Id>();
  for (const velho of antigos) usados.add(velho.id);
  const finais: Array<{ id: Id; slab: Slab }> = [];
  for (let ni = 0; ni < n; ni++) {
    const id = ids[ni] ?? idLivre(p, `${base.id}_${ni + 1}`, usados);
    usados.add(id);
    const ordem = ordens[ni] ?? p.nextOrder++;
    const novoPainel = casouNovo[ni]! < 0;
    let data: DadosPainel = dados[ni] ?? dadosDoPainel(base);
    if (novoPainel) {
      const {
        marca: _marcaVelha,
        mark: _markVelho,
        marcaFixa: _marcaFixaVelha,
        ...resto
      } = data;
      data = {
        ...resto,
        marca: proximaMarcaEstruturalLivre(usadasEstruturais),
        mark: proximaMarcaTextoDeLaje(usadosTexto),
      };
    }
    const panel = novos[ni]!;
    const slab: Slab = {
      ...data,
      kind: 'slab',
      id,
      boundary: copiarAnel(panel.boundary),
      holes: panel.holes.map(copiarAnel),
      apoiosBorda: panel.apoiosBorda.map((a) => ({ ...a })),
      ...(panel.balanco ? { balanco: true } : {}),
      grupoLancamento: grupo.id,
      grupoContorno: copiarAnel(fonteContorno.boundary),
      grupoFuros: fonteContorno.holes.map(copiarAnel),
      order: ordem,
      ...(avisos[ni] ? { avisoPainelUnido: true } : {}),
    };
    finais.push({ id, slab });
  }
  const idsFinais = new Set(finais.map((x) => x.id));
  for (const velho of antigos) if (!idsFinais.has(velho.id)) delete p.elements[velho.id];
  for (const { id, slab } of finais) p.elements[id] = slab;
}

export interface OpcoesVigasAlteradas {
  ignorarGrupos?: ReadonlySet<string>;
  antigas?: ReadonlyMap<Id, VigaRef>;
  espelhadas?: ReadonlySet<Id>;
}

function aplicarVigasAlteradas(p: Project, vigas: readonly VigaRef[], opcoes: OpcoesVigasAlteradas = {}): void {
  if (vigas.length === 0) return;
  const grupos = gruposAtivos(p);
  if (grupos.size === 0) return;
  const caixas = vigas.map((v) => caixaDaViga(p, v));
  for (const grupo of grupos.values()) {
    if (opcoes.ignorarGrupos?.has(grupo.id)) continue;
    const afetado = caixas.some((c) => grupo.niveis.has(c.levelId) && caixasTocam(grupo.caixa, c));
    if (!afetado) continue;
    redividirGrupo(p, grupo, { antigas: opcoes.antigas, espelhadas: opcoes.espelhadas });
  }
}

/** Refaz a divisão dos grupos de laje afetados pelas vigas (posições antigas e/ou novas). */
export function acompanharVigasAlteradas(
  p: Project,
  vigas: readonly VigaRef[],
  opcoes: OpcoesVigasAlteradas = {},
): void {
  if (supressaoAcompanhamento > 0 || vigas.length === 0) return;
  const separadas = separarVigasAntigas(p, vigas);
  const antigas = new Map<Id, VigaRef>(opcoes.antigas ?? []);
  for (const [id, v] of separadas.antigas) if (!antigas.has(id)) antigas.set(id, v);
  if (loteVigas) {
    for (const id of opcoes.ignorarGrupos ?? []) loteVigas.ignorar.add(id);
    for (const id of opcoes.espelhadas ?? []) loteVigas.espelhadas.add(id);
    for (const v of separadas.atuais) loteVigas.vigas.push(v);
    for (const [id, v] of antigas) if (!loteVigas.antigas.has(id)) loteVigas.antigas.set(id, v);
    return;
  }
  aplicarVigasAlteradas(p, separadas.atuais, { ignorarGrupos: opcoes.ignorarGrupos, antigas, espelhadas: opcoes.espelhadas });
}

/**
 * Acompanha uma transformação sem cópia: painéis transformados junto com as vigas continuam no grupo;
 * painel movido só (ou com apenas parte do grupo) sai do acompanhamento. Depois refaz os grupos das vigas movidas.
 */
export function acompanharTransformacaoVigas(
  p: Project,
  ids: readonly Id[],
  vigasAntes: readonly Beam[],
  opcoes: { espelhado?: boolean } = {},
): void {
  if (supressaoAcompanhamento > 0) return;
  const vigasNovas: Beam[] = [];
  for (const id of ids) {
    const e = p.elements[id];
    if (isBeam(e)) vigasNovas.push(e);
  }
  const movidos = new Map<string, Slab[]>();
  for (const id of ids) {
    const e = p.elements[id];
    if (!isSlab(e) || e.grupoLancamento === undefined || e.contornoEditado === true) continue;
    const lista = movidos.get(e.grupoLancamento) ?? [];
    lista.push(e);
    movidos.set(e.grupoLancamento, lista);
  }
  const ignorarGrupos = new Set<string>();
  if (movidos.size > 0) {
    const grupos = gruposAtivos(p);
    for (const [gid, paineisMovidos] of movidos) {
      marcarGrupoNoLoteAcompanhamento(gid);
      const total = grupos.get(gid)?.paineis.length ?? paineisMovidos.length;
      if (vigasNovas.length > 0 && paineisMovidos.length === total) {
        ignorarGrupos.add(gid);
        continue;
      }
      for (const painel of paineisMovidos) {
        const atual = p.elements[painel.id];
        if (!isSlab(atual)) continue;
        p.elements[atual.id] = { ...atual, contornoEditado: true };
      }
    }
  }
  if (vigasAntes.length > 0 || vigasNovas.length > 0) {
    const espelhadas = new Set<Id>();
    if (opcoes.espelhado) for (const b of vigasNovas) espelhadas.add(b.id);
    acompanharVigasAlteradas(p, [...vigasAntes, ...vigasNovas], { ignorarGrupos, espelhadas });
  }
}
