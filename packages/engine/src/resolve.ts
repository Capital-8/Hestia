import {
  difference,
  closeGapsSafe,
  unionClipper,
  type MultiPolygon,
} from '@hestia/geom';
import {
  openingHeight,
  openingRough,
  openingSill,
  openingType,
  openingsOfWall,
  wallBaseElevation,
  wallMaxHeight,
  wallsOnLevel,
  wallType,
  type Id,
  type Opening,
  type Project,
} from '@hestia/model';
import { buildFrame, normalAt, pointAt, tangentAt, type WallFrame } from './frame.ts';
import { paresQueSeCruzam } from './wallTiltCruzamento.ts';
import { projetoBase } from './projetoBase.ts';
import { estruturaDasJuncoes, furosDe, pinturasDoCluster, pintarCompartilhado } from './resolveMemo.ts';
import { membranesOf, withBottomProfile, withProfile } from './layerGeom.ts';
import { makeReturnClipper } from './clipReturn.ts';
import { insertMode, insertReturns } from './wrap.ts';
import { cutHalfOf, formaDoVao, formaRetangularNoArcoInclinado, openingHole, openingTiltCuts, openingTiltPlane } from './openingCut.ts';
import { breakpoints, type ZRange } from './resolveQuebras.ts';
import { acumularRecortes, contornoDoGrupo, furoDePlanta, furosComRecorte, type ContornoDoCluster } from './resolveContorno.ts';
import { attachTargets } from './attachTargets.ts';
import { resolveAllRoofs } from './roofs.ts';
import { wallZRange, type WallZ } from './wallZ.ts';
import { withWallZ } from './wallFrameZ.ts';
import { semCortina } from './cortinaProjeto.ts';
import { round, ringsOfShape, sigCanonica } from './geomSig.ts';
import { applyTiltToLevelPlan } from './wallTiltPlan.ts';
import { buildItems, clusterWalls, EPS_Z, paint, type Item } from './resolveItens.ts';
import { pegadaDoVaoNoCorte, recortarPorVaos, vaosHospedeirosDaParede } from './vaosComponenteParede.ts';
import type { LayerBand, OpeningGeometry, Region, ResolvedCluster, ResolvedLayer, ResolvedLevel, ResolvedWall, VaoHospedeiroParede } from './types.ts';

export { buildItems, clusterWalls, paint };
export type { Item };

/** Altura (relativa à base) do plano de corte da planta: faixas que não o atravessam não aparecem em planta. */
const PLAN_CUT = 1.2;

/**
 * Opções de planta do nível (decisão 0013 §4). Omitidas, valem as regras de sempre: o corte fica 1,20 m acima da base de
 * cada parede e todas as aberturas furam a parede. A planta da vista passa as três. Só mudam a geometria de planta
 * (`fragment`, `cut`, regiões e silhueta); 3D, quantitativos e cortes seguem a resolução padrão, em cache à parte.
 */
export interface PlanResolveOptions {
  /** Cota absoluta do plano de corte (m). Parede ou faixa que o atravessa entra na planta cortada. */
  cutZ?: number;
  /** Aberturas que furam a parede na planta; as demais deixam a parede inteira. Omitido: todas. */
  planOpenings?: ReadonlySet<Id>;
  /**
   * Paredes que não atravessam o corte e aparecem só como contorno (projeção ou "além"). A geometria delas fica em
   * `fragment`, pintada só entre si, com `cut` vazio: não entram em regiões nem na silhueta.
   */
  outlineWalls?: ReadonlySet<Id>;
  /** Interno: anexa as paredes ao contorno de piso e laje, sem as camadas com término (usado pelo próprio término). */
  flatAttach?: boolean;
}

