/**
 * W20c — slots avançados do material no exportador de cena (contrato 1.3): metalness e AO por textura e o bloco
 * `emissive = { color, intensity }`.
 *
 * Sem mapa nada muda: o material só com cor sai com as MESMAS chaves de hoje (prova literal). Com o material importado
 * de um glTF, o ORM combinado vai para `roughness` (G) e `metalness` (B) apontando para a MESMA textura, e a oclusão
 * (`occlusionTexture`, canal R do mesmo ORM) para `ao`; o `emissiveFactor` (linear) vira `emissive.color` sRGB.
 *
 * Hashes literais: SHA-256 dos PNGs 2×2 autorais (`png2x2`) calculados à mão fora do teste; ids `bloco-<32 hex>`.
 */
import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, type Furniture, type Project } from '@hestia/model';
import { emptyContext } from '@hestia/io/src/furniture/fmtCommon.ts';
import { readGltf } from '@hestia/io/src/furniture/gltf.ts';
import { buildSceneContent } from './sceneExport.ts';
import { cenaEnviavel } from '../render/integracao/cenaEnviavel.ts';
import { buildAssetFromModel, initialMaterialEdits } from '../editor/furniture/importModel.ts';
import { png2x2 } from './testBlocos.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

/* ---------- fixtures ---------- */

/** PNG de cor (padrão do `png2x2`) e o ORM: SHA-256 literais, usados nos ids do contrato. */
const COR = png2x2();
const ORM = png2x2([128, 64, 32, 255], [64, 32, 16, 255]);
const SHA_COR = 'd988246a74bf5b5d1855f0e2cb26838e5a4e076bed6653a1722eaa6329cf8959';
const SHA_ORM = 'c6be7174509e777669dfbe485176cb2063ed7ddec034c6ad65b93a762e375388';
const ID_COR = 'bloco-d988246a74bf5b5d1855f0e2cb26838e';
const ID_ORM = 'bloco-c6be7174509e777669dfbe485176cb20';

const POS = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]);
const UV = new Float32Array([0, 0, 1, 0, 0, 1]);
const IDX = new Uint16Array([0, 1, 2]);

/** glTF mínimo (JSON com `data:`) com cor, ORM combinado (rugosidade G / metal B) e oclusão no R do MESMO ORM. */
function gltfComOrm(): Record<string, unknown> {
  const bin = new Uint8Array(36 + 24 + 6);
  bin.set(new Uint8Array(POS.buffer), 0);
  bin.set(new Uint8Array(UV.buffer), 36);
  bin.set(new Uint8Array(IDX.buffer), 60);
  const imagem = (nome: string, bytes: Uint8Array) => ({ name: `${nome}.png`, uri: `data:image/png;base64,${b64(bytes)}` });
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
    images: [imagem('cor', COR), imagem('orm', ORM)],
    samplers: [{}],
    textures: [{ source: 0, sampler: 0 }, { source: 1, sampler: 0 }],
    materials: [
      {
        name: 'Madeira',
        pbrMetallicRoughness: {
          baseColorFactor: [0.627451, 0.321569, 0.176471, 1],
          metallicFactor: 0.4,
          roughnessFactor: 0.6,
          baseColorTexture: { index: 0 },
          metallicRoughnessTexture: { index: 1 },
        },
        occlusionTexture: { index: 1 },
        emissiveFactor: [0.2, 0.2, 0.2],
      },
    ],
  };
}

/** Projeto com o bloco do glTF e uma instância (the blocos vêm do modelo, não da cena three). */
async function projetoComGltf(): Promise<Project> {
  const modelo = await readGltf({ name: 'mesa.gltf', bytes: enc(JSON.stringify(gltfComOrm())) }, undefined, emptyContext());
  const asset = buildAssetFromModel(modelo, { name: 'Mesa', factor: 1, materials: initialMaterialEdits(modelo) }, 'fa1');
  const p = createEmptyProject();
  const level = p.levels[0]!.id;
  const store = new ProjectStore(p);
  store.exec({ type: 'addFurnitureAsset', asset });
  const inst: Omit<Furniture, 'order'> = { id: 'f1', kind: 'furniture', assetId: 'fa1', levelId: level, x: 0, y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: 'f1' };
  store.exec({ type: 'addFurniture', furniture: inst });
  return structuredClone(store.project);
}

