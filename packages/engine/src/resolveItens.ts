import {
  arcSample,
  boxOf,
  expandBox,
  GradeDeCaixas,
  difference,
  multiArea,
  type Box,
  type MultiPolygon,
} from '@hestia/geom';
import {
  coreSpan,
  FUNCTION_PRIORITY,
  layerPriority,
  layerSpans,
  type Id,
} from '@hestia/model';
import { sAtDepth, toLocal, type WallFrame } from './frame.ts';
import type { EndSpec, WallEnds } from './joins.ts';
import { chaveDoPar } from './wallTiltCruzamento.ts';
import { endPoint, layerQuad, sideAt } from './layerGeom.ts';
import { flatEnd } from './joinSides.ts';
import { layerCoreFlags } from './junctionPlanar.ts';
import { endReturns } from './wrap.ts';

const MIN_AREA = 1e-9;
export const EPS_Z = 1e-6;
const CLUSTER_PAD = 0.02;

/** Item por camada (e faixa vertical) de uma parede; exportado para a referência da sub-etapa A2 do kernel Rust (decisão 0047). */
export interface Item {
  wallId: Id;
  layerIndex: number;
  materialId: Id;
  priority: number;
  /** Camada dentro do núcleo da parede (0023 §1.2). */
  core: boolean;
  order: number;
  /** Espessura do núcleo da parede: desempata camadas de mesma prioridade entre paredes sem junção (a mais robusta domina). */
  coreT: number;
  /** A parede atravessa um T (outra parede termina nela): em prioridade igual ela continua e a que chega para na face. */
  through: boolean;
  /** Identificador estável dentro do cluster (chave de cache do pintor). */
  uid: number;
  /** Altura absoluta em que o item existe (camadas: a parede inteira; faixas: o intervalo da faixa). */
  z0: number;
  z1: number;
  /** Aparece na planta (a faixa só aparece se atravessar o plano de corte). */
  inPlan: boolean;
  /** Parede fora do corte que a planta quer só como contorno (`PlanResolveOptions.outlineWalls`). */
  outline: boolean;
  thickness: number;
  shape: MultiPolygon;
  box: Box;
}

function flatT(f: WallFrame, which: 'a' | 'b', spec: EndSpec, sFace: number): number {
  const side = sideAt(f, spec, sFace);
  if (side.kind === 'flat') return side.t;
  return toLocal(f, endPoint(f, which, spec, sFace)).t;
}

export function buildItems(
  f: WallFrame,
  ends: WallEnds,
  freeEnds: Array<'a' | 'b'>,
  z: { z0: number; z1: number },
  through: boolean,
  planCut: number,
  outlineWall: boolean,
): Item[] {
  const items: Item[] = [];
  const coreT = Math.round((coreSpan(f.type).to - coreSpan(f.type).from) * 1e6) / 1e6;
  const coreFlags = layerCoreFlags(f.type.layers);
  const endWraps = new Map<number, MultiPolygon>();
  if (f.type.wrapEnds !== 'none') {
    for (const which of freeEnds) {
      for (const r of endReturns(f, which, f.type.wrapEnds)) endWraps.set(r.layerIndex, [...(endWraps.get(r.layerIndex) ?? []), ...r.poly]);
    }
  }
  const mk = (layerIndex: number, materialId: Id, priority: number, thickness: number, shape: MultiPolygon, z0: number, z1: number): void => {
    items.push({
      wallId: f.wall.id,
      layerIndex,
      materialId,
      priority,
      core: layerIndex >= 0 && (coreFlags[layerIndex] ?? false),
      order: f.wall.order,
      coreT,
      through,
      uid: 0,
      z0,
      z1,
      inPlan: z0 <= planCut + EPS_Z && z1 >= planCut - EPS_Z,
      outline: outlineWall && !(z0 <= planCut + EPS_Z && z1 >= planCut - EPS_Z),
      thickness,
      shape,
      box: boxOf(shape.flatMap((p) => p[0] ?? [])),
    });
  };
  for (const sp of layerSpans(f.type)) {
    if (sp.layer.thickness < 1e-6) continue;
    const ring = layerQuad(f, ends, sAtDepth(f, sp.from), sAtDepth(f, sp.to));
    let shape: MultiPolygon = [[ring]];
    const wrap = endWraps.get(sp.index);
    if (wrap) shape = [...shape, ...wrap];
    mk(sp.index, sp.layer.materialId, layerPriority(sp.layer), sp.layer.thickness, shape, z.z0, z.z1);
  }
  // Faixas verticais (rodapé, barra de azulejo): fora da espessura da parede, com prioridade de acabamento.
  (f.type.strips ?? []).forEach((st, k) => {
    const z0 = z.z0 + Math.max(0, st.z0);
    const z1 = Math.min(z.z1, z.z0 + st.z1);
    if (z1 - z0 < EPS_Z || st.thickness < 1e-6) return;
    const sFace = st.side === 'exterior' ? f.sExt : f.sInt;
    const outward = st.side === 'exterior' ? f.sign : -f.sign;
    const ta = flatT(f, 'a', ends.a, sFace);
    const tb = flatT(f, 'b', ends.b, sFace);
    const ring = layerQuad(f, { a: flatEnd(ta), b: flatEnd(tb) }, sFace, sFace + outward * st.thickness);
    mk(-(k + 1), st.materialId, FUNCTION_PRIORITY.finish2, st.thickness, [[ring]], z0, z1);
  });
  return items;
}