export function openingGeometry(p: Project, o: Opening, f: WallFrame): OpeningGeometry {
  const t = openingType(p, o);
  // Altura efetiva da instância também define o vão bruto: a folga do tipo cresce o furo, não a esquadria.
  const height = openingHeight(t, o);
  const rough = openingRough({ ...t, height });
  const formaReal = formaDoVao(t, height);
  const forma = formaReal.forma ? formaReal : formaRetangularNoArcoInclinado(o, f, rough);
  return {
    openingId: o.id,
    hostId: o.hostId,
    kind: o.kind,
    center: pointAt(f, o.offset, f.sMid),
    u: tangentAt(f, o.offset),
    n: normalAt(f, o.offset),
    width: t.width,
    height,
    roughWidth: rough.width,
    roughHeight: rough.height,
    sill: openingSill(t, o),
    thickness: f.thickness,
    sHi: f.sHi,
    sLo: f.sLo,
    leaves: t.leaves,
    plan: t.plan,
    flipHand: o.flipHand,
    flipFacing: o.flipFacing,
    offset: o.offset,
    ...(f.arc ? { cutHalf: cutHalfOf(f, rough.width / 2), curve: { arc: f.arc, sMid: f.sMid } } : {}), ...openingTiltPlane(o, f, rough.width, !!formaReal.forma), ...forma,
  };
}

function clusterKey(items: Item[], opens: OpeningGeometry[]): string {
  const it = items.map((i) => `${i.wallId}|${i.layerIndex}|${i.materialId}|${i.priority}|${i.order}|${i.through ? 1 : 0}|${round(i.z0)}:${round(i.z1)}:${i.inPlan ? 1 : 0}:${i.outline ? 1 : 0}|${ringsOfShape(i.shape)}`);
  const op = opens.map((g) => `${g.openingId}|${g.hostId}|${round(g.center.x)},${round(g.center.y)}|${round(g.width)}|${round(g.height)}|${round(g.roughWidth)}|${round(g.roughHeight)}|${round(g.sill)}|${round(g.u.x)},${round(g.u.y)}|${round(g.thickness)}|${round(g.cutHalf ?? 0)}${g.forma ? `|f:${JSON.stringify(g.forma)}` : ''}`);
  return `${it.join('\n')}\n--\n${op.join('\n')}`;
}

interface ClusterCore {
  layers: Map<Id, ResolvedLayer[]>;
  regions: Region[];
  silhouette: MultiPolygon;
  /** Retorno em canto: região onde cada retorno de contorno pode existir (ver `acumularRecortes`). Vazio sem vão por contorno. */
  recortes: Map<string, MultiPolygon>;
}

/** Perfis derivados da parede (topo e base por trecho), relativos à base, só quando existem (decisão 0023 §6, P9). */
const perfisDoResolvido = (z: WallZ): Pick<ResolvedWall, 'profileTop' | 'profileBottom' | 'profileTopSeal'> => ({
  ...(z.profile ? { profileTop: z.profile } : {}),
  ...(z.bottomProfile ? { profileBottom: z.bottomProfile } : {}),
  ...(z.profileSeal ? { profileTopSeal: z.profileSeal } : {}),
});

type Returns = Map<string, Array<{ openingId: Id; poly: MultiPolygon }>>;

