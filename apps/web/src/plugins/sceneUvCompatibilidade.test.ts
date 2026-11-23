/**
 * W9f2 — compatibilidade dos assets antigos com a convenção única de UV/V (W9f).
 *
 * Asset NOVO (campo `uvConvention: 'top-left'`) usa a convenção do contrato e não inverte nada. Asset LEGADO (sem o
 * campo, importado antes da W9f) guarda o V cru do leitor: a exportação aplica `v' = 1 − v` e o 3D decodifica a imagem
 * com `imageOrientation: 'flipY'`, reproduzindo pixel a pixel o comportamento antigo. Usa o mesmo PNG 2×2 assimétrico
 * de `sceneUvBlocos.test.ts` (fixture `uvBlocosFixture.ts`).
 */
import { describe, expect, it } from 'vitest';
import { emptyContext } from '@hestia/io/src/furniture/fmtCommon.ts';
import { readGltf } from '@hestia/io/src/furniture/gltf.ts';
import { readObj } from '@hestia/io/src/furniture/obj.ts';
import {
  ProjectStore,
  buildFurnitureAsset,
  createEmptyProject,
  furnitureDefArrays,
  migrateProject,
  type FurnitureAsset,
  type FurnitureImportInput,
} from '@hestia/model';
import { orientacaoDaTextura, texturaDoMovel, liberarTexturasDeMoveis } from '@hestia/render/src/model3d/furnitureTexturas.ts';
import { buildAssetFromModel, initialMaterialEdits } from '../editor/furniture/importModel.ts';
import { buildSceneContent } from './sceneExport.ts';
import { AZUL, BRANCO, LADO, PNG, VERDE, VERMELHO, amostra3d, amostraContrato, type Pixel } from './uvBlocosFixture.ts';

const enc = (s: string) => new TextEncoder().encode(s);

/* ---------- quad com o PNG 2×2 assimétrico ---------- */

const POS = new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]);
const NOR = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
const IDX = new Uint32Array([0, 1, 2, 0, 2, 3]);

/** UV do ARQUIVO no OBJ: `vt` com V para cima (canto superior esquerdo da imagem = (0,1)). */
const UV_ARQUIVO_OBJ = [0, 1, 1, 1, 1, 0, 0, 0];
/** UV na convenção do ASSET/contrato (topo-esquerda), literal: o mesmo quad, V para baixo. */
const UV_CONTRATO = [0, 0, 1, 0, 1, 1, 0, 1];
/** Cor esperada de cada vértice do quad, na ordem de `UV_CONTRATO`. */
const CORES_DO_QUAD: Pixel[] = [VERMELHO, VERDE, BRANCO, AZUL];

function entrada(uvs: readonly number[], sourceFormat: 'obj' | 'glb' = 'obj'): FurnitureImportInput {
  return {
    name: 'quad',
    sourceFileName: sourceFormat === 'obj' ? 'quad.obj' : 'quad.glb',
    sourceFormat,
    recenter: false,
    defs: [{ id: 'd1', name: 'quad', positions: POS, normals: NOR, uvs: Float32Array.from(uvs), indices: IDX, groups: [{ start: 0, count: 6, materialIndex: 0 }] }],
    materials: [{ name: 'Madeira', color: [0.627451, 0.321569, 0.176471], opacity: 1, category: 'wood', textureIndex: 0, sizeM: [0.5, 0.5] }],
    textures: [{ fileName: 'xadrez.png', mime: 'image/png', bytes: PNG, width: LADO, height: LADO }],
  };
}

/** Asset NOVO: passa pelo caminho de importação, que grava `uvConvention: 'top-left'`. */
function novoDe(uvs: readonly number[], id = 'fa_novo', sourceFormat: 'obj' | 'glb' = 'obj'): FurnitureAsset {
  return buildFurnitureAsset(entrada(uvs, sourceFormat), id);
}

