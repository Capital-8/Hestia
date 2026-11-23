/**
 * W9c — um bloco de cada formato importado (gltf, glb, obj, dae, fbx, skp, zip) no contrato de cena do render.
 *
 * Fixtures MÍNIMAS e AUTORAIS, geradas neste arquivo: um triângulo com UVs não simétricas e um PNG 2×2. glTF/GLB/OBJ/
 * DAE/ZIP passam pelo leitor de verdade (`@hestia/io`); FBX e SKP usam o `ImportedModel` que os leitores devolvem (o
 * parser binário do .skp e o FBXLoader do three não têm fixture autoral viável — ver a tabela W9-COBERTURA).
 * O que os testes leem é o `SceneContent` que vai ao sidecar: geometria, UV, cor e textura por grupo de material.
 */
import { deflateSync } from 'node:zlib';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { emptyContext } from '@hestia/io/src/furniture/fmtCommon.ts';
import { readDae } from '@hestia/io/src/furniture/dae.ts';
import { readGltf } from '@hestia/io/src/furniture/gltf.ts';
import { readObj } from '@hestia/io/src/furniture/obj.ts';
import { readZip } from '@hestia/io/src/furniture/zip.ts';
import type { FurnitureImportedModel } from '@hestia/io';
import { ProjectStore, createEmptyProject, type FurnitureAsset } from '@hestia/model';
import { buildAssetFromModel, initialMaterialEdits } from '../editor/furniture/importModel.ts';
import { buildSceneContent } from './sceneExport.ts';

/* ---------- fixtures autorais ---------- */

const CRC = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(tipo: string, dados: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + dados.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, dados.length);
  for (let i = 0; i < 4; i++) out[4 + i] = tipo.charCodeAt(i);
  out.set(dados, 8);
  view.setUint32(8 + dados.length, crc32(out.subarray(4, 8 + dados.length)));
  return out;
}

/** PNG 2×2 RGBA autorais: vermelho/azul na linha de cima, azul/vermelho na de baixo. */
function png2x2(): Uint8Array {
  const vermelho = [255, 0, 0, 255];
  const azul = [0, 0, 255, 255];
  const linhas = [
    [0, ...vermelho, ...azul],
    [0, ...azul, ...vermelho],
  ].flat();
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, 2);
  v.setUint32(4, 2);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const partes = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Uint8Array.from(linhas))), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of partes) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const PNG = png2x2();
const enc = (s: string) => new TextEncoder().encode(s);
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

/** Triângulo em Y para cima, com UVs não simétricas (a inversão de V fica observável). */
const POS = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]);
const UV = new Float32Array([0, 0.25, 1, 0.5, 0.5, 1]);
const IDX = new Uint16Array([0, 1, 2]);

function gltfJson(comTextura = true): Record<string, unknown> {
  const bin = new Uint8Array(36 + 24 + 6);
  bin.set(new Uint8Array(POS.buffer), 0);
  bin.set(new Uint8Array(UV.buffer), 36);
  bin.set(new Uint8Array(IDX.buffer), 60);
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
    images: comTextura ? [{ name: 'xadrez', uri: `data:image/png;base64,${b64(PNG)}` }] : undefined,
    samplers: comTextura ? [{}] : undefined,
    textures: comTextura ? [{ source: 0, sampler: 0 }] : undefined,
    materials: [
      {
        name: 'Madeira',
        pbrMetallicRoughness: {
          baseColorFactor: [0.627451, 0.321569, 0.176471, 1],
          metallicFactor: 0,
          roughnessFactor: 0.6,
          ...(comTextura ? { baseColorTexture: { index: 0 } } : {}),
        },
      },
    ],
  };
}

/** GLB: mesmo conteúdo com os buffers e a imagem no bloco BIN. */
function glb(): Uint8Array {
  const json = gltfJson() as Record<string, unknown> & { buffers: unknown[]; bufferViews: Array<Record<string, number>>; images: Array<Record<string, unknown>> };
  const bin = new Uint8Array(36 + 24 + 6 + PNG.length);
  bin.set(new Uint8Array(POS.buffer), 0);
  bin.set(new Uint8Array(UV.buffer), 36);
  bin.set(new Uint8Array(IDX.buffer), 60);
  bin.set(PNG, 66);
  json.bufferViews.push({ buffer: 0, byteOffset: 66, byteLength: PNG.length });
  json.images = [{ name: 'xadrez', bufferView: 3, mimeType: 'image/png' }];
  json.buffers = [{ byteLength: bin.length }];
  const jsonBytes = enc(JSON.stringify(json));
  const jpad = (jsonBytes.length + 3) & ~3;
  const jb = new Uint8Array(jpad).fill(0x20);
  jb.set(jsonBytes, 0);
  const bpad = (bin.length + 3) & ~3;
  const bb = new Uint8Array(bpad);
  bb.set(bin, 0);
  const total = 12 + 8 + jb.length + 8 + bb.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jb.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jb, 20);
  const off = 20 + jb.length;
  dv.setUint32(off, bb.length, true);
  dv.setUint32(off + 4, 0x004e4942, true);
  out.set(bb, off + 8);
  return out;
}

