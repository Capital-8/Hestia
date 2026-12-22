import { pointInRing, type Ring, type Vec2 } from '@hestia/geom';
import { geometriaConexaoPlanta } from '@hestia/engine';
import { isComponent, type Component, type Project } from '@hestia/model';
import type { FillOp, StrokeOp } from './types.ts';

/** Caixa (m) de uma lista de pontos XY. */
function caixaDosPontos(pts: readonly Vec2[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of pts) {
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
  }
  return { minX, minY, maxX, maxY };
}

const caixasCruzam = (a: { minX: number; minY: number; maxX: number; maxY: number }, b: { minX: number; minY: number; maxX: number; maxY: number }): boolean =>
  a.minX <= b.maxX + 1e-6 && a.maxX >= b.minX - 1e-6 && a.minY <= b.maxY + 1e-6 && a.maxY >= b.minY - 1e-6;

const dentroDosAneis = (p: Vec2, aneis: readonly Ring[]): boolean => aneis.some((r) => pointInRing(p, r));
const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Meio do segmento que cai dentro ou sobre a borda do anel conta como dentro (a linha do tubo some na bolsa). */
function noAnelOuNaBorda(p: Vec2, aneis: readonly Ring[]): boolean {
  const tol = 1e-6;
  for (const ring of aneis) {
    if (pointInRing(p, ring)) return true;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      if (Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)) <= tol) return true;
    }
  }
  return false;
}

/** Plano da boca: o tubo fica do lado de fora (dot(q - ponto, direcao) >= 0). */
interface PlanoBoca {
  ponto: Vec2;
  direcao: Vec2;
}

const noPlanoExterno = (q: Vec2, planos: readonly PlanoBoca[]): boolean =>
  planos.every((hp) => (q.x - hp.ponto.x) * hp.direcao.x + (q.y - hp.ponto.y) * hp.direcao.y >= -1e-9);

/** Intervalos [t0, t1] do segmento a→b que ficam FORA das conexões (do lado externo das bocas e fora dos contornos). */
function intervalosFora(a: Vec2, b: Vec2, aneis: readonly Ring[], planos: readonly PlanoBoca[]): Array<[number, number]> {
  const ts: number[] = [0, 1];
  const rx = b.x - a.x, ry = b.y - a.y;
  for (const ring of aneis) {
    for (let i = 0; i < ring.length; i++) {
      const c = ring[i]!;
      const d = ring[(i + 1) % ring.length]!;
      const sx = d.x - c.x, sy = d.y - c.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-14) continue;
      const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
      const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
      if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(Math.min(1, Math.max(0, t)));
    }
  }
  for (const hp of planos) {
    const den = rx * hp.direcao.x + ry * hp.direcao.y;
    if (Math.abs(den) < 1e-14) continue;
    const t = ((hp.ponto.x - a.x) * hp.direcao.x + (hp.ponto.y - a.y) * hp.direcao.y) / den;
    if (t > 1e-9 && t < 1 - 1e-9) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const unicos: number[] = [];
  for (const t of ts) if (unicos.length === 0 || t - unicos[unicos.length - 1]! > 1e-9) unicos.push(t);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < unicos.length; i++) {
    const t0 = unicos[i]!, t1 = unicos[i + 1]!;
    if (t1 - t0 <= 1e-9) continue;
    const meio = lerp(a, b, (t0 + t1) / 2);
    if (noPlanoExterno(meio, planos) && !noAnelOuNaBorda(meio, aneis)) out.push([t0, t1]);
  }
  return out;
}

