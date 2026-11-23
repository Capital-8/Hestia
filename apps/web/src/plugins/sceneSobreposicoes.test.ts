/**
 * B4.3/B4.4 — sobreposições de material por instância chegam ao render (`docs/render/MATERIAL-UNICO.md §4`).
 *
 * Blocos: a malha da instância editada ganha grupos `…~<chave>` e as outras mantêm id e malha compartilhada; o id entra no
 * hash HSM1 da malha, então a instância editada leva uma malha de variante (aceito e documentado no desenho). Componentes
 * da biblioteca: só os `groups` do elemento editado são remapeados. Valores literais: a chave `8168754991c3` é a travada
 * na §1 ({cor:#ff0000, gloss:0.5, metal:0, opacidade:1}); cores de material são as do fixture.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { ModelScene } from '@hestia/render';
import {
  ProjectStore,
  buildFurnitureAsset,
  createEmptyProject,
  defaultStairTypeId,
  familiaDaBiblioteca,
  makeFloor,
  makeStair,
  makeWall,
  migrateProject,
  slotDeBloco,
  slotDeComponente,
  type Component,
  type Furniture,
  type FurnitureImportInput,
  type Material,
  type Opening,
  type Project,
} from '@hestia/model';
import { diffScene, type SceneContent } from '@hestia/plugin-api';
import { esquecerAvisosDeTextura, type AvisoTextura } from '../render/integracao/avisosTextura.ts';
import { buildSceneContent } from './sceneExport.ts';
import { cubo, png2x2 } from './testBlocos.ts';
import { carregarNoProjeto } from '../ui/familia/carregarNoProjeto.ts';

const SEM_PROCEDURAIS = { catalogo: null, base: '', procedurais: false } as const;

const recorte = (c: SceneContent) => JSON.parse(JSON.stringify(c)) as SceneContent;
const gruposDe = (c: SceneContent, id: string): Array<string | null> => {
  const e = c.entities.find((x) => x.id === id);
  expect(e?.mesh, `entidade ${id} com malha`).toBeTruthy();
  return e!.mesh!.groups.map((g) => g.materialId);
};
const hashDe = (c: SceneContent, id: string): string => {
  const e = c.entities.find((x) => x.id === id);
  expect(e?.mesh, `entidade ${id} com malha`).toBeTruthy();
  return e!.mesh!.hash;
};
const material = (c: SceneContent, id: string) => {
  const m = c.materials.find((x) => x.id === id);
  expect(m, `material ${id} no contrato`).toBeDefined();
  return m!;
};
const opsEntre = (antes: SceneContent, depois: SceneContent) =>
  diffScene({ entities: antes.entities, materials: antes.materials, textures: antes.textures }, { entities: depois.entities, materials: depois.materials, textures: depois.textures });

beforeEach(() => {
  esquecerAvisosDeTextura();
});

/** Cubo de 1 m com UM material sem textura e ids fixos: `m1` (#808080, gloss 0.5, opaco). */
function projetoBlocos(): { store: ProjectStore; slot: string } {
  const p0 = createEmptyProject();
  const store = new ProjectStore(p0);
  const asset = buildFurnitureAsset(
    {
      name: 'Cubo',
      sourceFileName: 'cubo.glb',
      sourceFormat: 'glb',
      recenter: false,
      defs: [cubo()],
      materials: [{ name: 'Cinza', color: [0.5, 0.5, 0.5], opacity: 1, category: 'other', roughness: 0.5 }],
      textures: [],
    },
    'fa1',
  );
  asset.materials[0]!.id = 'm1'; // antes do comando: o Material do projeto nasce com o mesmo id
  store.exec({ type: 'addFurnitureAsset', asset });
  const levelId = p0.levels[0]!.id;
  for (const id of ['f1', 'f2', 'f3']) {
    const f: Omit<Furniture, 'order'> = { id, kind: 'furniture', assetId: 'fa1', levelId, x: Number(id.slice(1)), y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: id };
    store.exec({ type: 'addFurniture', furniture: f });
  }
  return { store, slot: slotDeBloco(asset, 0) };
}

/** Cena sem root 3D (só blocos): avisos de bloco e de sobreposição no mesmo coletor. */
function semSobreposicao(p: Project, avisos: AvisoTextura[] = []): SceneContent {
  return buildSceneContent(p, null, SEM_PROCEDURAIS, { aviso: (a) => avisos.push(a) }, { aviso: (a) => avisos.push(a) });
}