/**
 * Os dois itens existem em alguma altura comum. Um grupo pode reunir paredes de andares diferentes (uma parede de pé-direito duplo liga os dois):
 * a parede de cima não corta a de baixo. Itens só de contorno são projeção em planta e seguem cortando entre si em qualquer altura.
 */
const alturasSeCruzam = (a: Item, b: Item): boolean => a.outline || b.outline || (a.z0 < b.z1 - EPS_Z && b.z0 < a.z1 - EPS_Z);

/** Algoritmo do pintor por prioridade (docs/05 §1): o menor número de prioridade é aceito primeiro e corta os demais. */
export function paint(items: Item[], isentos?: ReadonlySet<string>): Map<Item, MultiPolygon> {
  // Prioridade igual: a parede que atravessa um T vem primeiro (a que chega para na face dela, como no Revit);
  // só depois valem o núcleo mais robusto e a ordem de criação (paredes sobrepostas sem junção).
  const sorted = [...items].sort((x, y) => x.priority - y.priority || Number(y.through) - Number(x.through) || y.coreT - x.coreT || x.order - y.order || x.layerIndex - y.layerIndex);
  const result = new Map<Item, MultiPolygon>();
  // Quem pode cortar `it` está antes dele na ordem (prioridade menor, ou igual e mais antigo): a grade acha só os vizinhos por caixa.
  const vizinhos = new GradeDeCaixas(sorted.map((x) => x.box));
  const pos = new Map<Item, number>(sorted.map((x, k) => [x, k]));
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j < sorted.length && sorted[j]!.priority === sorted[i]!.priority) j++;
    const group = sorted.slice(i, j);
    for (const it of group) {
      const subs: MultiPolygon[] = [];
      const k = pos.get(it)!;
      for (const m of vizinhos.consulta(it.box)) {
        if (m >= k) break;
        const h = sorted[m]!;
        // Prioridade menor corta sempre; de mesma prioridade, o mais antigo vence, então a camada nova não duplica a área do canto.
        if (h.priority === it.priority && h.wallId === it.wallId) continue;
        if (alturasSeCruzam(h, it) && !isentos?.has(chaveDoPar(h.wallId, it.wallId))) subs.push(h.shape);
      }
      const vis = subs.length ? difference(it.shape, ...subs) : it.shape;
      result.set(it, vis.filter((p) => multiArea([p]) > MIN_AREA));
    }
    i = j;
  }
  return result;
}

/** Grupos de paredes por caixas sobrepostas (exportada para a referência da sub-etapa A1 do kernel Rust, decisão 0047). */
export function clusterWalls(frames: WallFrame[], ends: Map<string, WallEnds>): WallFrame[][] {
  const boxes = frames.map((f) => {
    const e = ends.get(f.wall.id)!;
    const pts = [f.sHi, f.sLo].flatMap((s) => [
      endPoint(f, 'a', e.a, s),
      endPoint(f, 'b', e.b, s),
      ...(f.arc ? arcSample(f.arc, 0, f.length, s, 0.05) : []),
    ]);
    return expandBox(boxOf(pts), CLUSTER_PAD);
  });
  const parent = frames.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r]!;
    return r;
  };
  // Vizinhança por grade (mesma ordem de visita do laço de todos contra todos).
  const grade = new GradeDeCaixas(boxes);
  for (let i = 0; i < frames.length; i++) {
    for (const j of grade.consulta(boxes[i]!)) {
      if (j > i) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, WallFrame[]>();
  frames.forEach((f, i) => {
    const k = find(i);
    const g = groups.get(k);
    if (g) g.push(f);
    else groups.set(k, [f]);
  });
  return [...groups.values()];
}