const OBJ = `mtllib caixa.mtl
o caixa
v 0 0 0
v 1 0 0
v 0 0 1
vt 0 0.25
vt 1 0.5
vt 0.5 1
usemtl madeira
f 1/1 2/2 3/3
`;

const MTL = `newmtl madeira
Kd 0.627451 0.321569 0.176471
d 1
map_Kd xadrez.png
`;

const DAE = `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><unit meter="1"/><up_axis>Y_UP</up_axis></asset>
  <library_images><image id="img"><init_from>xadrez.png</init_from></image></library_images>
  <library_effects><effect id="fx"><profile_COMMON>
    <newparam sid="surf"><surface type="2D"><init_from>img</init_from></surface></newparam>
    <newparam sid="samp"><sampler2D><source>surf</source></sampler2D></newparam>
    <technique sid="common"><phong><diffuse><texture texture="samp" texcoord="UVSET0"/></diffuse></phong></technique>
  </profile_COMMON></effect></library_effects>
  <library_materials><material id="mat" name="madeira"><instance_effect url="#fx"/></material></library_materials>
  <library_geometries><geometry id="g" name="tri"><mesh>
    <source id="pos"><float_array id="pos-a" count="9">0 0 0 1 0 0 0 0 1</float_array><technique_common><accessor source="#pos-a" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
    <source id="uv"><float_array id="uv-a" count="6">0 0.25 1 0.5 0.5 1</float_array><technique_common><accessor source="#uv-a" count="3" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common></source>
    <vertices id="verts"><input semantic="POSITION" source="#pos"/></vertices>
    <triangles count="1" material="m"><input semantic="VERTEX" source="#verts" offset="0"/><input semantic="TEXCOORD" source="#uv" offset="1" set="0"/><p>0 0 1 1 2 2</p></triangles>
  </mesh></geometry></library_geometries>
  <library_visual_scenes><visual_scene id="sc"><node id="n"><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="m" target="#mat"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#sc"/></scene>
</COLLADA>`;

const FILES = new Map<string, Uint8Array>([
  ['caixa.mtl', enc(MTL)],
  ['xadrez.png', PNG],
]);

/** Modelo como o leitor de FBX DEVE devolver (convenção do asset; o `fbx.ts` atual ainda não inverte o V — pendência). */
const MODELO_FBX: FurnitureImportedModel = {
  name: 'tri-fbx',
  sourceFileName: 'tri.fbx',
  sourceFormat: 'fbx',
  defs: [{ id: 'd1', name: 'tri', positions: POS, normals: new Float32Array(9), uvs: UV, indices: Uint32Array.from(IDX), groups: [{ start: 0, count: 3, materialIndex: 0 }] }],
  instances: [{ defId: 'd1', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }],
  materials: [{ name: 'Madeira', color: [0.627451, 0.321569, 0.176471], opacity: 1, category: 'wood' }],
  textures: [],
  warnings: [],
  stats: { vertices: 3, triangles: 1, definitions: 1, instances: 1, textures: 0, sourceBytes: 0, ms: 0 },
};

/** Modelo que o leitor de SKP devolve: textura embutida, UVs e duas instâncias (uma deslocada). */
const MODELO_SKP: FurnitureImportedModel = {
  name: 'tri-skp',
  sourceFileName: 'tri.skp',
  sourceFormat: 'skp',
  defs: [{ id: 'd1', name: 'tri', positions: POS, normals: new Float32Array(9), uvs: UV, indices: Uint32Array.from(IDX), groups: [{ start: 0, count: 3, materialIndex: 0 }] }],
  instances: [
    { defId: 'd1', name: 'a', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
    { defId: 'd1', name: 'b', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1] },
  ],
  materials: [{ name: 'Madeira', color: [0.627451, 0.321569, 0.176471], opacity: 1, category: 'wood', textureIndex: 0, sizeM: [0.5, 0.5] }],
  textures: [{ fileName: 'xadrez.png', mime: 'image/png', bytes: PNG, width: 2, height: 2 }],
  warnings: [],
  stats: { vertices: 3, triangles: 1, definitions: 1, instances: 2, textures: 1, sourceBytes: 0, ms: 0 },
};