describe('B4.3 — blocos: variante por instância, outras instâncias intactas', () => {
  it('ajuste de cor numa de 3 instâncias: groups[0] = m1~8168754991c3, material variante #ff0000, as outras em m1', () => {
    const { store, slot } = projetoBlocos();
    const antes = semSobreposicao(store.project);
    expect(gruposDe(antes, 'f2')).toEqual(['m1']);
    expect(material(antes, 'm1')).toMatchObject({ color: '#808080', gloss: 0.375, opacity: 1 });

    store.exec({ type: 'setSobreposicao', alvo: { kind: 'furniture', id: 'f2' }, slot, valor: { tipo: 'ajuste', cor: '#ff0000' } });
    const depois = semSobreposicao(store.project);

    expect(gruposDe(depois, 'f2')).toEqual(['m1~8168754991c3']);
    expect(gruposDe(depois, 'f1')).toEqual(['m1']);
    expect(gruposDe(depois, 'f3')).toEqual(['m1']);
    expect(material(depois, 'm1~8168754991c3')).toMatchObject({ id: 'm1~8168754991c3', color: '#ff0000', gloss: 0.375, opacity: 1 });
    expect(material(depois, 'm1')).toMatchObject({ color: '#808080', gloss: 0.375, opacity: 1 });
    expect(depois.materials.filter((m) => m.id.startsWith('m1~'))).toHaveLength(1);
    // Malha compartilhada das outras duas; o id do material entra no hash HSM1, então a editada tem malha de variante.
    expect(hashDe(depois, 'f1')).toBe(hashDe(antes, 'f1'));
    expect(hashDe(depois, 'f3')).toBe(hashDe(antes, 'f3'));
    expect(hashDe(depois, 'f2')).not.toBe(hashDe(antes, 'f2'));
  });

  it('diffScene antes/depois = apenas material.add + entity.update; undo volta ao ouro', () => {
    const { store, slot } = projetoBlocos();
    const antes = semSobreposicao(store.project);
    const projetoAntes = structuredClone(store.project);
    store.exec({ type: 'setSobreposicao', alvo: { kind: 'furniture', id: 'f2' }, slot, valor: { tipo: 'ajuste', cor: '#ff0000' } });
    const depois = semSobreposicao(store.project);

    const ops = opsEntre(antes, depois);
    expect(ops.map((o) => o.op).sort()).toEqual(['entity.update', 'material.add']);
    const atualizada = ops.find((o) => o.op === 'entity.update');
    expect(atualizada?.op === 'entity.update' ? atualizada.entity.id : null).toBe('f2');
    const novoMaterial = ops.find((o) => o.op === 'material.add');
    expect(novoMaterial?.op === 'material.add' ? novoMaterial.material.id : null).toBe('m1~8168754991c3');

    store.undo();
    expect(store.project).toEqual(projetoAntes);
    expect(recorte(semSobreposicao(store.project))).toEqual(recorte(antes));
  });

  it('aplicarATodas põe ~ nas 3 com UM material variante (dedupe por chave) e um undo desfaz as 3', () => {
    const { store, slot } = projetoBlocos();
    const antes = semSobreposicao(store.project);
    store.exec({ type: 'setSobreposicao', alvo: { kind: 'furniture', id: 'f1' }, slot, valor: { tipo: 'ajuste', cor: '#ff0000' }, aplicarATodas: true });
    const depois = semSobreposicao(store.project);
    for (const id of ['f1', 'f2', 'f3']) expect(gruposDe(depois, id)).toEqual(['m1~8168754991c3']);
    expect(depois.materials.filter((m) => m.id.includes('~'))).toHaveLength(1);
    // mesma sobreposição exportada 2× ⇒ mesmo id (determinismo).
    expect(recorte(semSobreposicao(store.project))).toEqual(recorte(depois));

    store.undo();
    for (const id of ['f1', 'f2', 'f3']) expect(gruposDe(semSobreposicao(store.project), id)).toEqual(['m1']);
    expect(recorte(semSobreposicao(store.project))).toEqual(recorte(antes));
  });

  it('ref usa outro material do projeto; ref inexistente é ignorada com UM aviso e sem lançar', () => {
    const { store, slot } = projetoBlocos();
    store.exec({
      type: 'upsertMaterial',
      material: { id: 'mat_azul', name: 'Azul', color: '#0000ff', hatch: 'solid', gloss: 0.5, opacity: 1, cost: 0, unit: 'm2' } satisfies Material,
    });
    store.exec({ type: 'setSobreposicao', alvo: { kind: 'furniture', id: 'f2' }, slot, valor: { tipo: 'ref', materialId: 'mat_azul' } });
    const comRef = semSobreposicao(store.project);
    expect(gruposDe(comRef, 'f2')[0]).toMatch(/^m1~[0-9a-f]{12}$/);
    expect(material(comRef, gruposDe(comRef, 'f2')[0]!)).toMatchObject({ color: '#0000ff', gloss: 0.375, opacity: 1 });

    store.undo();
    // `ref` inexistente só existe em arquivo (o comando recusa): simula o dado e prova que a exportação não lança.
    const p = structuredClone(store.project);
    p.elements['f2'] = { ...(p.elements['f2'] as Furniture), sobreposicoes: { [slot]: { tipo: 'ref', materialId: 'nao_existe' } } };
    const antes = semSobreposicao(store.project);
    const avisos: AvisoTextura[] = [];
    const comOrfa = semSobreposicao(p, avisos);
    expect(recorte(comOrfa)).toEqual(recorte(antes));
    semSobreposicao(p, avisos); // remontar a cena não repete o aviso na sessão
    expect(avisos.map((a) => a.codigo)).toEqual(['sobreposicao_orfa']);
    expect(avisos[0]!.materialId).toBe('nao_existe');
  });

  it('slot órfão: saída igual à sem sobreposição e UM aviso por sessão', () => {
    const { store } = projetoBlocos();
    const antes = semSobreposicao(store.project);
    const p = structuredClone(store.project);
    p.elements['f2'] = { ...(p.elements['f2'] as Furniture), sobreposicoes: { 'b:000000000000:0': { tipo: 'ajuste', cor: '#ff0000' } } };
    const avisos: AvisoTextura[] = [];
    expect(recorte(semSobreposicao(p, avisos))).toEqual(recorte(antes));
    semSobreposicao(p, avisos);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ codigo: 'sobreposicao_orfa', materialId: 'b:000000000000:0' });
  });
});

