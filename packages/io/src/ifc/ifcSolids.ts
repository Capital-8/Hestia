import { OMIT, en, list, num, ref, StepWriter } from './ifcStep.ts';
import { triangularPoligono } from '@hestia/engine';
import type { IfcPlane, IfcPoint, IfcPolygon, IfcPrism, IfcRing } from './ifcTypes.ts';
import { t, type Lang } from '../i18n.ts';

const EPS = 1e-9;

/** Triângulo 3D no sentido da normal para fora. */
type Tri = [P3, P3, P3];

/** Retângulo `width` × `thickness` centrado na origem do sistema local (x ao longo do eixo do vão, y na espessura). */
export function rectOf(width: number, thickness: number): IfcPolygon {
  const hw = width / 2;
  const ht = thickness / 2;
  return [[
    { x: -hw, y: -ht },
    { x: hw, y: -ht },
    { x: hw, y: ht },
    { x: -hw, y: ht },
  ]];
}

/** Área com sinal (positiva no sentido anti-horário, em planta). */
function signedArea(ring: IfcRing): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Anel sem vértices repetidos (consecutivos) nem o de fechamento. Menos de 3 vértices: devolve vazio. */
export function cleanRing(ring: IfcRing): IfcRing {
  const out: IfcRing = [];
  for (const p of ring) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < EPS && Math.abs(last.y - p.y) < EPS) continue;
    out.push(p);
  }
  const first = out[0];
  const end = out[out.length - 1];
  if (out.length > 1 && first && end && Math.abs(first.x - end.x) < EPS && Math.abs(first.y - end.y) < EPS) out.pop();
  return out.length >= 3 ? out : [];
}

/** Área absoluta do anel (em metros quadrados). */
export const ringArea = (ring: IfcRing): number => Math.abs(signedArea(ring));

/** Centro do anel (média dos vértices), em planta. */
export function ringCentroid(ring: IfcRing): IfcPoint {
  const n = Math.max(1, ring.length);
  return {
    x: ring.reduce((s, p) => s + p.x, 0) / n,
    y: ring.reduce((s, p) => s + p.y, 0) / n,
  };
}

/** Direção unitária do centro do primeiro ao do último anel da cadeia; null quando os centros coincidem. */
export function ringChainDirection(rings: readonly IfcRing[]): IfcPoint | null {
  if (rings.length < 2) return null;
  const a = ringCentroid(rings[0]!);
  const b = ringCentroid(rings[rings.length - 1]!);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  return len > EPS ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : null;
}

/** Passo mediano entre os centros de anéis consecutivos (m); null quando não há dois passos. */
export function ringChainStep(rings: readonly IfcRing[]): number | null {
  if (rings.length < 2) return null;
  const steps: number[] = [];
  for (let i = 1; i < rings.length; i++) {
    const a = ringCentroid(rings[i - 1]!);
    const b = ringCentroid(rings[i]!);
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > EPS) steps.push(d);
  }
  if (steps.length === 0) return null;
  steps.sort((x, y) => x - y);
  return steps[Math.floor(steps.length / 2)]!;
}

/** Anel orientado: `ccw` = sentido anti-horário (contorno externo); senão horário (furo). */
function oriented(ring: IfcRing, ccw: boolean): IfcRing {
  const positive = signedArea(ring) > 0;
  return positive === ccw ? ring : [...ring].reverse();
}

/** Polígono limpo: contorno externo anti-horário, furos horários. Anéis sem área saem. */
export function normalizePolygon(polygon: IfcPolygon): IfcPolygon {
  const [outer, ...holes] = polygon;
  const o = outer ? cleanRing(outer) : [];
  if (o.length === 0) return [];
  return [oriented(o, true), ...holes.map(cleanRing).filter((h) => h.length >= 3).map((h) => oriented(h, false))];
}

/** Coordenada de um plano no ponto (x, y). */
export const planeZ = (pl: IfcPlane, p: IfcPoint): number => pl.a * p.x + pl.b * p.y + pl.c;

/** Plano em cota local (relativa ao nível de `elev`). */
export const localPlane = (pl: IfcPlane, elev: number): IfcPlane => ({ a: pl.a, b: pl.b, c: pl.c - elev });

/** Entidade IFCDIRECTION. */
export function direction(w: StepWriter, x: number, y: number, z: number): number {
  return w.add('IFCDIRECTION', [list([num(x), num(y), num(z)])]);
}

