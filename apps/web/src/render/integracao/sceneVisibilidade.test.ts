/**
 * A5 — blocos e componentes respeitam a visibilidade da vista (ocultar na vista, categoria, nível).
 *
 * Prova sobre o projeto da cozinha do OURO (`sceneOuro.test.ts`): a fixture é repetida aqui de propósito (importar um
 * arquivo de teste registraria os `describe` dele duas vezes). Cobre:
 *  - a regra única `blocoVisivel` (valores literais);
 *  - a exportação em si: ocultar um móvel por id, desligar a categoria dos móveis (`component`, a do 3D), nível fora da
 *    vista, reexibir (volta idêntica à original) e estado ausente (saída idêntica à de antes da A5);
 *  - a paridade com o 3D: o conjunto de móveis que a `ModelScene` desenha com `hidden` é o que `blocoVisivel` deixa passar;
 *  - componente da biblioteca (família) com a mesma regra, e o estado que chega ao render (`estadoDaVistaDeRender`).
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { ModelScene } from '@hestia/render';
import {
  FAMILIA_ARMARIO,
  ProjectStore,
  applyCommand as aplicar,
  buildFurnitureAsset,
  createEmptyProject,
  defaultStairTypeId,
  makeFloor,
  makeStair,
  makeWall,
  migrateProject,
  view3dOf,
  type Component,
  type Furniture,
  type FurnitureImportInput,
  type Opening,
  type Project,
} from '@hestia/model';
import type { SceneContent } from '@hestia/plugin-api';
import { diffScene } from '@hestia/plugin-api';
import { buildSceneContent } from '../../plugins/sceneExport.ts';
import { cubo, png2x2 } from '../../plugins/testBlocos.ts';
import { useUi } from '../../editor/state.ts';
import { blocoVisivel, categoriasOcultasDe, type EstadoDaVista } from './sceneVisibilidade.ts';
import { estadoDaVistaDeRender } from './cenaHost.ts';

type Def = FurnitureImportInput['defs'][number];

const SEM_PROCEDURAIS = { catalogo: null, base: '', procedurais: false };

const curve = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, sag: 0 });

/** Cubo do `testBlocos` com dimensões `d` e os grupos pedidos (índices em múltiplos de 3). */
function caixa(id: string, d: [number, number, number], groups: Def['groups']): Def {
  const c = cubo();
  const positions = Float32Array.from(c.positions, (v, i) => v * d[i % 3]!);
  return { ...c, id, name: id, positions, groups };
}

/** Matriz de instância no bloco (coluna-maior): escala em X, translação. */
const T = (tx: number, ty: number, tz: number, sx = 1): number[] => [sx, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tx, ty, tz, 1];

/** Armário da biblioteca: corpo e porta de madeira (porta usada 2×, uma espelhada no bloco) e tampo de granito. */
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

/** Asset com ids de material fixos (determinismo dos ids do contrato). */
function assetComIds(input: FurnitureImportInput, assetId: string, prefixo: string) {
  const a = buildFurnitureAsset(input, assetId);
  a.materials.forEach((m, i) => {
    m.id = `${prefixo}_${i}`;
  });
  return a;
}

/** Cozinha 4 × 3 m idêntica à do ouro: paredes, porta, janela, piso, escada, 3 armários e 1 sofá (4 móveis, 13 entidades). */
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

/** Cena 3D do projeto, com os ocultos da vista (o mesmo `hidden` que o `ViewportCanvas` passa). */
function cenaDe(p: Project, ocultos?: ReadonlySet<string>): ModelScene {
  const ms = new ModelScene({ moveis: { sincrono: true, qualidadePadrao: 'completo' } });
  ms.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: true, dark: false, ...(ocultos ? { hidden: ocultos } : {}) });
  return ms;
}

const blocos = (c: SceneContent) => c.entities.filter((e) => e.kind === 'furniture');
const idsDeBlocos = (c: SceneContent) => blocos(c).map((e) => e.id);
const hashesDeBlocos = (c: SceneContent) => Object.fromEntries(blocos(c).map((e) => [e.id, e.mesh?.hash ?? null]));