type Def = FurnitureImportInput['defs'][number];

const curve = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, sag: 0 });

function caixa(id: string, d: [number, number, number], groups: Def['groups']): Def {
  const c = cubo();
  const positions = Float32Array.from(c.positions, (v, i) => v * d[i % 3]!);
  return { ...c, id, name: id, positions, groups };
}

const T = (tx: number, ty: number, tz: number, sx = 1): number[] => [sx, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tx, ty, tz, 1];

/** O MESMO armário da cozinha do ouro (`sceneOuro.test.ts`): corpo/porta de madeira e tampo de granito, com texturas. */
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

/** Sofá igual ao do ouro (o teste da cozinha depende da mesma cena). */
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

function assetComIds(input: FurnitureImportInput, assetId: string, prefixo: string) {
  const a = buildFurnitureAsset(input, assetId);
  a.materials.forEach((m, i) => {
    m.id = `${prefixo}_${i}`;
  });
  return a;
}

/** Cozinha do ouro: paredes, porta, janela, piso, escada, 3 armários e 1 sofá (mesma de `sceneOuro.test.ts`). */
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
  s.exec({ type: 'addFurnitureAsset', asset: assetComIds(armario(), 'fa_armario', 'fm_armario') });
  s.exec({ type: 'addFurnitureAsset', asset: assetComIds(sofa(), 'fa_sofa', 'fm_sofa') });
  s.exec({ type: 'addFurniture', furniture: inst('arm1', 'fa_armario', { x: 1, y: 0.5 }) });
  s.exec({ type: 'addFurniture', furniture: inst('arm2', 'fa_armario', { x: 3, y: 0.5, mirrored: true }) });
  s.exec({ type: 'addFurniture', furniture: inst('arm3', 'fa_armario', { x: 3.5, y: 2, rotation: Math.PI / 2, z: 0.1 }) });
  s.exec({ type: 'addFurniture', furniture: inst('sofa1', 'fa_sofa', { x: 1.5, y: 2 }) });
  return migrateProject(JSON.parse(JSON.stringify(s.project)));
}