/** Asset LEGADO: o mesmo asset sem o marcador, como um projeto salvo antes da W9f (V cru do leitor). */
function legadoDe(uvs: readonly number[], id = 'fa_legado'): FurnitureAsset {
  const a = buildFurnitureAsset(entrada(uvs, 'obj'), id);
  delete a.uvConvention;
  return a;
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

function uvsExportadas(asset: FurnitureAsset): number[] {
  const c = contratoDoBloco(asset);
  const e = c.entities.find((x) => x.id === 'f1')!;
  expect(e.mesh!.uvs).toBeDefined();
  return Array.from(e.mesh!.uvs!);
}

/* ---------- geometria de arquivo (GLB) ---------- */

function glb(): Uint8Array {
  const bin = new Uint8Array(140);
  bin.set(new Uint8Array(POS.buffer), 0);
  bin.set(new Uint8Array(NOR.buffer), 48);
  bin.set(new Uint8Array(Float32Array.from(UV_CONTRATO).buffer), 96);
  bin.set(new Uint8Array(Uint16Array.from([0, 1, 2, 0, 2, 3]).buffer), 128);
  const json = {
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
    buffers: [{ byteLength: bin.length }],
    materials: [{ name: 'Madeira', pbrMetallicRoughness: { baseColorFactor: [0.627451, 0.321569, 0.176471, 1], metallicFactor: 0, roughnessFactor: 0.6 } }],
  };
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

const OBJ = `o quad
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

describe('W9f2 — assets antigos continuam com o comportamento antigo (pixel a pixel)', () => {
  it('(a) asset LEGADO de OBJ: exportação aplica v\' = 1 − v e o 3D espelha o bitmap, como antes da W9f', () => {
    const legado = legadoDe(UV_ARQUIVO_OBJ);
    expect(legado.uvConvention).toBeUndefined();
    // O asset guarda o V cru do leitor (base-esquerda).
    expect(Array.from(furnitureDefArrays(legado.defs[0]!).uvs)).toEqual(UV_ARQUIVO_OBJ);
    // Exportação antiga: v' = 1 − v, literal.
    const exportadas = uvsExportadas(legado);
    expect(exportadas).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
    expect(exportadas).toEqual(UV_CONTRATO);
    expect(exportadas).not.toEqual(UV_ARQUIVO_OBJ);
    // Os dois lados (contrato exportado e 3D com bitmap espelhado) dão as MESMAS cores de antes da W9f.
    for (let k = 0; k < 4; k++) {
      expect(amostraContrato(exportadas[k * 2]!, exportadas[k * 2 + 1]!)).toEqual(CORES_DO_QUAD[k]);
      expect(amostra3d(UV_ARQUIVO_OBJ[k * 2]!, UV_ARQUIVO_OBJ[k * 2 + 1]!, true)).toEqual(CORES_DO_QUAD[k]);
    }
    expect(amostra3d(UV_ARQUIVO_OBJ[0]!, UV_ARQUIVO_OBJ[1]!, true)).toEqual(VERMELHO);
  });

  it('(b) asset NOVO de OBJ: o leitor normaliza o V e a exportação não inverte', async () => {
    const model = await readObj({ name: 'quad.obj', bytes: enc(OBJ) }, undefined, { files: new Map(), baseDir: '' });
    expect(model.sourceFormat).toBe('obj');
    const novo = buildAssetFromModel(model, { name: 'quad', factor: 1, materials: initialMaterialEdits(model) }, 'fa_obj_novo');
    expect(novo.uvConvention).toBe('top-left');
    expect(Array.from(furnitureDefArrays(novo.defs[0]!).uvs)).toEqual(UV_CONTRATO);
    expect(uvsExportadas(novo)).toEqual(UV_CONTRATO);
    for (let k = 0; k < 4; k++) expect(amostra3d(UV_CONTRATO[k * 2]!, UV_CONTRATO[k * 2 + 1]!)).toEqual(CORES_DO_QUAD[k]);
  });

  it('(c) asset NOVO de GLB: TEXCOORD_0 já é topo-esquerda, sem inversão nenhuma', async () => {
    const model = await readGltf({ name: 'quad.glb', bytes: glb() }, undefined, emptyContext());
    expect(model.sourceFormat).toBe('glb');
    const novo = buildAssetFromModel(model, { name: 'quad', factor: 1, materials: initialMaterialEdits(model) }, 'fa_glb_novo');
    expect(novo.uvConvention).toBe('top-left');
    expect(Array.from(furnitureDefArrays(novo.defs[0]!).uvs)).toEqual(UV_CONTRATO);
    expect(uvsExportadas(novo)).toEqual(UV_CONTRATO);
    expect(amostra3d(0, 0)).toEqual(VERMELHO);
    expect(amostra3d(1, 1)).toEqual(BRANCO);
  });
});

describe('W9f2 — persistência, cópia e cache de texturas', () => {
  it('(d) o cache separa a mesma imagem (mesmo sha256) em duas texturas, uma por orientação', async () => {
    const legado = legadoDe(UV_ARQUIVO_OBJ, 'fa_leg');
    const novo = novoDe(UV_CONTRATO, 'fa_novo');
    expect(legado.textures[0]!.sha256).toBe(novo.textures[0]!.sha256);

    const chamadas: Array<{ imageOrientation?: string }> = [];
    const original = globalThis.createImageBitmap;
    globalThis.createImageBitmap = (async (_b: ImageBitmapSource, opcoes?: ImageBitmapOptions) => {
      chamadas.push({ ...(opcoes?.imageOrientation ? { imageOrientation: opcoes.imageOrientation } : {}) });
      return { width: LADO, height: LADO } as ImageBitmap;
    }) as typeof createImageBitmap;
    try {
      const tLegado = texturaDoMovel(legado.textures[0]!, undefined, orientacaoDaTextura(legado.uvConvention));
      const tNovo = texturaDoMovel(novo.textures[0]!, undefined, orientacaoDaTextura(novo.uvConvention));
      expect(tLegado).not.toBeNull();
      expect(tNovo).not.toBeNull();
      // Duas texturas distintas para o MESMO sha256, porque a orientação entra na chave.
      expect(tLegado).not.toBe(tNovo);
      expect(chamadas).toEqual([{ imageOrientation: 'flipY' }, {}]);
      // Repetir devolve o mesmo objeto de cada orientação (sem decodificar de novo).
      expect(texturaDoMovel(legado.textures[0]!, undefined, 'legado')).toBe(tLegado);
      expect(texturaDoMovel(novo.textures[0]!, undefined, 'top-left')).toBe(tNovo);
      expect(chamadas).toHaveLength(2);

      let descartes = 0;
      tLegado!.addEventListener('dispose', () => (descartes += 1));
      tNovo!.addEventListener('dispose', () => (descartes += 1));
      liberarTexturasDeMoveis();
      expect(descartes).toBe(2);
      // Cache limpo: a próxima chamada cria outra textura.
      expect(texturaDoMovel(novo.textures[0]!, undefined, 'top-left')).not.toBe(tNovo);
    } finally {
      globalThis.createImageBitmap = original;
      liberarTexturasDeMoveis();
    }
  });

  it('(e) serializar/ler preserva uvConvention e projeto antigo sem o campo abre sem erro', () => {
    const novo = novoDe(UV_CONTRATO, 'fa_novo_p');
    const volta = JSON.parse(JSON.stringify(novo)) as FurnitureAsset;
    expect(volta.uvConvention).toBe('top-left');

    const antigo = legadoDe(UV_ARQUIVO_OBJ, 'fa_legado_p');
    const texto = JSON.stringify(antigo);
    expect((JSON.parse(texto) as FurnitureAsset).uvConvention).toBeUndefined();

    // Projeto antigo inteiro (asset sem o campo) passa pelo migrateProject sem erro e continua legado.
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addFurnitureAsset', asset: antigo });
    const reaberto = migrateProject(JSON.parse(JSON.stringify(s.project, null, 1)));
    expect(reaberto.furniture?.assets.fa_legado_p?.uvConvention).toBeUndefined();

    // Projeto novo: o marcador volta do JSON.
    const s2 = new ProjectStore(createEmptyProject());
    s2.exec({ type: 'addFurnitureAsset', asset: novo });
    const reaberto2 = migrateProject(JSON.parse(JSON.stringify(s2.project, null, 1)));
    expect(reaberto2.furniture?.assets.fa_novo_p?.uvConvention).toBe('top-left');
  });

  it('(f) clonar o asset preserva o marcador (duplicação/cópia estrutural)', () => {
    const novo = novoDe(UV_CONTRATO, 'fa_origem');
    expect(structuredClone(novo).uvConvention).toBe('top-left');
    const legado = legadoDe(UV_ARQUIVO_OBJ, 'fa_origem_leg');
    expect(structuredClone(legado).uvConvention).toBeUndefined();
  });
});