/** Ids de móvel que a cena 3D realmente desenha (`InstancedMesh.userData.furnitureIds`). */
function idsDesenhadosNo3D(ms: ModelScene): string[] {
  const ids = new Set<string>();
  ms.scene.traverse((o) => {
    const im = o as THREE.InstancedMesh;
    if (!im.isInstancedMesh || !Array.isArray(o.userData.furnitureIds)) return;
    for (const id of o.userData.furnitureIds as string[]) ids.add(id);
  });
  return [...ids].sort();
}

/** Projeto com dois componentes da família do armário (geometria paramétrica, sem kernel). */
function projetoComComponentes(): Project {
  const p = structuredClone(createEmptyProject('componentes'));
  aplicar(p, { type: 'upsertFamily', family: structuredClone(FAMILIA_ARMARIO) });
  const lv = p.levels[0]!.id;
  const comp = (id: string, extra: Partial<Component> = {}): Component => ({
    id, kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: lv, order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  });
  p.elements['c1'] = comp('c1');
  p.elements['c2'] = comp('c2', { x: 3 });
  return p;
}

afterEach(() => useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, viewTemp: {}, selection: [] }));

describe('A5 — regra única `blocoVisivel`', () => {
  it('estado ausente ou sem entradas = visível; oculto por id, categoria do bloco e nível filtram', () => {
    expect(blocoVisivel({ id: 'm1', levelId: 'lv_0' })).toBe(true);
    expect(blocoVisivel({ id: 'm1', levelId: 'lv_0' }, {})).toBe(true);
    expect(blocoVisivel({ id: 'm1', levelId: 'lv_0' }, { ocultos: new Set(['m1']) })).toBe(false);
    expect(blocoVisivel({ id: 'm1', levelId: 'lv_0' }, { ocultos: new Set(['m2']) })).toBe(true);
    expect(blocoVisivel({ id: 'm1', levelId: 'lv_0' }, { categoriasOcultas: new Set(['component']) })).toBe(false);
    expect(blocoVisivel({ id: 'm1', levelId: 'lv_0' }, { categoriasOcultas: new Set(['wall']) })).toBe(true);
    expect(blocoVisivel({ id: 'm1', levelId: 'lv_0' }, { niveisVisiveis: new Set(['lv_1']) })).toBe(false);
    expect(blocoVisivel({ id: 'm1', levelId: 'lv_0' }, { niveisVisiveis: new Set(['lv_0']) })).toBe(true);
    // Instância sem nível não é filtrada por nível (não há como decidir; o 3D também não a monta por nível).
    expect(blocoVisivel({ id: 'm1' }, { niveisVisiveis: new Set(['lv_1']) })).toBe(true);
  });

  it('as categorias desligadas saem dos overrides da vista 3D (padrão: nenhuma)', () => {
    const p = cozinha();
    expect(categoriasOcultasDe(view3dOf(p)).size).toBe(0);
    const overrides = view3dOf(p).overrides;
    p.view3d = { ...view3dOf(p), overrides: { ...overrides, generic: { ...overrides.generic, visible: false } } };
    expect([...categoriasOcultasDe(view3dOf(p))]).toEqual(['generic']);
  });
});

