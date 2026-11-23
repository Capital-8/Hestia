/**
 * W9f — convenção única de UV/V dos blocos (`docs/render/UV-CONVENCAO.md`).
 *
 * PNG 2×2 ASSIMÉTRICO (topo-esquerdo vermelho, topo-direito verde, base-esquerda azul, base-direita branco) e um quad,
 * um caso por formato. O UV do ARQUIVO que aponta o canto superior esquerdo da imagem tem de chegar ao `FurnitureAsset`
 * e ao `SceneContent` amostrando VERMELHO — tanto pela regra do contrato (origem no canto superior esquerdo, como o PNG)
 * quanto pela regra do 3D (three.js: bitmap como veio + `texture.flipY = false`). Assimétrico porque com uma imagem
 * simétrica o espelho vertical passaria despercebido.
 *
 * glTF/GLB/OBJ/DAE/ZIP passam pelos leitores reais de `@hestia/io`; SKP usa o `ImportedModel` que o leitor devolve (não
 * há fixture autoral viável para o binário do .skp — ver W9-COBERTURA). FBX fica de fora: o leitor não extrai textura
 * embutida e o ajuste de V dele é pendência de outro agente.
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
import { ProjectStore, createEmptyProject, furnitureDefArrays, type FurnitureAsset } from '@hestia/model';
import { buildAssetFromModel, initialMaterialEdits } from '../editor/furniture/importModel.ts';
import { buildSceneContent } from './sceneExport.ts';

/* ---------- PNG 2×2 assimétrico (autorais) ---------- */

type Pixel = [number, number, number];

const VERMELHO: Pixel = [255, 0, 0];
const VERDE: Pixel = [0, 255, 0];
const AZUL: Pixel = [0, 0, 255];
const BRANCO: Pixel = [255, 255, 255];

/** Lado do PNG de prova e as linhas na ordem do arquivo: linha 0 = topo, coluna 0 = esquerda. */
const LADO = 2;
const LINHAS: Pixel[][] = [
  [VERMELHO, VERDE],
  [AZUL, BRANCO],
];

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

/** PNG RGBA 8 bits com as linhas de `LINHAS` (filtro 0 em cada linha). */
function pngAssimetrico(): Uint8Array {
  const linhas = LINHAS.map((linha) => [0, ...linha.flatMap((p) => [...p, 255])]).flat();
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, LADO);
  v.setUint32(4, LADO);
  ihdr[8] = 8; // bits por canal
  ihdr[9] = 6; // RGBA
  const partes = [
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Uint8Array.from(linhas))),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of partes) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const PNG = pngAssimetrico();
const enc = (s: string) => new TextEncoder().encode(s);
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

/* ---------- amostragem com as duas regras ---------- */

/** Amostra o PNG pela regra do CONTRATO: origem no canto superior esquerdo (v cresce para baixo), como o PNG. */
function amostraContrato(u: number, v: number): Pixel {
  const texel = (t: number): number => Math.min(LADO - 1, Math.max(0, Math.floor(t * LADO)));
  return LINHAS[texel(v)]![texel(u)]!;
}

/**
 * Amostra como o three.js no 3D. O PNG chega por `createImageBitmap` e, para `ImageBitmap`, o `texture.flipY` do three
 * NÃO tem efeito (documentado no `Texture.flipY`): a orientação é a do bitmap criado. O 3D cria o bitmap como veio
 * (sem `imageOrientation`), então a linha amostrada é `floor(v·H)`, a mesma do contrato. `flipY = true` modela o
 * `imageOrientation: 'flipY'` que existia antes desta ficha: a base do PNG iria para `v = 0` (o espelho).
 */
function amostra3d(u: number, v: number, flipY = false): Pixel {
  const texel = (t: number): number => Math.min(LADO - 1, Math.max(0, Math.floor(t * LADO)));
  const linha = flipY ? LADO - 1 - texel(v) : texel(v);
  return LINHAS[linha]![texel(u)]!;
}