function cenaDe(p: Project): ModelScene {
  const ms = new ModelScene({ moveis: { sincrono: true, qualidadePadrao: 'completo' } });
  ms.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: true, dark: false });
  return ms;
}

describe('B4.3 — cozinha do ouro: 3 instâncias do mesmo armário', () => {
  it('só a instância editada muda de material e de malha; ouro, undo e diffScene sem nada além', () => {
    const original = cozinha();
    const store = new ProjectStore(structuredClone(original));
    const asset = store.project.furniture!.assets['fa_armario']!;
    const slot = slotDeBloco(asset, 0);
    const antes = recorte(buildSceneContent(store.project, cenaDe(store.project).scene));
    const projetoAntes = structuredClone(store.project);

    store.exec({ type: 'setSobreposicao', alvo: { kind: 'furniture', id: 'arm1' }, slot, valor: { tipo: 'ajuste', cor: '#ff0000' } });
    const depois = recorte(buildSceneContent(store.project, cenaDe(store.project).scene));

    // Corpo, duas portas (material 0) do arm1 viram variante; o tampo (material 1) não.
    const variante = gruposDe(depois, 'arm1#0')[0]!;
    expect(variante).toMatch(/^fm_armario_0~[0-9a-f]{12}$/);
    expect(gruposDe(depois, 'arm1#1')).toEqual([variante]);
    expect(gruposDe(depois, 'arm1#2')).toEqual([variante]);
    expect(gruposDe(depois, 'arm1#3')).toEqual(['fm_armario_1']);
    for (const id of ['arm2#0', 'arm2#1', 'arm2#2', 'arm3#0', 'arm3#1', 'arm3#2', 'sofa1']) expect(gruposDe(depois, id)).toEqual(gruposDe(antes, id));
    // A cor do ajuste tinge a textura embutida (fator #ff0000 no contrato).
    expect(material(depois, variante)).toMatchObject({ id: variante, color: '#ff0000' });
    expect(depois.materials.filter((m) => m.id.includes('~'))).toHaveLength(1);

    const ops = opsEntre(antes, depois);
    expect(ops.map((o) => o.op).sort()).toEqual(['entity.update', 'entity.update', 'entity.update', 'material.add']);
    for (const op of ops) {
      if (op.op === 'entity.update') expect(['arm1#0', 'arm1#1', 'arm1#2']).toContain(op.entity.id);
      if (op.op === 'material.add') expect(op.material.id).toBe(variante);
    }

    store.undo();
    expect(store.project).toEqual(projetoAntes);
    expect(recorte(buildSceneContent(store.project, cenaDe(store.project).scene))).toEqual(antes);
  });

  it('ajuste de brilho, metal, opacidade e mapeamento chega ao material variante (textura embutida)', () => {
    const store = new ProjectStore(structuredClone(cozinha()));
    const asset = store.project.furniture!.assets['fa_armario']!;
    const slot = slotDeBloco(asset, 0);
    store.exec({
      type: 'setSobreposicao',
      alvo: { kind: 'furniture', id: 'arm1' },
      slot,
      valor: { tipo: 'ajuste', gloss: 0.9, metal: 0.3, opacidade: 0.5, mapeamento: { sizeM: 2, rotacaoGraus: 90, deslocamentoM: [0.25, 0.5] } },
    });
    const c = recorte(buildSceneContent(store.project, cenaDe(store.project).scene));
    const id = gruposDe(c, 'arm1#0')[0]!;
    expect(material(c, id)).toMatchObject({
      id,
      gloss: 0.675,
      metalness: 0.3,
      opacity: 0.5,
      uvSource: 'mesh',
      textureMapping: { scaleMeters: 2, rotationDeg: 90, offsetMeters: [0.25, 0.5], repeat: true },
    });
  });
});