/** Entidade IFCAXIS2PLACEMENT3D: origem e, opcional, a direção de X (com ela vai sempre o eixo Z: os dois ou nenhum). */
export function axis3(w: StepWriter, loc: readonly [number, number, number], refDir?: IfcPoint): number {
  const p = w.add('IFCCARTESIANPOINT', [list([num(loc[0]), num(loc[1]), num(loc[2])])]);
  const eixos = refDir ? [ref(direction(w, 0, 0, 1)), ref(direction(w, refDir.x, refDir.y, 0))] : [OMIT, OMIT];
  return w.add('IFCAXIS2PLACEMENT3D', [ref(p), ...eixos]);
}

/** IFCLOCALPLACEMENT relativo a `relTo` (null = raiz do arquivo). */
export function localPlacement(w: StepWriter, relTo: number | null, loc: readonly [number, number, number], refDir?: IfcPoint): number {
  const ax = axis3(w, loc, refDir);
  return w.add('IFCLOCALPLACEMENT', [relTo === null ? OMIT : ref(relTo), ref(ax)]);
}

/** Perfil de área do polígono (contorno e furos). Espera o polígono já normalizado. */
function profileOf(w: StepWriter, polygon: IfcPolygon): number {
  const curve = (ring: IfcRing): number => {
    // O ponto de fechamento é a MESMA entidade do primeiro (regra GEM111: idêntico por referência).
    const pts = ring.map((p) => ref(w.add('IFCCARTESIANPOINT', [list([num(p.x), num(p.y)])])));
    return w.add('IFCPOLYLINE', [list(pts.length > 0 ? [...pts, pts[0]!] : pts)]);
  };
  const [outer, ...holes] = polygon;
  const outerCurve = curve(outer ?? []);
  if (holes.length === 0) return w.add('IFCARBITRARYCLOSEDPROFILEDEF', [en('AREA'), OMIT, ref(outerCurve)]);
  const inner = holes.map((h) => ref(curve(h)));
  return w.add('IFCARBITRARYPROFILEDEFWITHVOIDS', [en('AREA'), OMIT, ref(outerCurve), list(inner)]);
}

/**
 * Sólido por extrusão vertical do polígono: começa em `zBase` (cota local) e sobe `depth`. `origin` é a origem do
 * posicionamento do sólido (padrão, zero); o polígono fica nas coordenadas do posicionamento.
 */
export function extrudeSolid(w: StepWriter, polygon: IfcPolygon, zBase: number, depth: number): number {
  const poly = normalizePolygon(polygon);
  const profile = profileOf(w, poly);
  const pos = axis3(w, [0, 0, zBase]);
  return w.add('IFCEXTRUDEDAREASOLID', [ref(profile), ref(pos), ref(direction(w, 0, 0, 1)), num(depth)]);
}

/**
 * Sólido por extrusão ao longo de um eixo 3D arbitrário (usado para vigas I/T no eixo longitudinal).
 */
export function extrudeHorizontalProfile(
  w: StepWriter,
  profileRing: IfcRing,
  origin: readonly [number, number, number],
  axisDir: readonly [number, number, number],
  refDir: readonly [number, number, number],
  depth: number,
): number {
  const poly = normalizePolygon([profileRing]);
  const profile = profileOf(w, poly);
  const p = w.add('IFCCARTESIANPOINT', [list([num(origin[0]), num(origin[1]), num(origin[2])])]);
  const pos = w.add('IFCAXIS2PLACEMENT3D', [
    ref(p),
    ref(direction(w, axisDir[0], axisDir[1], axisDir[2])),
    ref(direction(w, refDir[0], refDir[1], refDir[2])),
  ]);
  return w.add('IFCEXTRUDEDAREASOLID', [ref(profile), ref(pos), ref(direction(w, 0, 0, 1)), num(depth)]);
}

/** Mapa de planta da parede inclinada: (x, y) do vértice vertical na cota z acima da base. */
export type TiltPlanMap = (x: number, y: number, z: number) => [number, number];

/**
 * Parede reta inclinada: perfil = contorno na base (mapa z=0) e extrusão oblíqua até a cota `height`. A direção é a do
 * deslocamento do topo do primeiro vértice (o cisalhamento é uniforme na reta), normalizada; a profundidade é medida
 * ao longo dela (height / cosθ). Volume = área da base × height.
 */
