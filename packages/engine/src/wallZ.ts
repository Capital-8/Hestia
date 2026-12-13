import { arcPointAt, dist } from '@hestia/geom';
import { profileMax, wallArc, wallBaseElevation, wallMaxHeight, wallThicknessOf, type Project, type ProfilePoint, type Wall } from '@hestia/model';
import { attachSpans, axisMid, axisTrechos, covered, facesAt, MIN_HEIGHT, polygonsOfLevel, type AttachSpan } from './wallAttach.ts';
import { resolveAllCeilings, type ResolvedCeiling } from './ceilings.ts';
import { resolveAllFloors, type ResolvedFloor } from './floors.ts';
import { resolveAllRoofs, type ResolvedRoof } from './roofs.ts';
import { roofWallProfile, roofWallSealProfile } from './roofWall.ts';
import { resolveAllSlabs, type ResolvedSlab } from './slabs.ts';

/** Cota absoluta da base e altura máxima de uma parede, já com os anexos a piso. */
export interface WallZ {
  /** Cota absoluta da base (a menor base ao longo do eixo; é a referência dos perfis). */
  z0: number;
  /** Altura máxima (o perfil superior, quando há, define a maior altura). */
  height: number;
  /** Perfil superior (relativo a z0): do telhado (attachTopToRoof) ou do piso/laje do nível de topo. Ausente se reto. */
  profile?: ProfilePoint[];
  /**
   * Perfil superior de **selo** do 3D (ficha W73), só para parede anexada ao telhado: a face inferior mais alta
   * entre o eixo e as duas faces da espessura. O `profile` continua sendo o corte (face mais baixa).
   */
  profileSeal?: ProfilePoint[];
  /** Perfil da base (relativo a z0), só quando a base não é uniforme: degraus onde o piso ou laje cobre só parte do eixo. */
  bottomProfile?: ProfilePoint[];
}

/** Metade da espessura real (m) do tipo da parede; 0 sem tipo. */
function trueHalfThickness(p: Project, w: Wall): number {
  const t = p.wallTypes[w.typeId];
  return t ? wallThicknessOf(t) / 2 : 0;
}

/** Metade da espessura (m) usada no corte do topo pelo telhado; 0 sem `attachTopRoofFull` ou sem tipo de parede. */
function halfThickness(p: Project, w: Wall): number {
  return w.attachTopRoofFull === true ? trueHalfThickness(p, w) : 0;
}

/**
 * Perfil em degraus de uma grandeza por trecho (base ou topo), relativo a `ref`. Trechos vizinhos de mesma cota fundem;
 * sem variação (cota única) não há perfil (null). Cada mudança de cota é um degrau: dois pontos com o mesmo `t`.
 * `minH` é a altura mínima do ponto (topo: 1 cm; base: 0).
 */
function stepProfile(spans: AttachSpan[], pick: (s: AttachSpan) => number, ref: number, minH: number): ProfilePoint[] | null {
  const steps: Array<{ t0: number; t1: number; z: number }> = [];
  for (const s of spans) {
    const z = pick(s);
    const last = steps[steps.length - 1];
    if (last && Math.abs(last.z - z) < 1e-9) last.t1 = s.t1;
    else steps.push({ t0: s.t0, t1: s.t1, z });
  }
  if (steps.length < 2) return null;
  const pt = (t: number, z: number): ProfilePoint => ({ t, h: Math.max(minH, z - ref) });
  const out = [pt(steps[0]!.t0, steps[0]!.z)];
  for (let i = 1; i < steps.length; i++) {
    const prev = steps[i - 1]!;
    const cur = steps[i]!;
    out.push(pt(cur.t0, prev.z), pt(cur.t0, cur.z));
  }
  const last = steps[steps.length - 1]!;
  out.push(pt(last.t1, last.z));
  return out;
}

/** Lajes com inclinação que cobrem o nível: a base ou o topo anexado precisa acompanhar a rampa, não só o ponto médio. */
function hasSlopedSlab(levelId: string, slabs: ResolvedSlab[]): boolean {
  return slabs.some((s) => s.levelId === levelId && s.slope !== null && s.layers.some((l) => l.z1 > l.z0 + 1e-9));
}

/** Face inferior do forro escolhido (a mais baixa das camadas), ou null se o forro não existe ou não cobre o eixo. */
function ceilingBottom(p: Project, w: Wall, id: string, ceilings?: ResolvedCeiling[]): number | null {
  const list = ceilings ?? resolveAllCeilings(p);
  const c = list.find((x) => x.ceilingId === id);
  if (!c) return null;
  if (!covered(axisMid(w), c.polygon)) return null;
  return Math.min(...c.layers.map((l) => l.z0));
}