/** Duas instâncias da mesma família da biblioteca; o material do projeto `comp_corpo` é cinza #808080 gloss 0.5. */
function projetoBiblioteca(): { store: ProjectStore; slot: string } {
  const s = new ProjectStore(createEmptyProject('biblioteca'));
  s.exec({
    type: 'upsertMaterial',
    material: { id: 'comp_corpo', name: 'Corpo cinza', color: '#808080', hatch: 'solid', gloss: 0.5, opacity: 1, cost: 0, unit: 'm2' } satisfies Material,
  });
  const r = carregarNoProjeto(s, familiaDaBiblioteca('fam_modulo_branco')!);
  expect(r.ok, r.ok ? '' : r.erro).toBe(true);
  for (const id of ['c1', 'c2']) {
    const c: Omit<Component, 'order'> = { id, kind: 'component', familyId: 'fam_modulo_branco', typeId: null, levelId: 'lv_0', x: id === 'c1' ? 0 : 2, y: 1, z: 0, rotation: 0, mirrored: false, mark: id };
    s.exec({ type: 'addComponent', component: c as Component });
  }
  const store = new ProjectStore(migrateProject(JSON.parse(JSON.stringify(s.project))));
  return { store, slot: slotDeComponente('comp_corpo') };
}

function exportarBiblioteca(p: Project, avisos: AvisoTextura[] = []): SceneContent {
  return buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, { aviso: (a) => avisos.push(a) }, { aviso: (a) => avisos.push(a) });
}

describe('B4.4 — componentes da biblioteca: variante por instância', () => {
  it('ajuste de cor no slot c:comp_corpo muda só aquela instância; diffScene = material.add + entity.update', () => {
    const { store, slot } = projetoBiblioteca();
    expect(slot).toBe('c:comp_corpo');
    const antes = exportarBiblioteca(store.project);
    expect(gruposDe(antes, 'c1')).toEqual(['comp_corpo', 'comp_fundo']);
    expect(material(antes, 'comp_corpo')).toMatchObject({ color: '#808080', gloss: 0.375 });

    store.exec({ type: 'setSobreposicao', alvo: { kind: 'component', id: 'c1' }, slot, valor: { tipo: 'ajuste', cor: '#ff0000' } });
    const depois = exportarBiblioteca(store.project);

    expect(gruposDe(depois, 'c1')).toEqual(['comp_corpo~8168754991c3', 'comp_fundo']);
    expect(gruposDe(depois, 'c2')).toEqual(['comp_corpo', 'comp_fundo']);
    expect(material(depois, 'comp_corpo~8168754991c3')).toMatchObject({ color: '#ff0000', gloss: 0.375, opacity: 1 });
    expect(material(depois, 'comp_corpo')).toMatchObject({ color: '#808080', gloss: 0.375 });
    expect(hashDe(depois, 'c2')).toBe(hashDe(antes, 'c2'));

    const ops = opsEntre(antes, depois);
    expect(ops.map((o) => o.op).sort()).toEqual(['entity.update', 'material.add']);
    const atualizada = ops.find((o) => o.op === 'entity.update');
    expect(atualizada?.op === 'entity.update' ? atualizada.entity.id : null).toBe('c1');
    const novoMaterial = ops.find((o) => o.op === 'material.add');
    expect(novoMaterial?.op === 'material.add' ? novoMaterial.material.id : null).toBe('comp_corpo~8168754991c3');
  });

  it('slot órfão e ref inexistente no componente: sem sobreposição, UM aviso, sem lançar', () => {
    const { store } = projetoBiblioteca();
    const antes = exportarBiblioteca(store.project);
    const orfao = structuredClone(store.project);
    orfao.elements['c1'] = { ...(orfao.elements['c1'] as Component), sobreposicoes: { 'c:comp_inexistente': { tipo: 'ajuste', cor: '#ff0000' } } };
    const avisos: AvisoTextura[] = [];
    expect(recorte(exportarBiblioteca(orfao, avisos))).toEqual(recorte(antes));
    expect(avisos.map((a) => a.codigo)).toEqual(['sobreposicao_orfa']);

    // Outro cenário/sessão: `ref` para id inexistente (dado só possível em arquivo).
    esquecerAvisosDeTextura();
    const ref = structuredClone(store.project);
    ref.elements['c1'] = { ...(ref.elements['c1'] as Component), sobreposicoes: { 'c:comp_corpo': { tipo: 'ref', materialId: 'nao_existe' } } };
    const avisosRef: AvisoTextura[] = [];
    expect(recorte(exportarBiblioteca(ref, avisosRef))).toEqual(recorte(antes));
    exportarBiblioteca(ref, avisosRef);
    expect(avisosRef.map((a) => a.codigo)).toEqual(['sobreposicao_orfa']);
  });
});