function solveCluster(items: Item[], todos: OpeningGeometry[], zr: Map<Id, ZRange>, returns: Returns, planOpen: (id: Id) => boolean, semRegioes = false, isentos?: ReadonlySet<string>, contorno?: ContornoDoCluster, vaosPlano?: ReadonlyMap<Id, MultiPolygon[]>): ClusterCore {
  // Vão por contorno não corta as faixas (a camada fica inteira; o 3D fura por booleana): só a planta o abre, na cota do corte.
  const opens = contorno ? todos.filter((g) => !contorno.ids.has(g.openingId)) : todos;
  const compartilhadas = pinturasDoCluster(items, isentos?.size ? [...isentos].sort().join(',') : ''), pintar = (its: Item[]): Map<Item, MultiPolygon> => paint(its, isentos);
  const paintCache = new Map<string, Map<Item, MultiPolygon>>();
  const paintFor = (active: Item[]): Map<Item, MultiPolygon> => {
    const key = active.map((i) => i.uid).sort((x, y) => x - y).join(',');
    let m = paintCache.get(key);
    if (!m) {
      m = pintarCompartilhado(compartilhadas, key, active, pintar);
      paintCache.set(key, m);
    }
    return m;
  };
  const plan = paintFor(items.filter((i) => i.inPlan));
  // Paredes só de contorno (fora do corte) pintam só entre si: não cortam as paredes que o corte atravessa.
  const outlinePaint = pintar(items.filter((i) => i.outline));
  // Retornos de acabamento não invadem paredes vizinhas (ver clipReturn.ts).
  const clipReturn = makeReturnClipper(items);
  const layers = new Map<Id, ResolvedLayer[]>();
  const byMaterial = new Map<Id, MultiPolygon[]>();
  const bandsOf = new Map<Item, LayerBand[]>();
  const recortes = new Map<string, MultiPolygon>();

  // Faixas verticais: cada uma resolve a prioridade só entre os itens que existem naquela altura.
  const zs = breakpoints(items, zr, opens);
  for (let k = 0; k + 1 < zs.length; k++) {
    const za = zs[k]!;
    const zb = zs[k + 1]!;
    if (zb - za < EPS_Z) continue;
    const mid = (za + zb) / 2;
    const active = items.filter((i) => i.z0 <= za + EPS_Z && i.z1 >= zb - EPS_Z);
    if (active.length === 0) continue;
    const painted = paintFor(active);
    if (contorno) acumularRecortes(contorno, recortes, (id) => zr.get(id)!.z0, mid, (piece, wallId) => clipReturn(piece, wallId, painted));
    for (const it of active) {
      const frag = painted.get(it);
      if (!frag || frag.length === 0) continue;
      const w = zr.get(it.wallId)!;
      const holes = opens
        .filter((g) => g.hostId === it.wallId && mid > w.z0 + g.sill && mid < w.z0 + g.sill + g.roughHeight)
        .map(openingHole);
      let poly = holes.length ? furosDe(frag, holes) : frag;
      // Retorno do acabamento no vão: só nas faixas de altura que o vão atravessa.
      for (const r of returns.get(`${it.wallId}|${it.layerIndex}`) ?? []) {
        const g = opens.find((x) => x.openingId === r.openingId);
        if (g && mid > w.z0 + g.sill && mid < w.z0 + g.sill + g.roughHeight) poly = [...poly, ...clipReturn(r, it.wallId, painted)];
      }
      if (poly.length === 0) continue;
      const list = bandsOf.get(it) ?? [];
      const prev = list[list.length - 1];
      const rel0 = za - w.z0;
      const rel1 = zb - w.z0;
      if (prev && Math.abs(prev.z1 - rel0) < EPS_Z && (prev.poly === poly || sigCanonica(prev.poly) === sigCanonica(poly))) prev.z1 = rel1;
      else list.push({ z0: rel0, z1: rel1, poly });
      bandsOf.set(it, list);
    }
  }

  for (const it of items) {
    const fragment = it.inPlan ? (plan.get(it) ?? []) : it.outline ? (outlinePaint.get(it) ?? []) : [];
    if (it.inPlan && fragment.length === 0) continue;
    let cut = fragment;
    if (it.inPlan && fragment.length) {
      // Só as aberturas que furam a parede na planta; o retorno do vão sai junto com o seu vão.
      const rects = todos.filter((g) => g.hostId === it.wallId && planOpen(g.openingId)).map((g) => furoDePlanta(g, contorno, zr.get(it.wallId)!.z0)).filter((m) => m.length > 0);
      cut = rects.length ? difference(fragment, ...rects) : fragment;
      for (const r of returns.get(`${it.wallId}|${it.layerIndex}`) ?? []) if (planOpen(r.openingId)) cut = [...cut, ...clipReturn(r, it.wallId, plan)];
      const vp = vaosPlano?.get(it.wallId);
      if (vp && vp.length > 0) cut = recortarPorVaos(cut, vp);
    }
    if (it.outline) cut = [];
    const bands = bandsOf.get(it) ?? [];
    if (!fragment.length && bands.length === 0) continue;
    const arr = layers.get(it.wallId) ?? [];
    arr.push({ layerIndex: it.layerIndex, materialId: it.materialId, priority: it.priority, core: it.core, fragment, cut, bands, raw: it.shape });
    layers.set(it.wallId, arr);
    if (cut.length) byMaterial.set(it.materialId, [...(byMaterial.get(it.materialId) ?? []), cut]);
  }
  // D4: cluster inclinado: `applyTiltToPlan` refaz regiões e silhueta (cortes deslocados); as verticais (~250 ms) seriam descartadas.
  if (semRegioes) { for (const arr of layers.values()) arr.sort((a, b) => a.layerIndex - b.layerIndex); return { layers, regions: [], silhouette: [], recortes }; }
  const regions: Region[] = [...byMaterial.entries()].map(([materialId, parts]) => ({ materialId, polygons: parts.length === 1 && parts[0]!.length <= 1 ? parts[0]! : closeGapsSafe(unionClipper(...parts)) }));
  // Silhueta pela união das regiões por material. Unir todos os cortes numa só operação do Clipper foi tentado (semente 18
  // dos testes de propriedade: um bolsão fechado de 0,029 metros quadrados entre três paredes que se cruzam fica preenchido nesta união),
  // mas em outras sementes essa união única preencheu ambientes inteiros (até 8,9 metros quadrados a mais): o erro de 0,1% é o menor.
  const silhouette = regions.length <= 1 ? (regions[0]?.polygons ?? []) : closeGapsSafe(unionClipper(...regions.map((r) => r.polygons)));
  for (const arr of layers.values()) arr.sort((a, b) => a.layerIndex - b.layerIndex);
  return { layers, regions, silhouette, recortes };
}

