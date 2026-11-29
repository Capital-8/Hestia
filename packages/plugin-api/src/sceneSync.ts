import type { SceneDelta, SceneEntity, SceneLight, SceneMaterial, SceneOp, SceneSnapshot, SceneTexture } from './scene.ts';

/** Conteúdo comparável da cena (sem câmera, revisão nem substituições). */
export interface SyncContent {
  entities: SceneEntity[];
  materials: SceneMaterial[];
  textures: SceneTexture[];
  lights?: SceneLight[];
}

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Entidade igual? Compara a malha pelo hash (barato) e o resto pelo valor. */
function sameEntity(a: SceneEntity, b: SceneEntity): boolean {
  if ((a.mesh?.hash ?? null) !== (b.mesh?.hash ?? null)) return false;
  return same({ ...a, mesh: null }, { ...b, mesh: null });
}

/** Operações que levam `prev` a `next`: criar, alterar e remover entidades, materiais e texturas. Vazio = nada mudou. */
export function diffScene(prev: SyncContent, next: SyncContent): SceneOp[] {
  const ops: SceneOp[] = [];
  const e0 = new Map(prev.entities.map((e) => [e.id, e]));
  const e1 = new Map(next.entities.map((e) => [e.id, e]));
  for (const [id, e] of e1) {
    const old = e0.get(id);
    if (!old) ops.push({ op: 'entity.add', entity: e });
    else if (!sameEntity(old, e)) ops.push({ op: 'entity.update', entity: e });
  }
  for (const id of e0.keys()) if (!e1.has(id)) ops.push({ op: 'entity.remove', id });
  const m0 = new Map(prev.materials.map((m) => [m.id, m]));
  const m1 = new Map(next.materials.map((m) => [m.id, m]));
  for (const [id, m] of m1) {
    const old = m0.get(id);
    if (!old) ops.push({ op: 'material.add', material: m });
    else if (!same(old, m)) ops.push({ op: 'material.update', material: m });
  }
  for (const id of m0.keys()) if (!m1.has(id)) ops.push({ op: 'material.remove', id });
  const t0 = new Map(prev.textures.map((t) => [t.id, t]));
  const t1 = new Map(next.textures.map((t) => [t.id, t]));
  for (const [id, t] of t1) if (!t0.has(id)) ops.push({ op: 'texture.add', texture: t });
  for (const id of t0.keys()) if (!t1.has(id)) ops.push({ op: 'texture.remove', id });
  return ops;
}

/**
 * Diff incremental completo (`CONTRATO-CENA §4.1/§4.4`), em ordem segura para referência cruzada:
 * 1) `texture.add|update`; 2) `material.add|update`; 3) `entity.remove`; 4) `entity.add|update`;
 * 5) `light.*`; 6) `material.remove`; 7) `texture.remove`.
 */
export function diffSceneIncremental(prev: SyncContent, next: SyncContent): SceneOp[] {
  const ops: SceneOp[] = [];
  const t0 = new Map(prev.textures.map((t) => [t.id, t]));
  const t1 = new Map(next.textures.map((t) => [t.id, t]));
  for (const [id, t] of t1) {
    const old = t0.get(id);
    if (!old) ops.push({ op: 'texture.add', texture: t });
    else if (!same(old, t)) ops.push({ op: 'texture.update', texture: t });
  }
  const m0 = new Map(prev.materials.map((m) => [m.id, m]));
  const m1 = new Map(next.materials.map((m) => [m.id, m]));
  for (const [id, m] of m1) {
    const old = m0.get(id);
    if (!old) ops.push({ op: 'material.add', material: m });
    else if (!same(old, m)) ops.push({ op: 'material.update', material: m });
  }
  const e0 = new Map(prev.entities.map((e) => [e.id, e]));
  const e1 = new Map(next.entities.map((e) => [e.id, e]));
  for (const id of e0.keys()) if (!e1.has(id)) ops.push({ op: 'entity.remove', id });
  for (const [id, e] of e1) {
    const old = e0.get(id);
    if (!old) ops.push({ op: 'entity.add', entity: e });
    else if (!sameEntity(old, e)) ops.push({ op: 'entity.update', entity: e });
  }
  const l0 = new Map((prev.lights ?? []).map((l) => [l.id, l]));
  const l1 = new Map((next.lights ?? []).map((l) => [l.id, l]));
  for (const id of l0.keys()) if (!l1.has(id)) ops.push({ op: 'light.remove', id });
  for (const [id, l] of l1) {
    const old = l0.get(id);
    if (!old) ops.push({ op: 'light.add', light: l });
    else if (!same(old, l)) ops.push({ op: 'light.update', light: l });
  }
  for (const id of m0.keys()) if (!m1.has(id)) ops.push({ op: 'material.remove', id });
  for (const id of t0.keys()) if (!t1.has(id)) ops.push({ op: 'texture.remove', id });
  return ops;
}

/**
 * Aplica um delta a um snapshot local (lado do plugin). Devolve o novo snapshot, ou `'resync'` quando o delta não parte
 * da revisão que o plugin tem (perdeu mensagem): o plugin deve pedir `scene.resync`.
 */
export function applyDelta(snap: SceneSnapshot, d: SceneDelta): SceneSnapshot | 'resync' {
  if (d.baseRevision !== snap.revision) return 'resync';
  const entities = new Map(snap.entities.map((e) => [e.id, e]));
  const materials = new Map(snap.materials.map((m) => [m.id, m]));
  const textures = new Map(snap.textures.map((t) => [t.id, t]));
  // 1.3: luzes são aceitas e guardadas no lado do plugin também (CONTRATO-CENA §4.1).
  const lights = new Map((snap.lights ?? []).map((l) => [l.id, l]));
  for (const o of d.ops) {
    switch (o.op) {
      case 'entity.add': case 'entity.update': entities.set(o.entity.id, o.entity); break;
      case 'entity.remove': entities.delete(o.id); break;
      case 'material.add': case 'material.update': materials.set(o.material.id, o.material); break;
      case 'material.remove': materials.delete(o.id); break;
      case 'texture.add': case 'texture.update': textures.set(o.texture.id, o.texture); break;
      case 'texture.remove': textures.delete(o.id); break;
      case 'light.add': case 'light.update': lights.set(o.light.id, o.light); break;
      case 'light.remove': lights.delete(o.id); break;
    }
  }
  const comLuzes = snap.lights !== undefined || lights.size > 0 ? { lights: [...lights.values()] } : {};
  return { ...snap, ...comLuzes, revision: d.revision, entities: [...entities.values()], materials: [...materials.values()], textures: [...textures.values()] };
}
