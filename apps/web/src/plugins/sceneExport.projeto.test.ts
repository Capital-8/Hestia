/**
 * W9 (prova): o que `buildSceneContent`/`extractElementMeshes` entregam de um projeto REAL (cozinha: paredes, vãos, piso,
 * móveis da biblioteca e bloco importado com textura embutida), passando por `migrateProject` e por uma `ModelScene` de verdade.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { ModelScene } from '@hestia/render';
import {
  ProjectStore,
  buildFurnitureAsset,
  createEmptyProject,
  defaultStairTypeId,
  furniturePartWorldTransform,
  makeFloor,
  makeStair,
  makeWall,
  mat4Det3,
  migrateProject,
  assetParts,
  type Furniture,
  type FurnitureImportInput,
  type Opening,
  type Project,
} from '@hestia/model';
import type { SceneContent, SceneMesh } from '@hestia/plugin-api';
import { buildSceneContent, extractElementMeshes } from './sceneExport.ts';
import { cubo, png2x2 } from './testBlocos.ts';

type Def = FurnitureImportInput['defs'][number];

const curve = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, sag: 0 });

/** Cubo do `testBlocos` com dimensões `d` e os grupos pedidos (índices em múltiplos de 3). */
function caixa(id: string, d: [number, number, number], groups: Def['groups']): Def {
  const c = cubo();
  const positions = Float32Array.from(c.positions, (v, i) => v * d[i % 3]!);
  return { ...c, id, name: id, positions, groups };
}

/** Matriz de instância no bloco (coluna-maior): escala em X, translação. */
const T = (tx: number, ty: number, tz: number, sx = 1): number[] => [sx, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tx, ty, tz, 1];

/** Armário da biblioteca: corpo e porta de madeira (porta usada 2×, uma espelhada no bloco) e tampo de granito, texturas distintas. */
function armario(): FurnitureImportInput {
  return {
    name: 'Armário',
    sourceFileName: 'armario.glb',
    sourceFormat: 'glb',
    recenter: false,
    defs: [
      caixa('corpo', [0.6, 0.5, 0.8], [{ start: 0, count: 36, materialIndex: 0 }]),
      caixa('porta', [0.3, 0.02, 0.7], [{ start: 0, count: 36, materialIndex: 0 }]),
      caixa('tampo', [0.6, 0.5, 0.04], [{ start: 0, count: 36, materialIndex: 1 }]),
    ],
    instances: [
      { defId: 'corpo', transform: T(0, 0, 0) },
      { defId: 'porta', transform: T(0, -0.02, 0.05) },
      { defId: 'porta', transform: T(0.6, -0.02, 0.05, -1) },
      { defId: 'tampo', transform: T(0, 0, 0.8) },
    ],
    materials: [
      { name: 'Madeira', color: [0.5, 0.25, 0.125], opacity: 1, category: 'wood', textureIndex: 0, sizeM: [0.5, 0.5], roughness: 0.6 },
      { name: 'Granito', color: [0.3, 0.3, 0.3], opacity: 1, category: 'stone', textureIndex: 1, sizeM: [0.4, 0.4], roughness: 0.2 },
    ],
    textures: [
      { fileName: 'madeira.png', mime: 'image/png', bytes: png2x2([200, 120, 60, 255], [100, 60, 30, 255]), width: 2, height: 2 },
      { fileName: 'granito.png', mime: 'image/png', bytes: png2x2([90, 90, 90, 255], [60, 60, 60, 255]), width: 2, height: 2 },
    ],
  };
}

/** Sofá importado: um grupo de tecido com textura e outro (pés) só com cor e dois lados. */
function sofa(): FurnitureImportInput {
  return {
    name: 'Sofá',
    sourceFileName: 'sofa.skp',
    sourceFormat: 'skp',
    recenter: false,
    defs: [caixa('sofa', [2, 0.9, 0.8], [{ start: 0, count: 18, materialIndex: 0 }, { start: 18, count: 18, materialIndex: 1, doubleSided: true }])],
    materials: [
      { name: 'Tecido', color: [0.2, 0.4, 0.3], opacity: 1, category: 'fabric', textureIndex: 0, sizeM: [0.3, 0.3] },
      { name: 'Pés', color: [0.1, 0.1, 0.1], opacity: 1, category: 'wood' },
    ],
    textures: [{ fileName: 'tecido.png', mime: 'image/png', bytes: png2x2([20, 150, 90, 255], [10, 90, 50, 255]), width: 2, height: 2 }],
  };
}