describe('A5 — cozinha do ouro: blocos respeitam a vista', () => {
  const p = cozinha();
  const base = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS);

  it('estado ausente = saída idêntica à de antes da A5 (as 13 entidades de bloco, sem filtro)', () => {
    expect(idsDeBlocos(base)).toEqual([
      'arm1#0', 'arm1#1', 'arm1#2', 'arm1#3',
      'arm2#0', 'arm2#1', 'arm2#2', 'arm2#3',
      'arm3#0', 'arm3#1', 'arm3#2', 'arm3#3',
      'sofa1',
    ]);
    expect(blocos(base)).toHaveLength(13);
    // Parâmetro ausente, `{}` e estado vazio explícito produzem o MESMO conteúdo (a saída do ouro não muda).
    const semParametro = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS);
    expect(semParametro).toEqual(base);
    expect(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, {})).toEqual(base);
    expect(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set(), categoriasOcultas: new Set() })).toEqual(base);
  });

  it('ocultar UM móvel por id: as 4 entidades dele somem, as outras ficam com a MESMA malha compartilhada', () => {
    const estado: EstadoDaVista = { ocultos: new Set(['arm1']) };
    const c = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, estado);
    expect(idsDeBlocos(c)).toEqual(['arm2#0', 'arm2#1', 'arm2#2', 'arm2#3', 'arm3#0', 'arm3#1', 'arm3#2', 'arm3#3', 'sofa1']);
    // Malha compartilhada: mesmos hashes dos outros armários (e do sofá) que a saída original.
    const antes = hashesDeBlocos(base);
    expect(hashesDeBlocos(c)).toEqual(Object.fromEntries(Object.entries(antes).filter(([id]) => !id.startsWith('arm1#'))));
    // Nada além das entidades do armário oculto mudou.
    expect(c.entities).toEqual(base.entities.filter((e) => !e.id.startsWith('arm1#')));
    expect(c.materials).toEqual(base.materials);
    expect(c.textures).toEqual(base.textures);
  });

  it('categoria dos móveis (`component`, a do 3D) desligada: nenhuma entidade de bloco; o resto fica', () => {
    const c = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { categoriasOcultas: new Set(['component']) });
    expect(idsDeBlocos(c)).toEqual([]);
    expect(c.entities).toEqual(base.entities.filter((e) => e.kind !== 'furniture'));
    expect(c.entities).toHaveLength(base.entities.length - 13);
    // Categoria sem relação com móveis não filtra nada.
    expect(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { categoriasOcultas: new Set(['wall']) })).toEqual(base);
  });

  it('nível não exibido: blocos desse nível ausentes; o nível exibido reproduz a saída original', () => {
    const fora = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { niveisVisiveis: new Set(['lv_1']) });
    expect(idsDeBlocos(fora)).toEqual([]);
    expect(fora.entities).toEqual(base.entities.filter((e) => e.kind !== 'furniture'));
    const dentro = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { niveisVisiveis: new Set(['lv_0']) });
    expect(idsDeBlocos(dentro)).toEqual(idsDeBlocos(base));
    expect(dentro).toEqual(base);
  });

  it('reexibir: a saída volta IDÊNTICA à original (`toEqual`), e 3 montagens dão o mesmo conteúdo', () => {
    const oculto = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set(['arm1', 'sofa1']) });
    expect(idsDeBlocos(oculto)).toEqual(['arm2#0', 'arm2#1', 'arm2#2', 'arm2#3', 'arm3#0', 'arm3#1', 'arm3#2', 'arm3#3']);
    const reexibido = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set(), categoriasOcultas: new Set() });
    expect(reexibido).toEqual(base);
    const um = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set(['arm2']) });
    const dois = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set(['arm2']) });
    const tres = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set(['arm2']) });
    expect(dois).toEqual(um);
    expect(tres).toEqual(um);
  });

  it('a mudança chega ao render como delta normal: `entity.remove` ao ocultar e `entity.add` ao reexibir', () => {
    const oculto = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set(['arm1']) });
    const sumiu = diffScene(base, oculto);
    expect(sumiu.flatMap((o) => (o.op === 'entity.remove' ? [o.id] : [])).sort()).toEqual(['arm1#0', 'arm1#1', 'arm1#2', 'arm1#3']);
    // Nada mais muda: nem entidade, nem material, nem textura (mesma malha compartilhada pelos outros armários).
    expect(sumiu.some((o) => o.op !== 'entity.remove')).toBe(false);
    const voltou = diffScene(oculto, base);
    expect(voltou.flatMap((o) => (o.op === 'entity.add' ? [o.entity.id] : [])).sort()).toEqual(['arm1#0', 'arm1#1', 'arm1#2', 'arm1#3']);
    expect(voltou.some((o) => o.op !== 'entity.add')).toBe(false);
  });
});

