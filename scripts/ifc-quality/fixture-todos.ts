/**
 * Fixture "todos os elementos" (regra R2 de `docs/ifc/regras-exportacao.md`): um projeto com ao menos UMA instância de cada
 * tipo de elemento que sai no IFC sem depender do kernel wasm. Parte da casa de alto padrão (paredes, portas, janelas,
 * pisos, lajes, telhado, escada) e acrescenta o resto. Os tipos que dependem do kernel (massa, terreno, guarda-corpo,
 * fachada cortina) têm cobertura nos testes `tests/kernel-*.wasm.test.ts`; a tabela `COBERTURA_IFC` aponta para eles.
 * Módulo puro (sem escrita em disco): serve ao `export-fixtures.mts` e ao teste de cobertura.
 */
import {
  buildFurnitureAsset,
  buildTemplate,
  createEmptyProject,
  FAMILIA_ARMARIO,
  makeBeam,
  makeBrise,
  makePool,
  makeCeiling,
  makeColumn,
  makeFooting,
  makePile,
  makeEspalhamento,
  makePlanta,
  makeLot,
  ladosPadrao,
  makeRamp,
  makeRoom,
  makeWall,
  ProjectStore,
  type Generic,
  type Project,
} from '@hestia/model';

const CUBE_TRIS = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];

/** Objeto importado de 1 m³ (vira `IfcBuildingElementProxy`). */
function generico(levelId: string): Generic {
  const z0 = 0;
  const z1 = 1;
  return {
    id: 'tg_gen',
    kind: 'generic',
    levelId,
    name: 'Objeto importado',
    sourceClass: 'IFCBEAM',
    mesh: { positions: [20, 0, z0, 21, 0, z0, 21, 1, z0, 20, 1, z0, 20, 0, z1, 21, 0, z1, 21, 1, z1, 20, 1, z1], indices: CUBE_TRIS },
    outline: [{ x: 20, y: 0 }, { x: 21, y: 0 }, { x: 21, y: 1 }, { x: 20, y: 1 }],
    order: 1,
  };
}