const inst = (id: string, assetId: string, extra: Partial<Furniture>): Omit<Furniture, 'order'> => ({
  id, kind: 'furniture', assetId, levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: id, ...extra,
});

/** Cozinha 4 × 3 m: paredes, porta, janela, piso, 3 armários (um espelhado, um girado 90°) e 1 sofá, salvos e relidos por `migrateProject`. */
function cozinha(): Project {
  const s = new ProjectStore(createEmptyProject());
  const pts = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
  for (const [id, i, j] of [['a', 0, 1], ['b', 1, 2], ['c', 2, 3], ['d', 3, 0]] as const) s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: pts[i]!, b: pts[j]! }) });
  const porta: Opening = { id: 'd1', kind: 'door', typeId: 'ot_p80', hostId: 'a', offset: 1, flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
  const janela: Opening = { id: 'j1', kind: 'window', typeId: 'ot_j120', hostId: 'c', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
  s.exec({ type: 'addOpening', opening: porta });
  s.exec({ type: 'addOpening', opening: janela });
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f', typeId: 'ft_ceram', levelId: 'lv_0', boundary: pts }) });
  const run = { id: 'r1', kind: 'run' as const, boundaryLeft: [curve(-0.5, 2.5, 4, 2.5)], boundaryRight: [curve(-0.5, 1.5, 4, 1.5)], risers: Array.from({ length: 17 }, (_, k) => curve(k * 0.28, 1.5, k * 0.28, 2.5)), path: [] };
  s.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: defaultStairTypeId, levelId: 'lv_0', components: [run] }) });
  s.exec({ type: 'addFurnitureAsset', asset: buildFurnitureAsset(armario(), 'fa_armario') });
  s.exec({ type: 'addFurnitureAsset', asset: buildFurnitureAsset(sofa(), 'fa_sofa') });
  s.exec({ type: 'addFurniture', furniture: inst('arm1', 'fa_armario', { x: 1, y: 0.5 }) });
  s.exec({ type: 'addFurniture', furniture: inst('arm2', 'fa_armario', { x: 3, y: 0.5, mirrored: true }) });
  s.exec({ type: 'addFurniture', furniture: inst('arm3', 'fa_armario', { x: 3.5, y: 2, rotation: Math.PI / 2, z: 0.1 }) });
  s.exec({ type: 'addFurniture', furniture: inst('sofa1', 'fa_sofa', { x: 1.5, y: 2 }) });
  // o que o app grava e relê: JSON e `migrateProject`
  return migrateProject(JSON.parse(JSON.stringify(s.project)));
}

function cenaDe(p: Project, opcoes: ConstructorParameters<typeof ModelScene>[0] = {}): ModelScene {
  const ms = new ModelScene({ moveis: { sincrono: true, qualidadePadrao: 'completo' }, ...opcoes });
  ms.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: true, dark: false });
  return ms;
}

/** Volume com sinal da malha (soma dos tetraedros com a origem) depois da matriz; `inverte` troca o enrolamento como o sidecar. */
function volumeNoMundo(mesh: SceneMesh, m: number[], inverte: boolean): number {
  const mat = new THREE.Matrix4().fromArray(m);
  const P = (i: number) => new THREE.Vector3(mesh.positions[3 * i]!, mesh.positions[3 * i + 1]!, mesh.positions[3 * i + 2]!).applyMatrix4(mat);
  let vol = 0;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = P(mesh.indices[t]!);
    const b = P(mesh.indices[t + (inverte ? 2 : 1)]!);
    const c = P(mesh.indices[t + (inverte ? 1 : 2)]!);
    vol += a.dot(b.clone().cross(c)) / 6;
  }
  return vol;
}

const blocos = (c: SceneContent) => c.entities.filter((e) => e.kind === 'furniture');
const limpa = (m: number[]): number[] => m.map((v) => Math.round(v * 1e6) / 1e6 + 0);