/* ---------- pipeline leitor → asset → contrato ---------- */

function assetDe(model: FurnitureImportedModel, id: string): FurnitureAsset {
  return buildAssetFromModel(model, { name: model.name, factor: 1, materials: initialMaterialEdits(model) }, id);
}

function contratoDoBloco(asset: FurnitureAsset): ReturnType<typeof buildSceneContent> {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addFurnitureAsset', asset });
  s.exec({
    type: 'addFurniture',
    furniture: { id: 'f1', kind: 'furniture', assetId: asset.id, levelId: s.project.levels[0]!.id, x: 0, y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: 'f1' },
  });
  // Esta suíte prova as texturas EMBUTIDAS do bloco; as procedurais (B3.6) têm testes próprios.
  return buildSceneContent(s.project, null, { catalogo: null, base: '', procedurais: false });
}

/** UV do vértice na posição (0,0,0): prova que os UVs da malha chegam ao contrato sem inversão (convenção do asset). */
function uvDaOrigem(c: ReturnType<typeof buildSceneContent>): [number, number] {
  const e = c.entities.find((x) => x.id === 'f1')!;
  const { positions, uvs } = e.mesh!;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    if (positions[i] === 0 && positions[i + 1] === 0 && positions[i + 2] === 0) return [uvs![(i / 3) * 2]!, uvs![(i / 3) * 2 + 1]!];
  }
  throw new Error('vértice na origem não encontrado');
}

/** `uvOrigem` é o UV esperado do vértice na origem, já na convenção do asset (origem no canto superior esquerdo). */
function verificaBlocoTexturizado(c: ReturnType<typeof buildSceneContent>, asset: FurnitureAsset, corBase: string, uvOrigem: [number, number]): void {
  const e = c.entities.find((x) => x.id === 'f1')!;
  expect(e.mesh).not.toBeNull();
  expect(e.mesh!.vertexCount).toBe(3);
  expect(e.mesh!.indexCount).toBe(3);
  expect(e.mesh!.hash).toMatch(/^blake3:[0-9a-f]{64}$/);
  expect(e.mesh!.uvs).toHaveLength(6);
  // O contrato usa a mesma convenção do asset (origem no canto superior esquerdo): o leitor normalizou o V do formato.
  expect(uvDaOrigem(c)).toEqual(uvOrigem);
  expect(e.mesh!.groups).toHaveLength(1);
  const materialId = e.mesh!.groups[0]!.materialId!;
  expect(materialId === asset.materials[0]!.id || materialId.startsWith(`${asset.materials[0]!.id}#`)).toBe(true);
  // Cor base do asset é literal; a variante texturizada do contrato é branca (a textura traz a cor), como no 3D.
  expect(asset.materials[0]!.color).toBe(corBase);
  const m = c.materials.find((x) => x.id === materialId)!;
  expect(m.color).toBe('#ffffff');
  expect(m.uvSource).toBe('mesh');
  expect(m.textures).toEqual([{ slot: 'color', textureId: expect.stringMatching(/^bloco-[0-9a-f]{32}$/) }]);
  expect(m.textureMapping).toEqual({ scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true });
  expect(c.textures).toHaveLength(1);
  expect(c.textures[0]!.mime).toBe('image/png');
  expect(c.textures[0]!.uri).toMatch(/^bloco-[0-9a-f]{32}\.png$/);
}