/** Ponto do eixo a distância de arco `t` da origem. */
function pointOnAxis(w: Wall, t: number) {
  const arc = wallArc(w);
  if (arc) return arcPointAt(arc, t);
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
  return { x: w.a.x + ((w.b.x - w.a.x) / L) * t, y: w.a.y + ((w.b.y - w.a.y) / L) * t };
}

/**
 * Perfil amostrado da face de piso/laje (base ou topo) quando há laje inclinada: em vez de uma cota só no ponto médio,
 * a cota é medida ao longo do eixo. Pisos e lajes planos dão reta; a rampa dá a inclinação real; a borda de cobertura dá
 * degrau. Remove os pontos intermediários colineares para o perfil ficar curto. Null quando a cota é única.
 */
function sampledFloorProfile(
  w: Wall,
  levelId: string,
  floors: ResolvedFloor[],
  slabs: ResolvedSlab[],
  base: number,
  top0: number,
  mode: 'bottom' | 'top',
): { z0: number; profile?: ProfilePoint[]; z: number } {
  const arc = wallArc(w);
  const L = arc ? arc.length : dist(w.a, w.b);
  if (L < 1e-9) return { z0: base, z: base };
  const ts = new Set<number>([0, L]);
  // Quebras de cobertura (contornos e degraus) entram exatas, como em `axisTrechos`.
  for (const tr of axisTrechos(w, polygonsOfLevel(levelId, floors, slabs))) {
    ts.add(Math.max(0, Math.min(L, tr.t0)));
    ts.add(Math.max(0, Math.min(L, tr.t1)));
  }
  // Vértices dos contornos: nas retas, a projeção no eixo; nos arcos, amostras finas do comprimento.
  if (arc) {
    const n = Math.max(8, Math.ceil(L / 0.1));
    for (let i = 1; i < n; i++) ts.add((L * i) / n);
  } else {
    const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    for (const m of polygonsOfLevel(levelId, floors, slabs)) {
      for (const poly of m) {
        for (const ring of poly) {
          for (const q of ring) {
            const t = (q.x - w.a.x) * u.x + (q.y - w.a.y) * u.y;
            if (t >= 0 && t <= L) ts.add(t);
          }
        }
      }
    }
  }
  const sorted = [...ts].sort((a, b) => a - b);
  const values = sorted.map((t) => {
    const f = facesAt(levelId, pointOnAxis(w, t), floors, slabs);
    if (mode === 'bottom') {
      const z = f.tops.length ? Math.max(...f.tops) : base;
      return z < top0 - MIN_HEIGHT ? z : base;
    }
    const z = f.bottoms.length ? Math.min(...f.bottoms) : top0;
    return z > base + MIN_HEIGHT ? z : top0;
  });
  const z0 = mode === 'bottom' ? Math.min(...values) : base;
  // Degraus de cobertura: dois pontos no mesmo t (valor de cada lado).
  const pts: ProfilePoint[] = [];
  const push = (t: number, z: number): void => {
    const h = Math.max(mode === 'bottom' ? 0 : MIN_HEIGHT, z - z0);
    const last = pts[pts.length - 1];
    if (last && Math.abs(last.t - t) < 1e-9 && Math.abs(last.h - h) < 1e-9) return;
    pts.push({ t, h });
  };
  for (let i = 0; i < sorted.length; i++) push(sorted[i]!, values[i]!);
  // Colineares saem (mantém as quebras e os degraus).
  const simp: ProfilePoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    const q = pts[i]!;
    const prev = simp[simp.length - 1];
    const next = pts[i + 1];
    if (prev && next && Math.abs(q.t - prev.t) > 1e-9 && Math.abs(next.t - q.t) > 1e-9) {
      const k = (q.t - prev.t) / (next.t - prev.t);
      if (Math.abs(prev.h + (next.h - prev.h) * k - q.h) < 1e-6) continue;
    }
    simp.push(q);
  }
  const z = mode === 'bottom' ? Math.min(...values) : Math.max(...values);
  if (simp.length < 2 || simp.every((q) => Math.abs(q.h - simp[0]!.h) < 1e-9)) {
    return { z0, z };
  }
  return { z0, profile: simp, z };
}

