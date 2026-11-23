/**
 * W9h — lacunas dos slots de textura provadas em CPU (sem GPU, sem sidecar, sem cargo).
 *
 * Cada `it.fails` descreve o comportamento CORRETO e hoje falha: é a lacuna documentada em
 * `docs/render/TEXTURAS-SLOTS.md`. Quando a correção entrar, o corpo passa a não lançar e o vitest avisa
 * ("expected test to fail, but it passed") — aí a entrada vira `it` normal e o documento é atualizado.
 * Os `it` que passam travam o estado atual conhecido (o que o leitor/exportador faz hoje), com valores literais.
 * (W9j: as lacunas de metal/rugosidade do material do projeto foram corrigidas e viraram `it` normal.)
 *
 * Fixtures autorais geradas aqui; nenhum ativo de terceiros.
 */
import { describe, expect, it } from 'vitest';
import { ProjectStore, buildFurnitureAsset, createEmptyProject, type Furniture, type FurnitureImportInput, type Material } from '@hestia/model';
import { emptyContext } from '@hestia/io/src/furniture/fmtCommon.ts';
import { readGltf } from '@hestia/io/src/furniture/gltf.ts';
import { mapasDaTextura, montarCatalogo, type TexturasCatalogo } from '@hestia/io';
import { buildSceneContent } from './sceneExport.ts';
import { texturasDoMaterial } from './sceneTexturas.ts';
import { cubo, png2x2 } from './testBlocos.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

/* ---------- glTF com os cinco mapas que o formato declara ---------- */

const POS = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]);
const UV = new Float32Array([0, 0.25, 1, 0.5, 0.5, 1]);
const IDX = new Uint16Array([0, 1, 2]);

/** glTF mínimo (JSON com `data:`) cujo material declara cor, normal, ORM, AO e emissivo. */
function gltfComCincoMapas(): Record<string, unknown> {
  const bin = new Uint8Array(36 + 24 + 6);
  bin.set(new Uint8Array(POS.buffer), 0);
  bin.set(new Uint8Array(UV.buffer), 36);
  bin.set(new Uint8Array(IDX.buffer), 60);
  const PNG = png2x2();
  const imagem = (nome: string) => ({ name: `${nome}.png`, uri: `data:image/png;base64,${b64(PNG)}` });
  return {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'tri' }],
    meshes: [{ name: 'tri', primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 2, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 24 },
      { buffer: 0, byteOffset: 60, byteLength: 6 },
    ],
    buffers: [{ byteLength: bin.length, uri: `data:application/octet-stream;base64,${b64(bin)}` }],
    // 0 cor, 1 normal, 2 ORM (metal/rugosidade), 3 AO, 4 emissivo
    images: [imagem('cor'), imagem('normal'), imagem('orm'), imagem('ao'), imagem('emissivo')],
    samplers: [{}],
    textures: [{ source: 0, sampler: 0 }, { source: 1, sampler: 0 }, { source: 2, sampler: 0 }, { source: 3, sampler: 0 }, { source: 4, sampler: 0 }],
    materials: [
      {
        name: 'Madeira',
        pbrMetallicRoughness: {
          baseColorFactor: [0.627451, 0.321569, 0.176471, 1],
          metallicFactor: 0.4,
          roughnessFactor: 0.6,
          baseColorTexture: { index: 0 },
          metallicRoughnessTexture: { index: 2 },
        },
        normalTexture: { index: 1, scale: 0.8 },
        occlusionTexture: { index: 3 },
        emissiveTexture: { index: 4 },
        emissiveFactor: [0.2, 0.2, 0.2],
      },
    ],
  };
}

const lerGltf = () => readGltf({ name: 'mesa.gltf', bytes: enc(JSON.stringify(gltfComCincoMapas())) }, undefined, emptyContext());

/* ---------- catálogo e material do projeto ---------- */

const catalogo: TexturasCatalogo = montarCatalogo([
  { key: 'textures/Bricks003/Color.jpg', size: 10, etag: 'c1' },
  { key: 'textures/Bricks003/NormalDX.jpg', size: 10, etag: 'n1' },
  { key: 'textures/Bricks003/Roughness.jpg', size: 10, etag: 'r1' },
]);

const materialBase: Material = { id: 'm1', name: 'Tijolo', color: '#b9a98f', hatch: 'none', gloss: 0.2, opacity: 1, cost: 0, unit: 'm2' };
const comTexturaDoCatalogo: Material = {
  ...materialBase,
  aparencia: { textura: { imagemId: 'catalogo:Bricks003', escalaMetros: 0.5, rotacao: 0, deslocamento: [0, 0], repetir: true } },
};

/** Projeto com um bloco (cubo 1 m + PNG 2×2) e uma instância. */
function projetoComBloco(png: Uint8Array) {
  const def = cubo();
  const entrada: FurnitureImportInput = {
    name: 'Cubo',
    sourceFileName: 'cubo.glb',
    sourceFormat: 'glb',
    recenter: false,
    defs: [def],
    materials: [{ name: 'Vidro fosco', color: [0.5, 0.5, 0.5], opacity: 1, category: 'glass', textureIndex: 0, sizeM: [0.5, 0.5], roughness: 0.6 }],
    textures: [{ fileName: 'transparente.png', mime: 'image/png', bytes: png, width: 2, height: 2 }],
  };
  const p0 = createEmptyProject();
  const level = p0.levels[0]!.id;
  const store = new ProjectStore(p0);
  store.exec({ type: 'addFurnitureAsset', asset: buildFurnitureAsset(entrada, 'fa1') });
  const inst = (id: string): Omit<Furniture, 'order'> => ({ id, kind: 'furniture', assetId: 'fa1', levelId: level, x: 0, y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: id });
  store.exec({ type: 'addFurniture', furniture: inst('f1') });
  return structuredClone(store.project);
}

