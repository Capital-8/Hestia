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

/** Acumulador de um elemento: posições do mundo (vértices deduplicados por origem) e um trecho de índices por material. */
interface Acumulado { pos: number[]; remap: Map<string, number>; segs: Map<string, number[]> }

/**
 * Malhas por elemento, em coordenadas de mundo, lidas da cena 3D viva (as mesmas que a GPU desenha). Entram:
 *  - malhas do modelo com `userData.ranges` (faixas de índice por elemento), uma por material (`userData.materialId`);
 *  - W9: malhas instanciadas das paredes cortina (`userData.donos`: cortina de cada instância; matriz = mundo × instância)
 *    e as peças avulsas delas (`userData.donoCortina`). Antes só a caixa de picking das cortinas chegava ao render.
 * Ficam de fora: datum, chão, grade, realces, a malha de picking dos móveis (`moveisPick`: só caixas; a geometria real dos
 * blocos vem do modelo, `sceneBlocos.ts`) e a caixa de picking das cortinas (`semRealce`; vale a geometria das instâncias).
 * Matriz com determinante negativo (pai espelhado) inverte o enrolamento dos triângulos: a posição já está no mundo.
 */
export function extractElementMeshes(root: THREE.Object3D, materialIdOf: (id: string) => string | null = () => null, materialIdsValidos?: ReadonlySet<string>): Map<string, SceneMesh> {
  root.updateMatrixWorld(true);
  // `segs`: um trecho de índices por material (cada malha do lote 3D traz `userData.materialId`), na ordem em que aparecem.
  const acc = new Map<string, Acumulado>();
  const v = new THREE.Vector3();
  const instancia = new THREE.Matrix4();
  const mundo = new THREE.Matrix4();

  /** Acrescenta `quantos` índices da geometria (a partir de `desde`) ao elemento `id`, no mundo por `m`. */
  const adicionar = (id: string, chaveMat: string, origem: string, mesh: THREE.Mesh, m: THREE.Matrix4, desde: number, quantos: number): void => {
    const pos = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index;
    let a = acc.get(id);
    if (!a) { a = { pos: [], remap: new Map(), segs: new Map() }; acc.set(id, a); }
    let seg = a.segs.get(chaveMat);
    if (!seg) { seg = []; a.segs.set(chaveMat, seg); }
    const inverte = m.determinant() < 0;
    const destino = (i: number): number => {
      const vi = index ? index.getX(i) : i;
      const key = `${origem}:${vi}`;
      let to = a!.remap.get(key);
      if (to === undefined) {
        v.fromBufferAttribute(pos, vi).applyMatrix4(m);
        to = a!.pos.length / 3;
        a!.pos.push(v.x, v.y, v.z);
        a!.remap.set(key, to);
      }
      return to;
    };
    const fim = desde + quantos;
    for (let i = desde; i < fim; i += 3) {
      if (i + 2 >= fim) { for (let k = i; k < fim; k++) seg.push(destino(k)); break; }
      const t0 = destino(i);
      const t1 = destino(i + 1);
      const t2 = destino(i + 2);
      if (inverte) seg.push(t0, t2, t1);
      else seg.push(t0, t1, t2);
    }
  };

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || o.userData.ghost || o.userData.moveisPick || o.userData.semRealce || !mesh.geometry.getAttribute('position')) return;
    const matDaMalha = typeof mesh.userData.materialId === 'string' ? (mesh.userData.materialId as string) : '';
    const total = mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.getAttribute('position').count;
    const donos = mesh.userData.donos as string[] | undefined;
    const ranges = mesh.userData.ranges as Range[] | undefined;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh && donos) {
      const im = mesh as THREE.InstancedMesh;
      for (let k = 0; k < Math.min(im.count, donos.length); k++) {
        im.getMatrixAt(k, instancia);
        mundo.multiplyMatrices(mesh.matrixWorld, instancia);
        adicionar(donos[k]!, matDaMalha, `${o.id}:${k}`, mesh, mundo, 0, total);
      }
    } else if (typeof mesh.userData.donoCortina === 'string') {
      adicionar(mesh.userData.donoCortina as string, matDaMalha, `${o.id}`, mesh, mesh.matrixWorld, 0, total);
    } else if (ranges) {
      for (const r of ranges) adicionar(r.id, matDaMalha, `${o.id}`, mesh, mesh.matrixWorld, r.start, r.count);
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