export type ResolveCache = Map<string, ClusterCore>;
export const sharedCache: ResolveCache = new Map();
const CACHE_LIMIT = 400;

/** Esvazia o cache compartilhado dos clusters (padrão de `resolveLevel`); ver `cachesDeConteudo.ts`. */
export function esvaziarCacheDeClusters(): void {
  sharedCache.clear();
}

// `frameOfWall` e `levelFrames` moraram aqui; foram para `resolveFrames.ts` (limite de linhas) e seguem exportados por este módulo.
export { frameOfWall, levelFrames } from './resolveFrames.ts';

// `resolveLevel` e `resolveLevelSemParceiras` moraram aqui; foram para `resolveNivel.ts` (limite de linhas) e seguem exportados por este módulo.
export { resolveLevel, resolveLevelSemParceiras } from './resolveNivel.ts';

/** O motor TypeScript, sem despacho (a referência do Rust e o retorno de qualquer falha do kernel). */
export function resolveLevelTs(p: Project, levelId: Id, cache: ResolveCache = sharedCache, opts: PlanResolveOptions = {}): ResolvedLevel {
  // A parede cortina não tem camadas: o Rust a resolve à parte (kernelCortina.ts, ADR 0056) e o 3D e a planta a desenham dali.
  const walls = semCortina(p, wallsOnLevel(p, levelId));
  const planOpenSet = opts.planOpenings;
  const planOpen = (id: Id): boolean => !planOpenSet || planOpenSet.has(id);
  // Chave das opções de planta: só o que muda a geometria de planta (o corte já entra pelo `inPlan` dos itens).
  const planSig = planOpenSet ? `open:${[...planOpenSet].sort().join(',')}` : 'open:*';
  const frames = withWallZ(p, walls.map((w) => buildFrame(w, wallType(p, w))).filter((f): f is WallFrame => f !== null));
  const estrutura = estruturaDasJuncoes(levelId, frames, p.settings?.joinTolerance);
  const out: ResolvedLevel = { levelId, walls: {}, clusters: [] };
  // Parede anexada enxerga o piso e a laje por camada (término esvazia o contorno); o próprio término usa o contorno
  // do elemento (`flatAttach`), porque as camadas dependem das paredes (sem ciclo, decisão 0025).
  const { floors, slabs } = attachTargets(p, walls, opts.flatAttach === true);
  // Telhados de todos os níveis só entram se alguma parede deste nível se anexa ao topo do telhado (senão não são lidos).
  const roofs = walls.some((w) => w.attachTopToRoof === true) ? resolveAllRoofs(projetoBase(p)) : [];
  for (const group of clusterWalls(frames, estrutura.ends)) {
    const freeOf = (f: WallFrame): Array<'a' | 'b'> =>
      (['a', 'b'] as const).filter((w) => {
        const k = estrutura.status(f.wall.id, w).kind;
        return k === 'free' || k === 'disallowed';
      });
    const throughIds = new Set<Id>();
    for (const f of group) {
      for (const w of ['a', 'b'] as const) {
        const st = estrutura.status(f.wall.id, w);
        if (st.kind === 'tee') throughIds.add(st.hostId);
      }
    }
    const wz = new Map(group.map((f) => [f.wall.id, wallZRange(p, f.wall, floors, slabs, roofs)] as const));
    const items = group.flatMap((f) => {
      const { z0, height } = wz.get(f.wall.id)!;
      // Sem `cutZ`, o corte fica 1,20 m acima da base desta parede (como antes).
      const planCut = opts.cutZ ?? z0 + PLAN_CUT;
      return buildItems(f, estrutura.ends.get(f.wall.id)!, freeOf(f), { z0, z1: z0 + height }, throughIds.has(f.wall.id), planCut, opts.outlineWalls?.has(f.wall.id) === true);
    });
    items.forEach((it, i) => {
      it.uid = i;
    });
    const opens = group.flatMap((f) => openingsOfWall(p, f.wall.id).map((o) => openingGeometry(p, o, f)));
    const semRegioes = group.some((f) => !!f.wall.tilt), isentos = paresQueSeCruzam(group, estrutura.status);
    // Junção inclinada DE FATO (parede inclinada ligada a outra; `tiltRelations` em wallTiltJoinLevel): só ela bloqueia o
    // contorno numa inclinada. A inclinada isolada (pontas livres) não tem junção e vai por contorno (docs/esquadrias/FURO-INCLINADO).
    const ligada = (f: WallFrame): boolean => (['a', 'b'] as const).some((w) => {
      const k = estrutura.status(f.wall.id, w).kind;
      return k === 'pair' || k === 'node' || k === 'tee';
    });
    const juncaoInclinada = group.some((f) => !!f.wall.tilt && ligada(f));
    const contorno = contornoDoGrupo(p, group, opens, wz, juncaoInclinada, (id) => opts.cutZ ?? wz.get(id)!.z0 + PLAN_CUT);
    const vaosPorParede = new Map<Id, VaoHospedeiroParede[]>();
    for (const f of group) {
      const vs = vaosHospedeirosDaParede(p, f.wall, f);
      if (vs.length > 0) vaosPorParede.set(f.wall.id, vs);
    }
    const vaosSig = [...vaosPorParede].map(([id, vs]) => `${id}@${round(opts.cutZ ?? wz.get(id)!.z0 + PLAN_CUT)}:${vs.map((v) => v.assinatura).join(',')}`).sort().join(';');
    let vaosPlano: Map<Id, MultiPolygon[]> | undefined;
    for (const [id, vs] of vaosPorParede) {
      const cutZ = opts.cutZ ?? wz.get(id)!.z0 + PLAN_CUT;
      const pegadas = vs.map((v) => pegadaDoVaoNoCorte(v, cutZ)).filter((m) => m.length > 0);
      if (pegadas.length > 0) { vaosPlano ??= new Map(); vaosPlano.set(id, pegadas); }
    }
    const returns: Returns = new Map();
    for (const f of group) {
      for (const o of openingsOfWall(p, f.wall.id)) {
        if (contorno?.ids.has(o.id)) continue; // o retorno do vão por contorno segue a forma (3D e quantitativo)
        const ot = openingType(p, o);
        const mode = insertMode(f.type, ot);
        for (const r of insertReturns(f, o.offset, ot.width, mode, { ot, side: o.flipFacing ? -1 : 1 })) {
          const key = `${f.wall.id}|${r.layerIndex}`;
          returns.set(key, [...(returns.get(key) ?? []), { openingId: o.id, poly: r.poly }]);
        }
      }
    }
    const heights = new Map(group.map((f) => [f.wall.id, wz.get(f.wall.id)!.height] as const));
    const zr = new Map(group.map((f) => { const { z0, height } = wz.get(f.wall.id)!; return [f.wall.id, { z0, z1: z0 + height }] as const; }));
    const retSig = [...returns].map(([k, v]) => `${k}=${v.map((x) => `${x.openingId}:${ringsOfShape(x.poly)}`).join('+')}`).join('\n');
    const key = `${clusterKey(items, opens)}\n--\n${[...zr].map(([k, v]) => `${k}:${round(v.z0)}:${round(v.z1)}`).join(',')}\n--\n${retSig}\n--\n${planSig}${semRegioes ? '\n--\ninclinada' : ''}${isentos.size ? `\n--\ncruza:${[...isentos].sort().join(',')}` : ''}${contorno ? `\n--\ncontorno:${[...contorno.ids].sort().join(',')}@${[...contorno.furos.keys()].sort().map((id) => round(contorno.cutZ(id))).join(',')}` : ''}${vaosSig ? `\n--\nvaos:${vaosSig}` : ''}`;
    let core = cache.get(key);
    if (!core) {
      core = solveCluster(items, opens, zr, returns, planOpen, semRegioes, isentos, contorno, vaosPlano);
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
      cache.set(key, core);
    }
    const cluster: ResolvedCluster = { wallIds: group.map((f) => f.wall.id), regions: core.regions, silhouette: core.silhouette };
    out.clusters.push(cluster);
    for (const f of group) {
      const z = wz.get(f.wall.id)!;
      const camadas = core.layers.get(f.wall.id) ?? [];
      const ends = estrutura.ends.get(f.wall.id)!;
      const layers = withProfile(withBottomProfile(camadas, f, ends, z.bottomProfile), f, ends, z.profile);
      const rw: ResolvedWall = {
        wallId: f.wall.id,
        a: f.a,
        b: f.b,
        u: f.u, n: f.n,
        length: f.length,
        sHi: f.sHi,
        sLo: f.sLo,
        baseZ: z.z0,
        height: heights.get(f.wall.id)!,
        nominalZ0: wallBaseElevation(p, f.wall),
        nominalZ1: wallBaseElevation(p, f.wall) + wallMaxHeight(p, f.wall),
        ...(f.wall.tilt ? { tilt: f.wall.tilt, sag: f.wall.sag } : {}), ...openingTiltCuts(opens, f.wall.id, f.wall.tilt),
        layers,
        membranes: membranesOf(f, estrutura.ends.get(f.wall.id)!),
        ...perfisDoResolvido(z),
        ...(contorno?.furos.has(f.wall.id) ? { furosContorno: furosComRecorte(contorno.furos.get(f.wall.id)!, contorno, core.recortes) } : {}),
        ...(vaosPorParede.get(f.wall.id)?.length ? { vaosComponente: vaosPorParede.get(f.wall.id) } : {}),
      };
      out.walls[f.wall.id] = rw;
    }
  }
  applyTiltToLevelPlan(out, frames, opts.cutZ, PLAN_CUT, p.settings?.joinTolerance); // F2.5: parede inclinada
  return out;
}