describe('A5 — paridade com o 3D (mesma decisão, não uma segunda regra)', () => {
  it('o conjunto que a `ModelScene` desenha com `hidden` é o que `blocoVisivel` deixa passar', () => {
    const p = cozinha();
    const conjuntos: Array<Set<string>> = [new Set(), new Set(['arm1']), new Set(['arm2', 'sofa1']), new Set(['arm1', 'arm2', 'arm3', 'sofa1'])];
    for (const ocultos of conjuntos) {
      const esperado = Object.values(p.elements)
        .filter((e) => e.kind === 'furniture')
        .filter((e) => blocoVisivel(e, { ocultos }))
        .map((e) => e.id)
        .sort();
      expect(idsDesenhadosNo3D(cenaDe(p, ocultos))).toEqual(esperado);
    }
    expect(idsDesenhadosNo3D(cenaDe(p))).toEqual(['arm1', 'arm2', 'arm3', 'sofa1']);
    expect(idsDesenhadosNo3D(cenaDe(p, new Set(['arm1', 'arm2', 'arm3', 'sofa1'])))).toEqual([]);
  });

  it('categoria `component` desligada nos gráficos: o 3D não desenha móvel nenhum', () => {
    const p = cozinha();
    const overrides = view3dOf(p).overrides;
    p.view3d = { ...view3dOf(p), overrides: { ...overrides, component: { ...overrides.component, visible: false } } };
    expect(idsDesenhadosNo3D(cenaDe(p))).toEqual([]);
    expect(categoriasOcultasDe(view3dOf(p)).has('component')).toBe(true);
  });
});

describe('A5 — componente da biblioteca (família) respeita a mesma regra', () => {
  const p = projetoComComponentes();
  const base = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS);

  it('base: os dois componentes entram com geometria da cena viva', () => {
    expect(base.entities.map((e) => e.id)).toEqual(['c1', 'c2']);
    expect(base.entities[0]!.mesh).not.toBeNull();
    expect(base.entities[0]!.mesh!.vertexCount).toBeGreaterThan(0);
  });

  it('oculto por id, categoria desligada e nível fora da vista: entidade ausente; o outro componente fica', () => {
    const oculto = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set(['c1']) });
    expect(oculto.entities.map((e) => e.id)).toEqual(['c2']);
    expect(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { categoriasOcultas: new Set(['component']) }).entities).toEqual([]);
    expect(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { niveisVisiveis: new Set(['lv_1']) }).entities).toEqual([]);
    // Reexibir volta à saída original.
    expect(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, { ocultos: new Set() })).toEqual(base);
  });
});

describe('A5 — estado da vista que chega ao render (`estadoDaVistaDeRender`)', () => {
  it('Hide in View permanente da vista 3D, temporário, isolamento e Reveal (o render é a aba própria: vista forçada 3D)', () => {
    const p = cozinha();
    p.view3d = { ...view3dOf(p), hidden: { elements: ['arm1'] } };
    useUi.setState({ view: 'render', planKind: 'floor', levelId: 'lv_0', viewTemp: {} });
    const permanente = estadoDaVistaDeRender(p);
    expect([...(permanente.ocultos ?? [])]).toEqual(['arm1']);
    expect(permanente.categoriasOcultas?.size).toBe(0);
    const c = buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, permanente);
    expect(idsDeBlocos(c)).toEqual(['arm2#0', 'arm2#1', 'arm2#2', 'arm2#3', 'arm3#0', 'arm3#1', 'arm3#2', 'arm3#3', 'sofa1']);

    // Reveal mostra os ocultos (com borda no 3D; no render, a geometria normal): a cena volta a ser a original.
    useUi.setState({ viewTemp: { '3d': { reveal: true } } });
    const revelado = estadoDaVistaDeRender(p);
    expect([...(revelado.ocultos ?? [])]).toEqual([]);
    expect(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, revelado)).toEqual(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS));

    // Isolamento temporário: só o sofá fica visível; o resto (inclusive o armário oculto) some.
    useUi.setState({ viewTemp: { '3d': { isolated: { elements: ['sofa1'] } } } });
    const isolado = estadoDaVistaDeRender(p);
    expect(idsDeBlocos(buildSceneContent(p, cenaDe(p).scene, SEM_PROCEDURAIS, {}, {}, isolado))).toEqual(['sofa1']);

    // Hide temporário sem Reveal: o armário temporariamente oculto também não chega ao render.
    useUi.setState({ viewTemp: { '3d': { hidden: { elements: ['arm2'] } } } });
    const temporario = estadoDaVistaDeRender(p);
    expect([...(temporario.ocultos ?? [])].sort()).toEqual(['arm1', 'arm2']);
  });
});