export function tiltExtrudeSolid(w: StepWriter, polygon: IfcPolygon, map: TiltPlanMap, zBase: number, height: number): number {
  const poly = normalizePolygon(polygon);
  const mapped: IfcPolygon = poly.map((r) => r.map((p) => { const [x, y] = map(p.x, p.y, 0); return { x, y }; }));
  const v = poly[0]![0]!;
  const [x0, y0] = map(v.x, v.y, 0);
  const [x1, y1] = map(v.x, v.y, height);
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy, height);
  const profile = profileOf(w, mapped);
  const pos = axis3(w, [0, 0, zBase]);
  return w.add('IFCEXTRUDEDAREASOLID', [ref(profile), ref(pos), ref(direction(w, dx / len, dy / len, height / len)), num(len)]);
}

/** Parede em arco inclinada: malha triangulada (IFCTRIANGULATEDFACESET) com a base (z=0) e o topo (z=height) mapeados vértice a vértice e laterais em triângulos (partidas nas cotas `zsMid` da junção exata, J4). */
export function tiltBrepSolid(w: StepWriter, polygon: IfcPolygon, map: TiltPlanMap, zBase: number, height: number, lang: Lang = 'pt', zsMid: readonly number[] = []): number {
  const poly = normalizePolygon(polygon);
  if (poly.length === 0) throw new Error(t(lang, 'io_err_ifc_solid_area'));
  const at = (p: IfcPoint, z: number): P3 => { const [x, y] = map(p.x, p.y, z); return { x, y, z: zBase + z }; };
  const tris: Tri[] = [];
  for (const [a, b, c] of triangulatePolygon2D(poly)) {
    tris.push([at(a, height), at(b, height), at(c, height)]);
    tris.push([at(a, 0), at(c, 0), at(b, 0)]);
  }
  const zl = [0, ...zsMid.filter((z) => z > 1e-9 && z < height - 1e-9), height];
  for (const ring of poly) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      for (let j = 0; j + 1 < zl.length; j++) {
        const a0 = at(a, zl[j]!), b0 = at(b, zl[j]!), b1 = at(b, zl[j + 1]!), a1 = at(a, zl[j + 1]!);
        tris.push([a0, b0, b1], [a0, b1, a1]);
      }
    }
  }
  return tessellatedSolid(w, tris);
}

/** Sólido fechado de faces triangulares (IFCTRIANGULATEDFACESET): cada triângulo é uma face, com as normais para fora na ordem dada. */
export function brepDeTriangulos(w: StepWriter, tris: ReadonlyArray<readonly [P3, P3, P3]>): number {
  return tessellatedSolid(w, tris);
}

/** Malha triangular fechada em IFCTRIANGULATEDFACESET (IFC4), sem normais explícitas e com os vértices compartilhados. */
function tessellatedSolid(w: StepWriter, tris: ReadonlyArray<readonly [P3, P3, P3]>): number {
  const points: string[] = [];
  const known = new Map<string, number>();
  const indices: string[] = [];
  for (const tri of tris) {
    const ids = tri.map((p) => {
      const key = `(${num(p.x)},${num(p.y)},${num(p.z)})`;
      let id = known.get(key);
      if (id === undefined) {
        id = points.push(key);
        known.set(key, id);
      }
      return id;
    });
    // Triângulo que colapsou na resolução do arquivo não vira face.
    if (new Set(ids).size === 3) indices.push(`(${ids.join(',')})`);
  }
  const coords = w.add('IFCCARTESIANPOINTLIST3D', [list(points)]);
  return w.add('IFCTRIANGULATEDFACESET', [ref(coords), OMIT, OMIT, list(indices), OMIT]);
}

/** Volume com sinal (divergência) de uma malha triangular fechada. */
function signedVolume(tris: ReadonlyArray<readonly [P3, P3, P3]>): number {
  let v = 0;
  for (const [a, b, c] of tris) v += (a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x)) / 6;
  return v;
}