/** Recorta um traço removendo o que cai dentro das conexões; as pontas encostam nas bocas dos tubos. */
function recortarTraco(stroke: StrokeOp, aneis: readonly Ring[], planos: readonly PlanoBoca[]): StrokeOp[] {
  if (stroke.pts.length < 2) return [stroke];
  const bb = caixaDosPontos(stroke.pts);
  if (!aneis.some((r) => caixasCruzam(bb, caixaDosPontos(r)))) return [stroke];
  const pts = stroke.pts;
  const n = pts.length;
  const total = stroke.closed ? n : n - 1;
  let cortou = pts.some((q) => dentroDosAneis(q, aneis) || !noPlanoExterno(q, planos));
  if (!cortou) {
    for (let i = 0; i < total && !cortou; i++) {
      const a = pts[i]!, b = pts[(i + 1) % n]!;
      const ivs = intervalosFora(a, b, aneis, planos);
      if (ivs.length !== 1 || ivs[0]![0] > 1e-9 || ivs[0]![1] < 1 - 1e-9) cortou = true;
    }
  }
  if (!cortou) return [stroke];

  const saida: StrokeOp[] = [];
  let atual: Vec2[] = [];
  const fechar = (): void => {
    if (atual.length >= 2) saida.push({ ...stroke, pts: atual, closed: false });
    atual = [];
  };
  for (let i = 0; i < total; i++) {
    const a = pts[i]!, b = pts[(i + 1) % n]!;
    const ivs = intervalosFora(a, b, aneis, planos);
    if (ivs.length === 0) {
      fechar();
      continue;
    }
    const comp = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const fora = 1e-7 / comp;
    for (let k = 0; k < ivs.length; k++) {
      const [t0, t1] = ivs[k]!;
      // Afasta a ponta livre 0,1 µm do contorno: encosta na boca sem o teste de ponto-em-polígono confundir a borda.
      const ta = t0 > 1e-9 ? Math.min(t1, t0 + fora) : t0;
      const tb = t1 < 1 - 1e-9 ? Math.max(ta, t1 - fora) : t1;
      const A = lerp(a, b, ta), B = lerp(a, b, tb);
      const ult = atual[atual.length - 1];
      if (k === 0 && t0 <= 1e-9 && ult && Math.hypot(ult.x - A.x, ult.y - A.y) <= 1e-7) {
        atual.push(B);
      } else {
        fechar();
        atual = [A, B];
      }
    }
    if (ivs[ivs.length - 1]![1] < 1 - 1e-9) fechar();
  }
  fechar();
  // Ponta que encosta num vértice/borda ainda classificada como dentro pelo teste de polígono: recua 0,1 µm para fora.
  for (const s of saida) {
    const q = s.pts;
    if (q.length < 2) continue;
    const inicio = q[0]!, seg1 = q[1]!;
    if (dentroDosAneis(inicio, aneis) || !noPlanoExterno(inicio, planos)) {
      const l = Math.hypot(seg1.x - inicio.x, seg1.y - inicio.y) || 1;
      q[0] = { x: inicio.x + ((seg1.x - inicio.x) / l) * 1e-7, y: inicio.y + ((seg1.y - inicio.y) / l) * 1e-7 };
    }
    const fim = q[q.length - 1]!, ant = q[q.length - 2]!;
    if (dentroDosAneis(fim, aneis) || !noPlanoExterno(fim, planos)) {
      const l = Math.hypot(ant.x - fim.x, ant.y - fim.y) || 1;
      q[q.length - 1] = { x: fim.x + ((ant.x - fim.x) / l) * 1e-7, y: fim.y + ((ant.y - fim.y) / l) * 1e-7 };
    }
  }
  return saida;
}

const CACHE_RECORTE_TUBO = new WeakMap<Component, { res: unknown; vizinhos: Component[]; aneis: Ring[]; planos: PlanoBoca[]; fonte: StrokeOp[]; strokes: StrokeOp[] }>();