/**
 * Base e altura da parede (Revit: base e topo anexados ao piso ou à laje, docs/paridade/pisos C1 e lajes C1, decisão 0006
 * item 6 e decisão 0007). Decisão 0023 §6 (P9): a cota vale POR TRECHO do eixo, não só no ponto médio. Com
 * `attachBottomToFloor`, cada trecho coberto por piso ou laje do mesmo nível vai para a face superior dele (a mais alta
 * entre os que cobrem); o trecho descoberto fica na cota do modelo. Com `attachTopToFloor`, cada trecho coberto vai para
 * a face inferior do elemento do nível `topLevelId` (a mais baixa). Laje inclinada usa a cota da face no ponto médio do
 * trecho. A parede continua uma só: o resultado é um perfil derivado (`bottomProfile`, `profile`), não guardado.
 * Uma base uniforme (parede toda coberta por uma cota, ou sem cobertura) sai como antes: `z0` e `height`, sem perfil.
 * Sem piso, ou se o ajuste deixasse a parede sem altura, o ajuste é ignorado. Parede com perfil superior não recebe o topo
 * anexado (o perfil já define o topo). Sem os flags, devolve exatamente a base e a altura do modelo.
 * Com `attachTopToRoof` (decisão 0008, item 6), o topo vai para a face inferior do telhado ao longo do eixo (`roofWallProfile`);
 * só o trecho coberto pelo telhado segue a face inferior; o trecho sem telhado fica na altura normal (`roofWallProfile`).
 * `roofs` vem do engine (resolveAllRoofs); sem ele, é resolvido aqui.
 */
export function wallZRange(
  p: Project,
  w: Wall,
  floors: ResolvedFloor[] = resolveAllFloors(p),
  slabs: ResolvedSlab[] = resolveAllSlabs(p),
  roofs?: ResolvedRoof[],
): WallZ {
  const base = wallBaseElevation(p, w);
  const height = wallMaxHeight(p, w);
  const profiled = Boolean(w.topProfile && w.sag === 0);
  const wantsBottom = w.attachBottomToFloor === true;
  const wantsRoof = w.attachTopToRoof === true;
  const wantsTop = w.attachTopToFloor === true && w.topLevelId !== null && !profiled;
  const ceilingId = !wantsRoof && !wantsTop && !profiled ? w.attachTopToCeilingId : undefined;
  const wantsCeiling = ceilingId !== undefined;
  if (!wantsBottom && !wantsTop && !wantsRoof && !wantsCeiling) return { z0: base, height };
  const top0 = base + height;
  const spans = attachSpans(w, base, top0, wantsBottom ? w.levelId : null, wantsTop ? w.topLevelId : null, floors, slabs);
  let z0 = Math.min(...spans.map((s) => s.bottom));
  let bottomProfile = stepProfile(spans, (s) => s.bottom, z0, 0);
  // Laje inclinada: a base acompanha a rampa ao longo do eixo, não a cota do ponto médio.
  if (wantsBottom && hasSlopedSlab(w.levelId, slabs)) {
    const amostrado = sampledFloorProfile(w, w.levelId, floors, slabs, base, top0, 'bottom');
    z0 = amostrado.z0;
    bottomProfile = amostrado.profile ?? null;
  }
  const extra = bottomProfile ? { bottomProfile } : {};
  if (wantsCeiling) {
    const bottom = ceilingBottom(p, w, ceilingId!);
    const L = wallArc(w)?.length ?? dist(w.a, w.b);
    if (bottom !== null && bottom > z0 + MIN_HEIGHT) {
      const h = bottom - z0;
      const profile: ProfilePoint[] = [{ t: 0, h }, { t: L, h }];
      return { z0, height: h, profile, ...extra };
    }
  }
  if (wantsRoof) {
    const roofList = roofs ?? resolveAllRoofs(p);
    const cutHalf = halfThickness(p, w);
    const profile = roofWallProfile(w, roofList, z0, top0, cutHalf);
    if (profile) {
      // W73: o 3D usa o perfil de selo (face mais alta da espessura) para não deixar a cunha aberta na
      // junção parede/telhado; planta e quantitativos continuam com o corte. Perfil igual ao corte (parede
      // perpendicular à inclinação) não vira selo: evita copiar as camadas sem necessidade.
      const seal = roofWallSealProfile(w, roofList, z0, top0, trueHalfThickness(p, w));
      const muda = seal !== null && (seal.length !== profile.length || seal.some((q, i) => Math.abs(q.t - profile[i]!.t) > 1e-9 || Math.abs(q.h - profile[i]!.h) > 1e-9));
      return { z0, height: profileMax(profile), profile, ...(muda ? { profileSeal: seal } : {}), ...extra };
    }
  }
  let topProfile: ProfilePoint[] | null = null;
  let topSampled: number | null = null;
  if (wantsTop) {
    if (hasSlopedSlab(w.topLevelId!, slabs)) {
      const amostrado = sampledFloorProfile(w, w.topLevelId!, floors, slabs, base, top0, 'top');
      topProfile = amostrado.profile ?? null;
      topSampled = amostrado.z;
    } else {
      topProfile = stepProfile(spans, (s) => s.top, z0, MIN_HEIGHT);
    }
  }
  if (topProfile) return { z0, height: profileMax(topProfile), profile: topProfile, ...extra };
  const top = topSampled ?? Math.max(...spans.map((s) => s.top));
  if (z0 === base && top === top0 && !bottomProfile) return { z0: base, height };
  return { z0, height: top - z0, ...extra };
}
