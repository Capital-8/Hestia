/**
 * Faixa de concreto em cima de viga: a tira estreita entre um vão e a viga que o contorna pertence à viga, não é vão de
 * laje e não recebe barra, gancho nem cota.
 */
import { pointInRing, type Vec2 } from '@hestia/geom';
import { beamPolygon, findBeamType } from './beam.ts';
import { isBeam, type Project, type Slab } from './types.ts';

/** Largura mínima de concreto fora das vigas para haver o que armar (m). */
export const LAJE_UTIL_MINIMA_M = 0.1;

/** Contornos das vigas de apoio declaradas nas bordas da laje. */
export function vigasDeApoioDaLaje(project: Project, slab: Slab): Vec2[][] {
  const out: Vec2[][] = [];
  const vistas = new Set<string>();
  for (const apoio of slab.apoiosBorda ?? []) {
    if (apoio.tipo === 'livre' || !apoio.vigaId || vistas.has(apoio.vigaId)) continue;
    vistas.add(apoio.vigaId);
    const viga = project.elements[apoio.vigaId];
    if (viga && isBeam(viga) && viga.levelId === slab.levelId) out.push(beamPolygon(viga, findBeamType(project, viga.typeId)));
  }
  return out;
}

/** Trecho (frações de a→b) dentro de um quadrilátero convexo, ou `null`. */
function dentroDoConvexo(poligono: readonly Vec2[], a: Vec2, b: Vec2): [number, number] | null {
  const n = poligono.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poligono[i]!.x * poligono[(i + 1) % n]!.y - poligono[(i + 1) % n]!.x * poligono[i]!.y;
  const s = area >= 0 ? 1 : -1;
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < n; i++) {
    const p = poligono[i]!;
    const q = poligono[(i + 1) % n]!;
    const lado = (v: Vec2): number => (s * ((q.x - p.x) * (v.y - p.y) - (q.y - p.y) * (v.x - p.x))) / Math.hypot(q.x - p.x, q.y - p.y);
    const da = lado(a);
    const db = lado(b);
    if (da < -1e-6 && db < -1e-6) return null;
    if (da < -1e-6) t0 = Math.max(t0, da / (da - db));
    else if (db < -1e-6) t1 = Math.min(t1, da / (da - db));
    if (t1 <= t0) return null;
  }
  return [t0, t1];
}

/** A barra corre numa tira de concreto colada a uma viga paralela, estreita demais antes de um vão? */
function naBeiradaDaViga(slab: Slab, poligono: readonly Vec2[], a: Vec2, b: Vec2): boolean {
  const comp = Math.hypot(b.x - a.x, b.y - a.y);
  const u = { x: (b.x - a.x) / comp, y: (b.y - a.y) / comp };
  // Só o vão estreita a tira: a barra que passa para a laje vizinha continua tendo concreto ali.
  const concreto = (q: Vec2): boolean => !(slab.holes ?? []).some((h) => pointInRing(q, h));
  for (let i = 0; i < poligono.length; i++) {
    const p = poligono[i]!;
    const q = poligono[(i + 1) % poligono.length]!;
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l < 1e-9 || Math.abs(((q.x - p.x) * u.y - (q.y - p.y) * u.x) / l) > 0.02) continue;
    let n = { x: -(q.y - p.y) / l, y: (q.x - p.x) / l };
    const centro = poligono.reduce((c, v) => ({ x: c.x + v.x / poligono.length, y: c.y + v.y / poligono.length }), { x: 0, y: 0 });
    if ((centro.x - p.x) * n.x + (centro.y - p.y) * n.y > 0) n = { x: -n.x, y: -n.y };
    const estreita = [0.1, 0.5, 0.9].every((f) => {
      const m = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      const d = (m.x - p.x) * n.x + (m.y - p.y) * n.y;
      const ao = ((m.x - p.x) * (q.x - p.x) + (m.y - p.y) * (q.y - p.y)) / l;
      if (d < -1e-6 || d >= LAJE_UTIL_MINIMA_M || ao < 0 || ao > l) return false;
      return !concreto({ x: m.x + n.x * (LAJE_UTIL_MINIMA_M - d), y: m.y + n.y * (LAJE_UTIL_MINIMA_M - d) });
    });
    if (estreita) return true;
  }
  return false;
}

/**
 * Vãos como a armadura os enxerga: a beirada estreita entre um vão e a face de uma viga paralela faz parte do vão,
 * para nenhuma barra entrar nela. Devolve a própria lista quando não há beirada.
 */
export function vaosComBeirada(furos: Vec2[][], vigas: readonly (readonly Vec2[])[]): Vec2[][] {
  let mudou = false;
  const saida = furos.map((furo) => {
    const anel = furo.map((q) => ({ x: q.x, y: q.y }));
    const centro = furo.reduce((c, v) => ({ x: c.x + v.x / furo.length, y: c.y + v.y / furo.length }), { x: 0, y: 0 });
    for (let i = 0; i < furo.length; i++) {
      const a = furo[i]!;
      const b = furo[(i + 1) % furo.length]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1e-9) continue;
      let n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
      if ((centro.x - a.x) * n.x + (centro.y - a.y) * n.y > 0) n = { x: -n.x, y: -n.y };
      for (const viga of vigas) {
        const ate = viga.map((v) => (v.x - a.x) * n.x + (v.y - a.y) * n.y);
        const ao = viga.map((v) => ((v.x - a.x) * (b.x - a.x) + (v.y - a.y) * (b.y - a.y)) / l);
        // Só a viga paralela, ao lado do vão e do lado de fora dele.
        const face = Math.min(...ate);
        if (ate.filter((d) => Math.abs(d - face) < 0.01).length < 2) continue;
        if (!(face > 1e-6 && face < LAJE_UTIL_MINIMA_M) || Math.min(...ao) > l - 0.05 || Math.max(...ao) < 0.05) continue;
        for (const k of [i, (i + 1) % furo.length]) anel[k] = { x: anel[k]!.x + n.x * face, y: anel[k]!.y + n.y * face };
        mudou = true;
        break;
      }
    }
    return anel;
  });
  return mudou ? saida : furos;
}

/** A laje com os vãos efetivos (a mesma referência quando nada muda). */
export function lajeComVaosEfetivos(project: Project, slab: Slab): Slab {
  if (!slab.holes?.length) return slab;
  const holes = vaosComBeirada(slab.holes, vigasDeApoioDaLaje(project, slab));
  return holes === slab.holes ? slab : { ...slab, holes };
}

/** A barra em planta (a→b) não tem laje para armar: vive sobre a viga ou na beirada dela. */
export function barraSoSobreViga(slab: Slab, vigas: readonly (readonly Vec2[])[], a: Vec2, b: Vec2): boolean {
  const comp = Math.hypot(b.x - a.x, b.y - a.y);
  if (comp < 1e-9) return false;
  const trechos = vigas
    .map((v) => dentroDoConvexo(v, a, b))
    .filter((t): t is [number, number] => t !== null)
    .sort((x, y) => x[0] - y[0]);
  let coberto = 0;
  let fim = 0;
  for (const [t0, t1] of trechos) {
    if (t1 <= fim) continue;
    coberto += t1 - Math.max(t0, fim);
    fim = t1;
  }
  if (coberto > 0 && (1 - coberto) * comp < LAJE_UTIL_MINIMA_M) return true;
  return vigas.some((v) => naBeiradaDaViga(slab, v, a, b));
}
