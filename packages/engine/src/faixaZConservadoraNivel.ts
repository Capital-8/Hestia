import { isWall, levelElevation, wallMaxHeight, wallTopElevation, type Id, type Project } from '@hestia/model';

const faixaZConservadoraMemo = new WeakMap<Project, Map<Id, readonly [number, number]>>();

function espessuraTipo(layers?: readonly { thickness: number }[]): number {
  if (!layers) return 1.0;
  let s = 0;
  for (const l of layers) if (l.thickness > 0) s += l.thickness;
  return s + 0.05;
}

/**
 * Faixa de cota conservadora dos elementos de um nível (paredes, pisos e lajes) sem chamar `resolveLevel`.
 * Qualquer parede anexada/com perfil de topo ou laje inclinada devolve `[-Infinity, Infinity]` (nunca poda).
 */
export function faixaZConservadoraDoNivel(p: Project, levelId: Id): readonly [number, number] {
  let mapa = faixaZConservadoraMemo.get(p);
  if (mapa) {
    const hit = mapa.get(levelId);
    if (hit) return hit;
  } else {
    mapa = new Map();
    faixaZConservadoraMemo.set(p, mapa);
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const e of Object.values(p.elements)) {
    if (!('levelId' in e) || e.levelId !== levelId) continue;
    if (isWall(e)) {
      if (
        e.attachTopToRoof === true ||
        e.attachTopToFloor === true ||
        e.attachBottomToFloor === true ||
        (e.topProfile && e.topProfile.length > 0)
      ) {
        const res = [-Infinity, Infinity] as const;
        mapa.set(levelId, res);
        return res;
      }
      const base = levelElevation(p, e.levelId) + e.baseOffset;
      const topo = wallTopElevation(p, e);
      lo = Math.min(lo, base, topo);
      hi = Math.max(hi, base, topo, base + wallMaxHeight(p, e));
    } else if (e.kind === 'floor') {
      const z = levelElevation(p, e.levelId) + e.heightOffset;
      const esp = espessuraTipo(p.floorTypes[e.typeId]?.layers);
      lo = Math.min(lo, z - esp);
      hi = Math.max(hi, z + esp);
    } else if (e.kind === 'slab') {
      if (e.slope) {
        const res = [-Infinity, Infinity] as const;
        mapa.set(levelId, res);
        return res;
      }
      const z = levelElevation(p, e.levelId) + e.heightOffset;
      const esp = espessuraTipo(p.slabTypes[e.typeId]?.layers);
      lo = Math.min(lo, z - esp);
      hi = Math.max(hi, z + esp);
    }
  }
  const res: readonly [number, number] = lo <= hi ? [lo, hi] : [Infinity, -Infinity];
  mapa.set(levelId, res);
  return res;
}