describe('W9h — slots: lacunas provadas em CPU', () => {
  it.fails('glTF: os cinco mapas declarados viram texturas do bloco (cor, normal, ORM, AO, emissivo)', async () => {
    const modelo = await lerGltf();
    // Hoje o leitor só registra a textura de baseColor (1 textura): normal, ORM, AO e emissivo são descartados.
    expect(modelo.textures.map((t) => t.fileName)).toEqual(['cor.png', 'normal.png', 'orm.png', 'ao.png', 'emissivo.png']);
  });

  it('glTF: hoje só a cor é extraída e o descarte de normal/ORM é um aviso em texto (sem slot)', async () => {
    const modelo = await lerGltf();
    expect(modelo.textures.map((t) => t.fileName)).toEqual(['cor.png']);
    expect(modelo.warnings).toContain('Material "Madeira": mapa de normal registrado, mas não aplicado (o contrato ainda não tem esse slot).');
    expect(modelo.warnings).toContain('Material "Madeira": mapa metal/rugosidade empacotado (ORM) registrado, mas não aplicado.');
  });

  it.fails('catálogo: o mapa de normal entregue ao render é OpenGL (o shader usa +Y = +v)', () => {
    const item = catalogo.itens[0]!;
    const normal = mapasDaTextura(item, 'https://x.dev').find((m) => m.slot === 'normal')!;
    // O bucket publica `NormalDX.jpg` (verde = −Y) e o WGSL não inverte o verde (normal em convenção OpenGL).
    expect(normal.caminho).not.toMatch(/dx/i);
  });

  it.fails('fio: o mapa de normal declara colorSpace linear (CONTRATO-CENA §3.5)', () => {
    const r = texturasDoMaterial(comTexturaDoCatalogo, catalogo, 'https://x.dev')!;
    const normal = r.texturas.find((t) => t.id === 'Bricks003:normal')! as unknown as Record<string, unknown>;
    // Hoje o `SceneTexture` do TS nem tem o campo: o Rust assume o default `srgb` para todos os mapas.
    expect(normal.colorSpace).toBe('linear');
  });

  it('catálogo: só cor, normal e rugosidade; metal, AO, emissivo e altura não existem', () => {
    const item = catalogo.itens[0]!;
    expect(Object.keys(item.mapas).sort()).toEqual(['cor', 'normal', 'rugosidade']);
    expect([...new Set(mapasDaTextura(item, 'https://x.dev').map((m) => m.slot))].sort()).toEqual(['color', 'normal', 'roughness']);
  });

  it('material do projeto: o metal da aparência chega ao contrato como metalness (0,9)', () => {
    const p = createEmptyProject();
    p.materials.meu = { id: 'meu', name: 'Aço escovado', color: '#b9bec4', hatch: 'none', gloss: 0.5, opacity: 1, cost: 0, unit: 'm2', aparencia: { metal: 0.9, rugosidade: 0.2 } };
    const m = buildSceneContent(p, null).materials.find((x) => x.id === 'meu')!;
    // W9j: `propriedadesPbr` leva `aparencia.metal` ao `metalness` (o 3D faz o mesmo em `materiais3d.ts:135`).
    expect(m.metalness).toBe(0.9);
  });

  it('material do projeto: a rugosidade da aparência vira gloss (1 − 0,2 = 0,8)', () => {
    const p = createEmptyProject();
    p.materials.meu = { id: 'meu', name: 'Aço escovado', color: '#b9bec4', hatch: 'none', gloss: 0.5, opacity: 1, cost: 0, unit: 'm2', aparencia: { metal: 0.9, rugosidade: 0.2 } };
    const m = buildSceneContent(p, null).materials.find((x) => x.id === 'meu')!;
    // W9j: `gloss = 1 − rugosidade`, o complemento do `roughness` do 3D (`materiais3d.ts:135`).
    expect(m.gloss).toBe(0.8);
  });

  it('bloco com PNG transparente: só o slot color existe e o alfa do PNG não tem caminho no contrato', () => {
    // PNG 2×2 com alfa 0 nos quatro pixels: o alfa chega ao decode do sidecar, mas o contrato não pede recorte.
    const p = projetoComBloco(png2x2([255, 0, 0, 0], [0, 0, 255, 0]));
    const c = buildSceneContent(p, null);
    const fm = p.furniture!.assets.fa1!.materials[0]!;
    const m = c.materials.find((x) => x.id === fm.id)!;
    expect(m.textures).toEqual([{ slot: 'color', textureId: c.textures[0]!.id }]);
    expect(m.color).toBe('#ffffff');
    expect(m.opacity).toBe(1);
    // Sem `alphaMode`/`alphaCutoff` no material do contrato TS: a transparência é só o escalar `opacity`.
    expect(Object.keys(m).sort()).toEqual(['color', 'gloss', 'id', 'name', 'opacity', 'textureMapping', 'textures', 'uvSource']);
  });
});
