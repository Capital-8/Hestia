import * as THREE from 'three';
import { meshHashOf, type Project } from '@hestia/model';
import type { SceneContent, SceneEntity, SceneMaterial, SceneMesh } from '@hestia/plugin-api';
import { IDENTITY_MATRIX } from '@hestia/plugin-api';
import type { SceneTexture } from '@hestia/plugin-api';
import type { TexturasCatalogo } from '@hestia/io';
import { texturasDoMaterial } from './sceneTexturas.ts';
import { blocosDaCena, type OpcoesBlocos } from './sceneBlocos.ts';

/**
 * Malha do contrato a partir das listas extraídas: um grupo com o material principal do elemento e o
 * hash real `HSM1`/BLAKE3 (`CONTRATO-CENA §5.1`). O renderizador recusa hash fora do formato.
 */
function malhaDoContrato(pos: number[], idx: number[], materialId: string | null, grupos?: Array<{ start: number; count: number; materialId: string | null }>): SceneMesh {
  const groups = grupos && grupos.length > 0 ? grupos : [{ start: 0, count: idx.length, materialId }];
  return { vertexCount: pos.length / 3, indexCount: idx.length, positions: pos, indices: idx, groups, hash: meshHashOf({ positions: pos, indices: idx, groups }) };
}

interface Range { id: string; start: number; count: number }

/**
 * Malhas por elemento, em coordenadas de mundo, lidas da cena 3D viva (as mesmas que a GPU desenha). Cada malha do
 * modelo traz `userData.ranges` (faixas de índice por elemento); só elas entram. Malhas instanciadas, datum, chão,
 * grade e realces não têm faixas e ficam de fora. A malha de picking dos móveis (`moveisPick`: só caixas) também fica
 * de fora: a geometria real dos blocos vem do modelo (`sceneBlocos.ts`), não da cena three.
 */
export function extractElementMeshes(root: THREE.Object3D, materialIdOf: (id: string) => string | null = () => null, materialIdsValidos?: ReadonlySet<string>): Map<string, SceneMesh> {
  root.updateMatrixWorld(true);
  // `segs`: um trecho de índices por material (cada malha do lote 3D traz `userData.materialId`), na ordem em que aparecem.
  const acc = new Map<string, { pos: number[]; remap: Map<string, number>; segs: Map<string, number[]> }>();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const ranges = mesh.userData?.ranges as Range[] | undefined;
    if (!mesh.isMesh || !ranges || o.userData.ghost || o.userData.moveisPick) return;
    const pos = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index;
    if (!pos) return;
    const matDaMalha = typeof mesh.userData.materialId === 'string' ? (mesh.userData.materialId as string) : null;
    for (const r of ranges) {
      let a = acc.get(r.id);
      if (!a) { a = { pos: [], remap: new Map(), segs: new Map() }; acc.set(r.id, a); }
      const chaveMat = matDaMalha ?? '';
      let seg = a.segs.get(chaveMat);
      if (!seg) { seg = []; a.segs.set(chaveMat, seg); }
      for (let i = r.start; i < r.start + r.count; i++) {
        const vi = index ? index.getX(i) : i;
        const key = `${o.id}:${vi}`;
        let to = a.remap.get(key);
        if (to === undefined) {
          v.fromBufferAttribute(pos, vi).applyMatrix4(mesh.matrixWorld);
          to = a.pos.length / 3;
          a.pos.push(v.x, v.y, v.z);
          a.remap.set(key, to);
        }
        seg.push(to);
      }
    }
  });
  const out = new Map<string, SceneMesh>();
  for (const [id, a] of acc) {
    const idx: number[] = [];
    const grupos: Array<{ start: number; count: number; materialId: string | null }> = [];
    for (const [chave, seg] of a.segs) {
      // Id de material derivado (ex.: variante de vidro `mat#vidro`) cai no material base; desconhecido vira o principal do elemento.
      const base = chave.includes('#') ? chave.slice(0, chave.lastIndexOf('#')) : chave;
      const mat = chave === '' ? materialIdOf(id) : !materialIdsValidos || materialIdsValidos.has(chave) ? chave : materialIdsValidos.has(base) ? base : materialIdOf(id);
      grupos.push({ start: idx.length, count: seg.length, materialId: mat });
      for (const t of seg) idx.push(t);
    }
    out.set(id, malhaDoContrato(a.pos, idx, materialIdOf(id), grupos));
  }
  return out;
}