/**
 * UV do quad na convenção do ASSET/contrato (vértices: superior-esquerdo, superior-direito, inferior-direito,
 * inferior-esquerdo). Valores literais.
 */
const UV_CONTRATO = [0, 0, 1, 0, 1, 1, 0, 1];
/** O mesmo quad escrito no V de cada formato: glTF/SKP já é topo-esquerda; OBJ/DAE usam V para cima (v' = 1 − v). */
const UV_GLTF = UV_CONTRATO;
/** Cor esperada de cada vértice do quad, na ordem de `UV_CONTRATO`. */
const CORES_DO_QUAD: Pixel[] = [VERMELHO, VERDE, BRANCO, AZUL];

/* ---------- geometria do quad (Y para cima, como glTF/OBJ/DAE) ---------- */

const POS = new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]);
const NOR = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
const IDX = new Uint16Array([0, 1, 2, 0, 2, 3]);

/* ---------- glTF / GLB ---------- */

function gltfJson(comTextura = true): Record<string, unknown> {
  const bin = new Uint8Array(140);
  bin.set(new Uint8Array(POS.buffer), 0);
  bin.set(new Uint8Array(NOR.buffer), 48);
  bin.set(new Uint8Array(Float32Array.from(UV_GLTF).buffer), 96);
  bin.set(new Uint8Array(IDX.buffer), 128);
  return {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'quad' }],
    meshes: [{ name: 'quad', primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 4, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 6, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 48 },
      { buffer: 0, byteOffset: 48, byteLength: 48 },
      { buffer: 0, byteOffset: 96, byteLength: 32 },
      { buffer: 0, byteOffset: 128, byteLength: 12 },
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

/** GLB: o mesmo conteúdo, com os buffers e a imagem no bloco BIN. */
function glb(): Uint8Array {
  const json = gltfJson() as Record<string, unknown> & { buffers: unknown[]; bufferViews: Array<Record<string, number>>; images: Array<Record<string, unknown>> };
  const bin = new Uint8Array(140 + PNG.length);
  bin.set(new Uint8Array(POS.buffer), 0);
  bin.set(new Uint8Array(NOR.buffer), 48);
  bin.set(new Uint8Array(Float32Array.from(UV_GLTF).buffer), 96);
  bin.set(new Uint8Array(IDX.buffer), 128);
  bin.set(PNG, 140);
  json.bufferViews.push({ buffer: 0, byteOffset: 140, byteLength: PNG.length });
  json.images = [{ name: 'xadrez', bufferView: 4, mimeType: 'image/png' }];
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

/* ---------- OBJ / MTL / ZIP ---------- */

/** OBJ com `vt` em V para cima: o canto superior esquerdo da imagem é (0,1); o leitor normaliza para (0,0). */
const OBJ = `mtllib quad.mtl
o quad
v 0 0 0
v 1 0 0
v 1 0 1
v 0 0 1
vt 0 1
vt 1 1
vt 1 0
vt 0 0
usemtl madeira
f 1/1 2/2 3/3
f 1/1 3/3 4/4
`;
const MTL = `newmtl madeira
Kd 0.627451 0.321569 0.176471
d 1
map_Kd xadrez.png
`;

const ARQUIVOS = new Map<string, Uint8Array>([
  ['quad.mtl', enc(MTL)],
  ['xadrez.png', PNG],
]);

/* ---------- COLLADA ---------- */

/** COLLADA com `TEXCOORD` em V para cima: o canto superior esquerdo da imagem é (0,1); o leitor normaliza para (0,0). */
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
  <library_geometries><geometry id="g" name="quad"><mesh>
    <source id="pos"><float_array id="pos-a" count="12">0 0 0 1 0 0 1 0 1 0 0 1</float_array><technique_common><accessor source="#pos-a" count="4" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
    <source id="nor"><float_array id="nor-a" count="12">0 1 0 0 1 0 0 1 0 0 1 0</float_array><technique_common><accessor source="#nor-a" count="4" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
    <source id="uv"><float_array id="uv-a" count="8">0 1 1 1 1 0 0 0</float_array><technique_common><accessor source="#uv-a" count="4" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common></source>
    <vertices id="verts"><input semantic="POSITION" source="#pos"/><input semantic="NORMAL" source="#nor"/></vertices>
    <triangles count="2" material="m"><input semantic="VERTEX" source="#verts" offset="0"/><input semantic="TEXCOORD" source="#uv" offset="1" set="0"/><p>0 0 1 1 2 2 0 0 2 2 3 3</p></triangles>
  </mesh></geometry></library_geometries>
  <library_visual_scenes><visual_scene id="sc"><node id="n"><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="m" target="#mat"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#sc"/></scene>
</COLLADA>`;

/* ---------- SKP: o `ImportedModel` que o leitor devolve ---------- */

const MODELO_SKP: FurnitureImportedModel = {
  name: 'quad-skp',
  sourceFileName: 'quad.skp',
  sourceFormat: 'skp',
  defs: [{ id: 'd1', name: 'quad', positions: POS, normals: NOR, uvs: Float32Array.from(UV_GLTF), indices: Uint32Array.from(IDX), groups: [{ start: 0, count: 6, materialIndex: 0 }] }],
  instances: [{ defId: 'd1', name: 'a', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }],
  materials: [{ name: 'Madeira', color: [0.627451, 0.321569, 0.176471], opacity: 1, category: 'wood', textureIndex: 0, sizeM: [0.5, 0.5] }],
  textures: [{ fileName: 'xadrez.png', mime: 'image/png', bytes: PNG, width: LADO, height: LADO }],
  warnings: [],
  stats: { vertices: 4, triangles: 2, definitions: 1, instances: 1, textures: 1, sourceBytes: 0, ms: 0 },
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
  return buildSceneContent(s.project, null);
}

/**
 * Prova o caminho completo num formato: os UVs do asset e do contrato são exatamente `UV_CONTRATO` (literais) e os
 * quatro cantos do quad amostram vermelho/verde/branco/azul pelas duas regras (contrato e 3D).
 */
function provaQuad(asset: FurnitureAsset, rotulo: string): void {
  // 1) FurnitureAsset: o leitor normalizou o V do formato para a convenção do asset.
  expect({ formato: rotulo, uvs: Array.from(furnitureDefArrays(asset.defs[0]!).uvs) }).toEqual({ formato: rotulo, uvs: UV_CONTRATO });
  // 2) SceneContent: a exportação não inverte nada.
  const c = contratoDoBloco(asset);
  const e = c.entities.find((x) => x.id === 'f1')!;
  expect({ formato: rotulo, uvs: Array.from(e.mesh!.uvs!) }).toEqual({ formato: rotulo, uvs: UV_CONTRATO });
  expect(e.mesh!.groups).toHaveLength(1);
  const material = c.materials.find((m) => m.id === e.mesh!.groups[0]!.materialId!)!;
  expect(material.uvSource).toBe('mesh');
  // 3) Amostragem: cada canto do quad cai na cor certa do PNG 2×2, pelas duas regras.
  for (let k = 0; k < 4; k++) {
    const u = UV_CONTRATO[k * 2]!;
    const v = UV_CONTRATO[k * 2 + 1]!;
    expect({ formato: rotulo, canto: k, cor: amostraContrato(u, v) }).toEqual({ formato: rotulo, canto: k, cor: CORES_DO_QUAD[k] });
    expect({ formato: rotulo, canto: k, cor: amostra3d(u, v) }).toEqual({ formato: rotulo, canto: k, cor: CORES_DO_QUAD[k] });
  }
  // O canto superior esquerdo é o vermelho — a cor que a W9c via perdida (espelhada para o azul).
  expect({ formato: rotulo, cor: amostraContrato(UV_CONTRATO[0]!, UV_CONTRATO[1]!) }).toEqual({ formato: rotulo, cor: VERMELHO });
  expect({ formato: rotulo, cor: amostra3d(UV_CONTRATO[0]!, UV_CONTRATO[1]!) }).toEqual({ formato: rotulo, cor: VERMELHO });
}

describe('W9f — convenção única de UV/V: PNG 2×2 assimétrico amostrado igual no asset, no contrato e no 3D', () => {
  it('o auxiliar do 3D só diverge do contrato quando o bitmap é criado espelhado (imageOrientation flipY)', () => {
    // v = 0 no contrato é o topo (vermelho); com o bitmap espelhado seria a base (azul) — é o defeito que o teste pega.
    expect(amostraContrato(0, 0)).toEqual(VERMELHO);
    expect(amostra3d(0, 0)).toEqual(VERMELHO);
    expect(amostra3d(0, 0, true)).toEqual(AZUL);
    expect(amostraContrato(1, 1)).toEqual(BRANCO);
    expect(amostra3d(1, 1)).toEqual(BRANCO);
    expect(amostra3d(1, 1, true)).toEqual(VERDE);
  });

  it('gltf: TEXCOORD_0 já é topo-esquerda (o leitor não inverte)', async () => {
    const model = await readGltf({ name: 'quad.gltf', bytes: enc(JSON.stringify(gltfJson())) }, undefined, emptyContext());
    expect(model.sourceFormat).toBe('gltf');
    provaQuad(assetDe(model, 'fa_gltf'), 'gltf');
  });

  it('glb: TEXCOORD_0 no BIN já é topo-esquerda (o leitor não inverte)', async () => {
    const model = await readGltf({ name: 'quad.glb', bytes: glb() }, undefined, emptyContext());
    expect(model.sourceFormat).toBe('glb');
    provaQuad(assetDe(model, 'fa_glb'), 'glb');
  });

  it('obj: vt com V para cima é normalizado pelo leitor (v 1 → 0)', async () => {
    const model = await readObj({ name: 'quad.obj', bytes: enc(OBJ) }, undefined, { files: ARQUIVOS, baseDir: '' });
    expect(model.sourceFormat).toBe('obj');
    provaQuad(assetDe(model, 'fa_obj'), 'obj');
  });

  it('dae: TEXCOORD com V para cima é normalizado pelo leitor (v 1 → 0)', async () => {
    const model = await readDae({ name: 'quad.dae', bytes: enc(DAE) }, undefined, { files: ARQUIVOS, baseDir: '' });
    expect(model.sourceFormat).toBe('dae');
    provaQuad(assetDe(model, 'fa_dae'), 'dae');
  });

  it('skp: o OpenSKP entrega V para baixo e o leitor copia sem inverter', () => {
    provaQuad(assetDe(MODELO_SKP, 'fa_skp'), 'skp');
  });

  it('zip com OBJ: herda a normalização do leitor interno', async () => {
    const bytes = zipSync({ 'quad.obj': enc(OBJ), 'quad.mtl': enc(MTL), 'xadrez.png': PNG });
    const model = await readZip({ name: 'quad.zip', bytes }, undefined);
    expect(model.sourceFormat).toBe('zip');
    provaQuad(assetDe(model, 'fa_zip_obj'), 'zip-obj');
  });

  it('zip com glTF: herda o V do glTF sem inverter duas vezes', async () => {
    const bytes = zipSync({ 'quad.gltf': enc(JSON.stringify(gltfJson())) });
    const model = await readZip({ name: 'quad-gl.zip', bytes }, undefined);
    expect(model.sourceFormat).toBe('zip');
    expect(model.warnings.some((w) => w.includes('quad.gltf'))).toBe(true);
    provaQuad(assetDe(model, 'fa_zip_gltf'), 'zip-gltf');
  });
});