describe('W20c — slots avançados no exportador', () => {
  it('material só com cor: JSON idêntico ao de hoje (sem metalness de mapa, AO nem emissive)', () => {
    const p = createEmptyProject();
    p.materials.meu = { id: 'meu', name: 'Aço', color: '#b9bec4', hatch: 'none', gloss: 0.5, opacity: 1, cost: 0, unit: 'm2', aparencia: { rugosidade: 0.2, metal: 0.9 } };
    const cena = buildSceneContent(p, null);
    const m = cena.materials.find((x) => x.id === 'meu')!;
    // JSON exato do material de hoje: nenhuma chave nova entra quando não há mapa.
    expect(JSON.stringify(m)).toBe('{"id":"meu","name":"Aço","color":"#b9bec4","gloss":0.8,"opacity":1,"metalness":0.9}');
    // Nenhum material da cena (os padrões do projeto inclusive) ganhou slot/Emission novo.
    expect(cena.materials.some((x) => 'emissive' in x)).toBe(false);
    expect(cena.materials.some((x) => (x.textures ?? []).some((t) => t.slot === 'metalness' || t.slot === 'ao' || t.slot === 'emissive'))).toBe(false);
  });

  it('glTF com ORM: rugosidade (G) e metalness (B) na MESMA textura; oclusão (R) no slot ao', async () => {
    const p = await projetoComGltf();
    const cena = buildSceneContent(p, null);
    const id = p.furniture!.assets.fa1!.materials[0]!.id;
    const m = cena.materials.find((x) => x.id === id)!;
    expect(m.textures).toEqual([
      { slot: 'color', textureId: ID_COR },
      { slot: 'roughness', textureId: ID_ORM },
      { slot: 'metalness', textureId: ID_ORM },
      { slot: 'ao', textureId: ID_ORM },
    ]);
    expect(m.textureMapping).toEqual({ scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true });
    expect(m.uvSource).toBe('mesh');
    // metallicFactor 0,4 do glTF chega como metalness escalar; a textura multiplica por B.
    expect(m.metalness).toBe(0.4);
    expect(cena.textures.filter((t) => t.id.startsWith('bloco-'))).toEqual([
      { id: ID_ORM, mime: 'image/png', hash: `sha256:${SHA_ORM}`, uri: `${ID_ORM}.png`, colorSpace: 'linear' },
      { id: ID_COR, mime: 'image/png', hash: `sha256:${SHA_COR}`, uri: `${ID_COR}.png`, colorSpace: 'srgb' },
    ]);
  });

  it('emissivo do glTF: emissiveFactor linear 0,2 vira sRGB #7c7c7c com intensidade 1', async () => {
    const p = await projetoComGltf();
    const id = p.furniture!.assets.fa1!.materials[0]!.id;
    const cena = buildSceneContent(p, null);
    expect(cena.materials.find((x) => x.id === id)!.emissive).toEqual({ color: '#7c7c7c', intensity: 1 });
  });

  it('cenaEnviavel: textura pendente (sha256) sai da cena e o material perde só os slots de mapa', async () => {
    const p = await projetoComGltf();
    const id = p.furniture!.assets.fa1!.materials[0]!.id;
    const enviada = cenaEnviavel(buildSceneContent(p, null));
    const m = enviada.materials.find((x) => x.id === id)!;
    expect(enviada.textures).toEqual([]);
    expect(m.textures).toBeUndefined();
    expect(m.textureMapping).toBeUndefined();
    // Os fatores e o emissivo continuam: sem mapa a cena é a de antes dos slots.
    expect(m.metalness).toBe(0.4);
    expect(m.emissive).toEqual({ color: '#7c7c7c', intensity: 1 });
  });
});