export function projetoTodosOsElementos(): Project {
  const base = buildTemplate('house-premium');
  const store = new ProjectStore(base);
  const nivel = 'lv_0';
  const tipoParede = store.project.defaults.wallTypeId;
  // Ambiente fechado por quatro paredes (a casa de alto padrão não cria `Room`) e forro sobre ele.
  const anel: Array<[number, number]> = [[30, 0], [30, 5], [34, 5], [34, 0]];
  anel.forEach((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    store.exec({ type: 'addWall', wall: makeWall({ id: `tw${i}`, typeId: tipoParede, levelId: nivel, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, locationLine: 'finishInterior' }) });
  });
  store.exec({ type: 'addRoom', room: makeRoom({ id: 'tg_room', levelId: nivel, name: 'Sala', number: '101', point: { x: 32, y: 2.5 } }) });
  store.exec({
    type: 'addCeiling',
    ceiling: makeCeiling({ id: 'tg_ceiling', typeId: Object.keys(store.project.ceilingTypes)[0]!, levelId: nivel, boundary: anel.map(([x, y]) => ({ x, y })), heightOffset: 2.6 }),
  });
  store.exec({ type: 'addGrid', grid: { id: 'tg_gridA', name: 'A', typeId: 'gt_6mm', points: [{ x: 30, y: 0 }, { x: 30, y: 5 }], sag: 0, bubbleStart: true, bubbleEnd: true } });
  store.exec({ type: 'addGrid', grid: { id: 'tg_grid1', name: '1', typeId: 'gt_6mm', points: [{ x: 30, y: 0 }, { x: 34, y: 0 }], sag: 0, bubbleStart: true, bubbleEnd: true } });
  store.exec({ type: 'addColumn', column: makeColumn({ id: 'tg_col', typeId: 'ct_conc_20x40', levelId: nivel, at: { x: 40, y: 3 }, mark: 'P1' }) });
  store.exec({ type: 'addBeam', beam: makeBeam({ id: 'tg_beam', typeId: 'bt_conc_15x40', levelId: nivel, a: { x: 40, y: 3 }, b: { x: 45, y: 3 }, mark: 'V1' }) });
  store.exec({ type: 'addFooting', footing: makeFooting({ id: 'tg_foot', typeId: 'ft_iso_100x100', levelId: nivel, at: { x: 40, y: 3 }, mark: 'S1' }) });
  store.exec({ type: 'addPile', pile: makePile({ id: 'tg_pile', typeId: 'pt_conc_30', levelId: nivel, at: { x: 44, y: 3 }, length: 4, mark: 'E1', marca: 'E1' }) });
  store.exec({ type: 'addRamp', ramp: makeRamp({ id: 'tg_ramp', typeId: 'rmt_nbr9050', levelId: nivel }) });
  store.exec({ type: 'addPool', pool: makePool({ id: 'tg_pool', levelId: nivel, typeId: 'pool_alvenaria', mark: 'PI-01', params: { center: { x: 52, y: 6 }, width: 3, length: 6 } }) });
  store.exec({ type: 'addBrise', brise: makeBrise({ id: 'tg_brise', levelId: nivel, typeId: 'brise_ripado_vertical', a: { x: 41, y: 1 }, b: { x: 45, y: 1 }, mark: 'BR-1' }) });
  store.exec({ type: 'addPlanta', planta: makePlanta({ id: 'tg_planta', levelId: nivel, especieId: 'ipe_amarelo', at: { x: 56, y: 10 }, altura: 8.5, copa: 6, giro: 0.5, semente: 2 }) });
  store.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'tg_espalhamento',
      levelId: nivel,
      forma: 'regiao',
      tracado: [{ x: 55, y: 11 }, { x: 57, y: 11 }, { x: 57, y: 13 }, { x: 55, y: 13 }],
      mistura: [{ especieId: 'clusia', peso: 1, altura: 1.5, copa: 1.2 }],
      densidade: 0.25,
      distanciaMinima: 0.5,
      semente: 5,
      permitirSobreConstrucao: true,
    }),
  });
  const p: Project = structuredClone(store.project);
  p.componentFamilies = { ...(p.componentFamilies ?? {}), [FAMILIA_ARMARIO.id]: structuredClone(FAMILIA_ARMARIO) };
  p.elements.tg_comp = { id: 'tg_comp', kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: nivel, order: 1, x: 60, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'M-01' };
  p.elements.tg_gen = generico(nivel);
  // Móvel importado: cubo de 0,5 m (asset de malha) girado e espelhado.
  const cubo = [0, 0, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0.5, 0, 0, 0, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 0.5, 0, 0.5, 0.5];
  const asset = buildFurnitureAsset({
    name: 'Cubo', sourceFileName: 'cubo.glb', sourceFormat: 'glb',
    defs: [{ id: 'd1', name: 'cubo', positions: new Float32Array(cubo), normals: new Float32Array(24), uvs: new Float32Array(0), indices: new Uint32Array(CUBE_TRIS), groups: [{ start: 0, count: 36, materialIndex: 0 }] }],
    materials: [{ name: 'Madeira', color: [0.5, 0.3, 0.1], opacity: 1 }], textures: [],
  }, 'tg_asset');
  p.furniture = { assets: { [asset.id]: asset } };
  p.elements.tg_mov = { id: 'tg_mov', kind: 'furniture', assetId: asset.id, levelId: nivel, x: 50, y: 3, z: 0, rotation: Math.PI / 6, scale: 1, mirrored: true, name: 'Cubo', order: 3 };
  const contornoLote = [{ x: -5, y: -5 }, { x: 70, y: -5 }, { x: 70, y: 25 }, { x: -5, y: 25 }];
  p.elements.tg_lot = { ...makeLot({ id: 'tg_lot', levelId: nivel, contorno: contornoLote, lados: ladosPadrao(4) }), order: 2 };
  return p;
}

export { createEmptyProject };
