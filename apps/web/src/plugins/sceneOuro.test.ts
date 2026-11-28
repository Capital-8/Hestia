/**
 * B2.0 — OURO da exportação de cena (rede de segurança do material único, `MATERIAL-UNICO.md §6 B2`).
 *
 * Monta a MESMA cozinha de `sceneExport.projeto.test.ts` (fixture repetida aqui de propósito: importar um arquivo de
 * teste registraria os `describe` dele duas vezes) e congela o contrato que sai de `buildSceneContent`:
 * `materials`, `textures` e, por entidade, `{ id, materialIds, groups, mesh.hash }`. As malhas grandes ficam só pelo
 * hash (o resto da geometria já é provado nos testes próprios).
 *
 * Depois da B2.0 nenhuma subficha da B2 pode mudar este arquivo: se a saída divergir, o teste falha. Para regerar (só
 * numa subficha que MUDA a saída, como a B3.6), rode com `HESTIA_OURO=1`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { ModelScene } from '@hestia/render';
import {
  ProjectStore,
  buildFurnitureAsset,
  createEmptyProject,
  defaultStairTypeId,
  makeFloor,
  makeStair,
  makeWall,
  migrateProject,
  type Furniture,
  type FurnitureImportInput,
  type Opening,
  type Project,
} from '@hestia/model';
import type { SceneContent } from '@hestia/plugin-api';
import { buildSceneContent } from './sceneExport.ts';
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

/**
 * Asset com ids de material FIXOS: `buildFurnitureAsset` gera ids aleatórios (`newId`), e o ouro compara ids literais.
 * O resto do asset (geometria, texturas, hashes) é o mesmo de `sceneExport.projeto.test.ts`.
 */
function assetComIds(input: FurnitureImportInput, assetId: string, prefixo: string) {
  const a = buildFurnitureAsset(input, assetId);
  a.materials.forEach((m, i) => {
    m.id = `${prefixo}_${i}`;
  });
  return a;
}

/** Cozinha 4 × 3 m idêntica à de `sceneExport.projeto.test.ts`: paredes, porta, janela, piso, escada, 3 armários e 1 sofá. */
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

/** Recorte congelado do contrato: materiais e texturas inteiros; por entidade, só ids, grupos e o hash da malha. */
export function recorteDoOuro(c: SceneContent) {
  return {
    materials: c.materials,
    textures: c.textures,
    entities: c.entities.map((e) => ({
      id: e.id,
      materialIds: e.materialIds ?? null,
      groups: e.mesh?.groups ?? null,
      meshHash: e.mesh?.hash ?? null,
    })),
  };
}

const ARQUIVO = path.join(__dirname, '__ouro__', 'cozinha.json');
/** Ouro da B2, congelado ANTES da B3.6: `procedurais:false` tem de reproduzi-lo byte a byte (desligar é o caminho de volta). */
const ARQUIVO_SEM_PROCEDURAIS = path.join(__dirname, '__ouro__', 'cozinha-sem-procedurais.json');

describe('B2.0 — ouro da exportação de cena (nenhuma subficha da B2 muda a saída)', () => {
  it('cozinha: materials, textures e entidades batem com o JSON congelado', () => {
    const p = cozinha();
    const atual = recorteDoOuro(buildSceneContent(p, cenaDe(p).scene));
    if (process.env['HESTIA_OURO'] === '1' || !existsSync(ARQUIVO)) {
      mkdirSync(path.dirname(ARQUIVO), { recursive: true });
      writeFileSync(ARQUIVO, `${JSON.stringify(atual, null, 2)}\n`);
    }
    const ouro = JSON.parse(readFileSync(ARQUIVO, 'utf8')) as unknown;
    expect(atual).toEqual(ouro);
  });

  it('B3.6: `procedurais:false` reproduz exatamente o ouro anterior (sem as texturas procedurais)', () => {
    const p = cozinha();
    const atual = recorteDoOuro(buildSceneContent(p, cenaDe(p).scene, { catalogo: null, base: '', procedurais: false }));
    if (process.env['HESTIA_OURO'] === '1' || !existsSync(ARQUIVO_SEM_PROCEDURAIS)) {
      writeFileSync(ARQUIVO_SEM_PROCEDURAIS, `${JSON.stringify(atual, null, 2)}\n`);
    }
    const ouro = JSON.parse(readFileSync(ARQUIVO_SEM_PROCEDURAIS, 'utf8')) as unknown;
    expect(atual).toEqual(ouro);
    // Prova do diff da B3.6: as 17 texturas procedurais dos materiais `basica:` do projeto padrão (+7 na G-materiais).
    expect(atual.textures).toHaveLength(3);
    expect(recorteDoOuro(buildSceneContent(p, cenaDe(p).scene)).textures).toHaveLength(20);
  });

  it('é determinístico: 3 montagens produzem o mesmo recorte', () => {
    const p = cozinha();
    const um = recorteDoOuro(buildSceneContent(p, cenaDe(p).scene));
    const dois = recorteDoOuro(buildSceneContent(p, cenaDe(p).scene));
    const tres = recorteDoOuro(buildSceneContent(p, cenaDe(p).scene));
    expect(dois).toEqual(um);
    expect(tres).toEqual(um);
  });
});