describe('W9c — blocos importados: um por formato, com geometria, UV, cor e textura no contrato', () => {
  it('gltf (JSON com buffers e PNG em data URI)', async () => {
    const model = await readGltf({ name: 'caixa.gltf', bytes: enc(JSON.stringify(gltfJson())) }, undefined, emptyContext());
    expect(model.sourceFormat).toBe('gltf');
    const asset = assetDe(model, 'fa_gltf');
    // glTF já usa V para baixo: o V do arquivo (0,25) chega ao contrato como está.
    verificaBlocoTexturizado(contratoDoBloco(asset), asset, '#a0522d', [0, 0.25]);
  });

  it('glb (container binário com BIN e PNG no bufferView)', async () => {
    const model = await readGltf({ name: 'caixa.glb', bytes: glb() }, undefined, emptyContext());
    expect(model.sourceFormat).toBe('glb');
    const asset = assetDe(model, 'fa_glb');
    verificaBlocoTexturizado(contratoDoBloco(asset), asset, '#a0522d', [0, 0.25]);
  });

  it('obj (com .mtl e PNG vizinhos: UV do vt, cor do Kd e textura do map_Kd)', async () => {
    const model = await readObj({ name: 'caixa.obj', bytes: enc(OBJ) }, undefined, { files: FILES, baseDir: '' });
    expect(model.sourceFormat).toBe('obj');
    const asset = assetDe(model, 'fa_obj');
    // OBJ usa V para cima: o leitor normaliza (1 − 0,25 = 0,75) para a convenção do asset.
    verificaBlocoTexturizado(contratoDoBloco(asset), asset, '#a0522d', [0, 0.75]);
  });

  it('dae (COLLADA com imagem vizinha: UV do TEXCOORD e textura do sampler)', async () => {
    const model = await readDae({ name: 'caixa.dae', bytes: enc(DAE) }, undefined, { files: FILES, baseDir: '' });
    expect(model.sourceFormat).toBe('dae');
    const asset = assetDe(model, 'fa_dae');
    // Efeito só com textura não informa cor média: o leitor usa o padrão 0,8 (CCC). COLLADA usa V para cima (1 − 0,25).
    verificaBlocoTexturizado(contratoDoBloco(asset), asset, '#cccccc', [0, 0.75]);
  });

  it('zip (modelo + texturas vizinhas: escolhe o OBJ e resolve o MTL/PNG de dentro do pacote)', async () => {
    const bytes = zipSync({ 'caixa.obj': enc(OBJ), 'caixa.mtl': enc(MTL), 'xadrez.png': PNG });
    const model = await readZip({ name: 'caixa.zip', bytes }, undefined);
    expect(model.sourceFormat).toBe('zip');
    const asset = assetDe(model, 'fa_zip');
    // O ZIP herda do OBJ interno: o V já normalizado pelo leitor interno chega ao contrato.
    verificaBlocoTexturizado(contratoDoBloco(asset), asset, '#a0522d', [0, 0.75]);
  });

  it('fbx (modelo do leitor: sem textura embutida, mas com UV, cor e grupo)', () => {
    const asset = assetDe(MODELO_FBX, 'fa_fbx');
    const c = contratoDoBloco(asset);
    const e = c.entities.find((x) => x.id === 'f1')!;
    expect(e.mesh!.vertexCount).toBe(3);
    expect(e.mesh!.uvs).toHaveLength(6);
    // Modelo como o leitor deve devolvê-lo (convenção do asset): o V chega ao contrato sem inversão. O `fbx.ts` atual
    // ainda copia o V do three sem inverter — pendência registrada em `docs/render/UV-CONVENCAO.md`.
    expect(uvDaOrigem(c)).toEqual([0, 0.25]);
    expect(c.materials.find((m) => m.id === asset.materials[0]!.id)!.color).toBe('#a0522d');
    expect(c.textures).toHaveLength(0);
    expect(e.mesh!.groups[0]!.materialId).toBe(asset.materials[0]!.id);
  });

  it('skp (modelo do leitor: textura embutida, UVs e duas instâncias com a mesma malha)', () => {
    const asset = assetDe(MODELO_SKP, 'fa_skp');
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addFurnitureAsset', asset });
    s.exec({
      type: 'addFurniture',
      furniture: { id: 'f1', kind: 'furniture', assetId: asset.id, levelId: s.project.levels[0]!.id, x: 0, y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: 'f1' },
    });
    const c = buildSceneContent(s.project, null, { catalogo: null, base: '', procedurais: false });
    const [a, b] = [c.entities.find((x) => x.id === 'f1#0')!, c.entities.find((x) => x.id === 'f1#1')!];
    expect(a.mesh!.hash).toBe(b.mesh!.hash);
    expect(a.mesh!.uvs).toHaveLength(6);
    expect(a.transform[12]).not.toBe(b.transform[12]);
    expect(c.textures).toHaveLength(1);
    const m = c.materials.find((x) => x.id === a.mesh!.groups[0]!.materialId!)!;
    expect(m.uvSource).toBe('mesh');
    expect(m.textures).toEqual([{ slot: 'color', textureId: c.textures[0]!.id }]);
  });
});