/** Ponto 3D, com a cota já calculada no plano. */
export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** Triângulos de um polígono (contorno e furos) em planta, anti-horários; o recorte de orelhas é o do motor. */
export function triangulatePolygon2D(polygon: IfcPolygon): Array<[IfcPoint, IfcPoint, IfcPoint]> {
  const poly = normalizePolygon(polygon);
  if (poly.length === 0) return [];
  const { positions, indices } = triangularPoligono(poly);
  const at = (i: number): IfcPoint => ({ x: positions[i * 2]!, y: positions[i * 2 + 1]! });
  const out: Array<[IfcPoint, IfcPoint, IfcPoint]> = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = at(indices[i]!), b = at(indices[i + 1]!), c = at(indices[i + 2]!);
    const cruz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(cruz) > 1e-14) out.push(cruz > 0 ? [a, b, c] : [a, c, b]);
  }
  return out;
}

/**
 * Sólido de faces planas trianguladas (IFCTRIANGULATEDFACESET) entre o plano de topo e o de fundo, em cota local.
 * Contorno externo anti-horário e furos horários: as normais saem do sólido. Topo e fundo são triangulados (o volume
 * fica igual ao do prisma); cada aresta de anel vira dois triângulos laterais (ou inclinados, se o topo é inclinado).
 */
export function brepSolid(w: StepWriter, polygon: IfcPolygon, top: IfcPlane, bottom: IfcPlane, lang: Lang = 'pt'): number {
  const poly = normalizePolygon(polygon);
  if (poly.length === 0) throw new Error(t(lang, 'io_err_ifc_solid_area'));
  const tris: Tri[] = [];
  const liftAt = (p: IfcPoint, pl: IfcPlane): P3 => ({ x: p.x, y: p.y, z: planeZ(pl, p) });
  for (const [a, b, c] of triangulatePolygon2D(poly)) {
    tris.push([liftAt(a, top), liftAt(b, top), liftAt(c, top)]);
    tris.push([liftAt(a, bottom), liftAt(c, bottom), liftAt(b, bottom)]);
  }
  for (const ring of poly) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const aTop = liftAt(a, top);
      const aBot = liftAt(a, bottom);
      const bTop = liftAt(b, top);
      const bBot = liftAt(b, bottom);
      tris.push([aTop, aBot, bBot], [aTop, bBot, bTop]);
    }
  }
  if (signedVolume(tris) < 0) for (const tri of tris) tri.reverse();
  return tessellatedSolid(w, tris);
}

/** Prisma de topo e fundo de cota constante (sem inclinação): vira extrusão. */
const isFlatPrism = (pr: IfcPrism): boolean => [pr.top, pr.bottom].every((pl) => pl.a === 0 && pl.b === 0);

/**
 * Representação do corpo do produto a partir de prismas (IFCSHAPEREPRESENTATION no contexto `ctx`, dentro de
 * IFCPRODUCTDEFINITIONSHAPE). Todos de cota constante: extrusões (`SweptSolid`); senão, malhas de faces planas
 * (`Brep`) para todos. Prismas sem área ou sem espessura saem. `elev` é a cota do nível do dono (geometria em cota local).
 */
export function prismsShape(w: StepWriter, ctx: number, prisms: readonly IfcPrism[], elev: number, lang: Lang = 'pt'): number {
  // Sem área, ou extrusão de altura não positiva, o prisma não entra.
  const valid = prisms.filter((pr) => normalizePolygon(pr.polygon).length > 0 && (!isFlatPrism(pr) || pr.top.c > pr.bottom.c));
  const flat = valid.every(isFlatPrism);
  const items = valid.map((pr) => {
    const top = localPlane(pr.top, elev);
    const bottom = localPlane(pr.bottom, elev);
    return flat ? extrudeSolid(w, pr.polygon, bottom.c, top.c - bottom.c) : brepSolid(w, pr.polygon, top, bottom, lang);
  });
  return bodyShape(w, ctx, flat ? 'SweptSolid' : 'Tessellation', items);
}

/**
 * Representação do corpo de um produto: IFCSHAPEREPRESENTATION no contexto `ctx` (tipo `SweptSolid` ou `Tessellation`) dentro de
 * IFCPRODUCTDEFINITIONSHAPE. Devolve o id da definição de forma.
 */
export function bodyShape(w: StepWriter, ctx: number, type: 'SweptSolid' | 'Tessellation', items: readonly number[]): number {
  const rep = w.add('IFCSHAPEREPRESENTATION', [ref(ctx), "'Body'", `'${type}'`, list(items.map(ref))]);
  return w.add('IFCPRODUCTDEFINITIONSHAPE', [OMIT, OMIT, list([ref(rep)])]);
}