type Typed = { typeId?: string; levelId?: string; kind: string; id: string; name?: string };

/** Materiais das camadas do tipo do elemento (em ordem, sem repetir). */
function materialIdsOf(p: Project, e: Typed): string[] {
  const tipos = [p.wallTypes, p.floorTypes, p.slabTypes, p.ceilingTypes, p.roofTypes, p.stairTypes, p.rampTypes] as unknown as Array<Record<string, { layers?: Array<{ materialId: string }> } | undefined>>;
  const t = e.typeId ? tipos.map((m) => m[e.typeId!]).find(Boolean) : undefined;
  return [...new Set((t?.layers ?? []).map((l) => l.materialId))];
}

/**
 * Projeto + malhas da cena → conteúdo do contrato. Sem cena 3D montada, as entidades vão sem geometria (`mesh: null`).
 * Os blocos (móveis) vêm do modelo: uma malha por definição e uma entidade por instância (`sceneBlocos.ts`);
 * `blocos: false` não envia a textura embutida deles (consumidores que não leem o cache de texturas do app).
 */
export function buildSceneContent(
  project: Project,
  root: THREE.Object3D | null,
  texturas: { catalogo: TexturasCatalogo | null; base: string } = { catalogo: null, base: '' },
  blocos: OpcoesBlocos | false = {},
): SceneContent {
  const materialPrincipal = new Map<string, string | null>();
  for (const el of Object.values(project.elements)) {
    const e = el as unknown as Typed;
    materialPrincipal.set(e.id, materialIdsOf(project, e)[0] ?? null);
  }
  const meshes = root ? extractElementMeshes(root, (id) => materialPrincipal.get(id) ?? null, new Set(Object.keys(project.materials))) : new Map<string, SceneMesh>();
  const entities: SceneEntity[] = [];
  for (const el of Object.values(project.elements)) {
    const e = el as unknown as Typed;
    if (e.kind === 'furniture') continue; // blocos: entidades por instância, abaixo
    const mesh = meshes.get(e.id) ?? null;
    if (!mesh && e.kind === 'room') continue; // ambientes são anotação, não sólido
    const mats = materialIdsOf(project, e);
    entities.push({
      id: e.id,
      kind: e.kind,
      ...(e.name ? { name: e.name } : {}),
      ...(e.levelId ? { levelId: e.levelId } : {}),
      ...(mats.length ? { materialIds: mats } : {}),
      transform: [...IDENTITY_MATRIX],
      mesh,
      visible: true,
    });
  }
  const sceneTextures = new Map<string, SceneTexture>();
  const materiais = new Map<string, SceneMaterial>();
  for (const m of Object.values(project.materials)) {
    const base: SceneMaterial = { id: m.id, name: m.name, color: m.color, gloss: m.gloss, opacity: m.opacity };
    const tx = texturasDoMaterial(m, texturas.catalogo, texturas.base);
    if (!tx) {
      materiais.set(m.id, base);
      continue;
    }
    for (const t of tx.texturas) sceneTextures.set(t.id, t);
    materiais.set(m.id, { ...base, ...tx.campos });
  }
  const doBloco = blocosDaCena(project, materiais, blocos);
  entities.push(...doBloco.entities);
  for (const [id, m] of doBloco.materials) materiais.set(id, m);
  for (const t of doBloco.textures) sceneTextures.set(t.id, t);
  entities.sort((a, b) => (a.id < b.id ? -1 : 1));
  const materials = [...materiais.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const textures = [...sceneTextures.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  return { projectName: project.name, entities, materials, textures };
}