describe('cozinha real (migrateProject + ModelScene): o que chega ao render', () => {
  const p = cozinha();
  const ms = cenaDe(p);
  const conteudo = buildSceneContent(p, ms.scene);

  it('a cena three NÃO entrega os móveis a extractElementMeshes: só caixas de picking, que ficam de fora', () => {
    const doMundo = extractElementMeshes(ms.scene, () => null);
    expect([...doMundo.keys()].filter((id) => id.startsWith('arm') || id.startsWith('sofa'))).toEqual([]);
    let pick = 0;
    let instancias = 0;
    ms.scene.traverse((o) => {
      if (o.userData.moveisPick) pick += 1;
      if ((o as THREE.InstancedMesh).isInstancedMesh && o.userData.furnitureIds) instancias += (o as THREE.InstancedMesh).count;
    });
    expect(pick).toBe(1);
    expect(instancias).toBeGreaterThan(0);
  });

  it('geometria real: os triângulos do contrato são os que o 3D desenha (InstancedMesh), não caixas de picking', () => {
    let triangulos3d = 0;
    ms.scene.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh && o.userData.furnitureIds) triangulos3d += im.count * ((im.geometry.index?.count ?? 0) / 3);
    });
    // 3 armários × 4 peças + 1 sofá = 13 entidades de 12 triângulos
    expect(triangulos3d).toBe(13 * 12);
    const doContrato = blocos(conteudo).reduce((s, e) => s + (e.mesh?.indexCount ?? 0) / 3, 0);
    expect(doContrato).toBe(13 * 12);
    // uma caixa de picking seria 8 vértices; a geometria real do cubo tem 24 (4 por face, com normais e UVs próprias)
    expect(blocos(conteudo).every((e) => e.mesh!.vertexCount === 24 && e.mesh!.uvs!.length === 48)).toBe(true);
  });

  it('uma malha por definição (hash) e uma entidade por instância × peça, com id estável', () => {
    const ents = blocos(conteudo);
    expect(ents.map((e) => e.id)).toEqual(['arm1#0', 'arm1#1', 'arm1#2', 'arm1#3', 'arm2#0', 'arm2#1', 'arm2#2', 'arm2#3', 'arm3#0', 'arm3#1', 'arm3#2', 'arm3#3', 'sofa1']);
    // corpo, porta e tampo (armário) + sofá = 4 malhas distintas; a porta é a mesma malha nas 2 peças e nos 3 armários
    expect(new Set(ents.map((e) => e.mesh!.hash)).size).toBe(4);
    const portas = ents.filter((e) => e.id.endsWith('#1') || e.id.endsWith('#2'));
    expect(new Set(portas.map((e) => e.mesh!.hash)).size).toBe(1);
    expect(portas).toHaveLength(6);
  });

  it('transform literal (local→mundo), inclusive girado, elevado e espelhado', () => {
    const por = new Map(blocos(conteudo).map((e) => [e.id, e]));
    // arm1: corpo em (1, 0,5, 0); tampo 0,8 m acima
    expect(limpa(por.get('arm1#0')!.transform)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0.5, 0, 1]);
    expect(limpa(por.get('arm1#3')!.transform)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0.5, 0.8, 1]);
    // arm2 espelhado em X: a base inverte X e o determinante é −1
    expect(limpa(por.get('arm2#0')!.transform)).toEqual([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0.5, 0, 1]);
    expect(mat4Det3(por.get('arm2#0')!.transform)).toBe(-1);
    // arm3 girado 90°, z = 0,1
    expect(limpa(por.get('arm3#0')!.transform)).toEqual([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 3.5, 2, 0.1, 1]);
    // e é exatamente o que o 3D usa (a mesma função do modelo)
    const asset = p.furniture!.assets.fa_armario!;
    const partes = assetParts(asset);
    expect(partes).toHaveLength(4);
    for (const id of ['arm1', 'arm2', 'arm3']) {
      const m = p.elements[id] as Furniture;
      partes.forEach((parte, k) => expect(por.get(`${id}#${k}`)!.transform).toEqual(furniturePartWorldTransform(m, parte, asset, 0)));
    }
  });

  it('espelho/winding: com det < 0 o sidecar inverte o enrolamento; sem inverter o sólido sairia do avesso', () => {
    for (const e of blocos(conteudo)) {
      const det = mat4Det3(e.transform);
      const bruto = volumeNoMundo(e.mesh!, e.transform, false);
      const comRegra = volumeNoMundo(e.mesh!, e.transform, det < 0);
      expect(comRegra).toBeGreaterThan(0);
      if (det < 0) expect(bruto).toBeLessThan(0);
      else expect(bruto).toBeGreaterThan(0);
    }
    // arm2 (espelhado) e a porta espelhada dentro do bloco (arm1#2) têm det < 0; a porta espelhada de arm2 volta a det > 0
    const det = (id: string) => mat4Det3(blocos(conteudo).find((e) => e.id === id)!.transform);
    expect([det('arm1#2'), det('arm2#1'), det('arm2#2'), det('arm1#1')]).toEqual([-1, -1, 1, 1]);
  });

  it('UVs em repetições já na convenção do contrato (origem no canto superior esquerdo, sem inversão) e material por grupo', () => {
    const corpo = blocos(conteudo).find((e) => e.id === 'arm1#0')!.mesh!;
    expect(corpo.uvs!.slice(0, 8)).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
    const asset = p.furniture!.assets.fa_armario!;
    expect(corpo.groups).toEqual([{ start: 0, count: 36, materialId: asset.materials[0]!.id }]);
    const tampo = blocos(conteudo).find((e) => e.id === 'arm1#3')!.mesh!;
    expect(tampo.groups.map((g) => g.materialId)).toEqual([asset.materials[1]!.id]);
    // sofá: dois grupos, um por material; o segundo é de dois lados (variante #ds) e sem textura
    const s = p.furniture!.assets.fa_sofa!;
    const sofaMesh = blocos(conteudo).find((e) => e.id === 'sofa1')!.mesh!;
    expect(sofaMesh.groups).toEqual([
      { start: 0, count: 18, materialId: s.materials[0]!.id },
      { start: 18, count: 18, materialId: `${s.materials[1]!.id}#ds` },
    ]);
  });

  it('3 texturas embutidas (madeira, granito, tecido): uri relativa, hash provisório e slot color por material', () => {
    // 3 embutidas dos blocos + 17 procedurais `basica:` do projeto padrão (B3.6 + G-materiais).
    expect(conteudo.textures).toHaveLength(20);
    const embutidas = conteudo.textures.filter((t) => t.id.startsWith('bloco-'));
    expect(embutidas).toHaveLength(3);
    for (const t of embutidas) {
      expect(t.uri).toMatch(/^bloco-[0-9a-f]{32}\.png$/);
      expect(t.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
    const a = p.furniture!.assets.fa_armario!;
    const s = p.furniture!.assets.fa_sofa!;
    for (const fm of [a.materials[0]!, a.materials[1]!, s.materials[0]!]) {
      const m = conteudo.materials.find((x) => x.id === fm.id)!;
      expect(m.textures).toHaveLength(1);
      expect(m.textures![0]!.slot).toBe('color');
      expect(m.uvSource).toBe('mesh');
      expect(m.color).toBe('#ffffff');
      expect(m.textureMapping!.scaleMeters).toBe(fm.sizeM![0]);
    }
    // pés: sem textura, só cor
    const pes = conteudo.materials.find((x) => x.id === `${s.materials[1]!.id}#ds`)!;
    expect(pes.textures).toBeUndefined();
    expect(pes.doubleSided).toBe(true);
  });

  it('todos os elementos do projeto saem com um grupo por material (paredes, porta, janela, piso)', () => {
    const grupos = (id: string) => conteudo.entities.find((e) => e.id === id)!.mesh!.groups.map((g) => g.materialId);
    expect(grupos('a')).toEqual(['mat_tinta', 'mat_reboco', 'mat_bloco14']);
    expect(grupos('d1')).toEqual(['mat_madeira', 'mat_aco']);
    expect(grupos('j1')).toEqual(['mat_aluminio', 'mat_aco', 'mat_vidro']);
    expect(grupos('f')).toEqual(['mat_ceramica', 'mat_argamassa', 'mat_concreto']);
    expect(grupos('st1')).toEqual(['mat_concreto']);
    for (const e of conteudo.entities) for (const g of e.mesh?.groups ?? []) expect(conteudo.materials.some((m) => m.id === g.materialId)).toBe(true);
  });

  it('caminho de geometria (estilo de linhas/reserva): paredes, porta e janela também saem com um grupo por material', () => {
    const c = buildSceneContent(p, cenaDe(p, { instanciar: false }).scene);
    const grupos = (id: string) => c.entities.find((e) => e.id === id)!.mesh!.groups.map((g) => g.materialId);
    expect(grupos('a')).toEqual(['mat_tinta', 'mat_reboco', 'mat_bloco14']);
    expect(grupos('d1')).toEqual(['mat_madeira', 'mat_aco']);
    expect(grupos('j1')).toEqual(['mat_aluminio', 'mat_aco', 'mat_vidro']);
    expect(grupos('f')).toEqual(['mat_ceramica', 'mat_argamassa', 'mat_concreto']);
    expect(grupos('st1')).toEqual(['mat_concreto']);
  });

  it('o conteúdo é determinístico: a mesma cena gera os mesmos hashes', () => {
    const outra = buildSceneContent(p, cenaDe(p).scene);
    expect(outra.entities.map((e) => [e.id, e.mesh?.hash])).toEqual(conteudo.entities.map((e) => [e.id, e.mesh?.hash]));
    expect(JSON.stringify(outra.materials)).toBe(JSON.stringify(conteudo.materials));
  });
});