/** Contorno das conexões ligadas às pontas do tubo: as linhas do tubo param na boca da peça (não entram nela). */
export function recortarTuboSobreConexoes(p: Project, c: Component, res: unknown, strokes: StrokeOp[]): StrokeOp[] {
  if (!c.ligacoes || strokes.length === 0) return strokes;
  const vizinhos: Component[] = [];
  const aneis: Ring[] = [];
  const planos: PlanoBoca[] = [];
  const vistos = new Set<string>();
  for (const con of Object.values(c.ligacoes)) {
    const id = con?.componenteId;
    if (!id || vistos.has(id)) continue;
    vistos.add(id);
    const nb = p.elements[id];
    if (!isComponent(nb) || nb.levelId !== c.levelId) continue;
    if (p.componentFamilies?.[nb.familyId]?.categoria !== 'conexao_tubo') continue;
    const geo = geometriaConexaoPlanta(p, nb);
    if (geo?.contorno) {
      vizinhos.push(nb);
      aneis.push(geo.contorno);
      const boca = con?.ligacaoId ? geo.bocas.find((b) => b.id === con.ligacaoId) : undefined;
      if (boca && Math.hypot(boca.direcao.x, boca.direcao.y) > 0.2) planos.push({ ponto: boca.ponto, direcao: boca.direcao });
    }
  }
  if (aneis.length === 0) return strokes;
  const guardado = CACHE_RECORTE_TUBO.get(c);
  const mesmo =
    guardado &&
    guardado.res === res &&
    guardado.fonte === strokes &&
    guardado.vizinhos.length === vizinhos.length &&
    guardado.aneis.length === aneis.length &&
    guardado.planos.length === planos.length &&
    guardado.vizinhos.every((v, i) => v === vizinhos[i]) &&
    guardado.aneis.every((r, i) => r === aneis[i]) &&
    guardado.planos.every((q, i) => q.ponto.x === planos[i]!.ponto.x && q.ponto.y === planos[i]!.ponto.y && q.direcao.x === planos[i]!.direcao.x && q.direcao.y === planos[i]!.direcao.y);
  if (mesmo && guardado) return guardado.strokes;
  const recortado = strokes.flatMap((s) => recortarTraco(s, aneis, planos));
  CACHE_RECORTE_TUBO.set(c, { res, vizinhos, aneis, planos, fonte: strokes, strokes: recortado });
  return recortado;
}

/** Parte do anel do lado externo da boca (recorte por semiplano). */
function recortarAnel(ring: Ring, hp: PlanoBoca): Ring {
  const lado = (q: Vec2): number => (q.x - hp.ponto.x) * hp.direcao.x + (q.y - hp.ponto.y) * hp.direcao.y;
  if (ring.every((q) => lado(q) >= -1e-9)) return ring;
  const out: Ring = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const da = lado(a), db = lado(b);
    if (da >= 0) out.push(a);
    if (da * db < 0) out.push(lerp(a, b, da / (da - db)));
  }
  return out;
}

/**
 * O preenchimento do tubo também para na boca da peça: a ponta dentro da bolsa sobrava além do contorno afunilado da redução.
 * Só corta nas bocas das conexões ligadas ao tubo; sem ligação devolve os mesmos `fills`.
 */
export function recortarFillsDoTubo(p: Project, c: Component, fills: FillOp[]): FillOp[] {
  if (!c.ligacoes || fills.length === 0) return fills;
  const planos: PlanoBoca[] = [];
  for (const con of Object.values(c.ligacoes)) {
    const nb = con?.componenteId ? p.elements[con.componenteId] : undefined;
    if (!isComponent(nb) || nb.levelId !== c.levelId) continue;
    if (p.componentFamilies?.[nb.familyId]?.categoria !== 'conexao_tubo') continue;
    const boca = geometriaConexaoPlanta(p, nb)?.bocas.find((b) => b.id === con!.ligacaoId);
    if (boca && Math.hypot(boca.direcao.x, boca.direcao.y) > 0.2) planos.push({ ponto: boca.ponto, direcao: boca.direcao });
  }
  if (planos.length === 0) return fills;
  return fills.map((f) => ({
    ...f,
    polygons: f.polygons.map((poly) => poly.map((ring) => planos.reduce(recortarAnel, ring))).filter((poly) => (poly[0]?.length ?? 0) >= 3),
  }));
}
