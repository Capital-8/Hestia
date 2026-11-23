/**
 * Testes do leitor de FBX (fixtures autorais geradas aqui mesmo: um FBX ASCII escrito a mao e um FBX binario montado
 * no teste). Cobrem textura difusa embutida, externa (vizinho do ZIP), ausente e invalida.
 */
import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { readFbx } from './fbx.ts';
import { readZip } from './zip.ts';
import { emptyContext, type FileMap, type ReaderContext } from './fmtCommon.ts';
import type { ImportedModel } from './types.ts';

/** PNG 2x2 (RGB 8 bits) autoral: vermelho, verde, azul e branco. 77 bytes; IHDR diz 2x2. */
const PNG_2X2_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP4z8DAAMIM/////w8AH+4F+7C4l8kAAAAASUVORK5CYII=';

const png2x2 = (): Uint8Array => {
  const bin = atob(PNG_2X2_BASE64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const b64 = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};

/** Zera o -0 para comparar posicoes com literais. */
const clean = (values: Float32Array): number[] => Array.from(values).map((v) => (Math.abs(v) < 1e-9 ? 0 : v));

interface FixtureOptions {
  /** 'embedded' (Content base64), 'external' (RelativeFilename), 'none', 'invalid' (conteudo que nao e imagem) ou
   *  'badbase64' (Content que nem e base64 valido). */
  texture?: 'embedded' | 'external' | 'none' | 'invalid' | 'badbase64';
  /** Quantidade de malhas; todas compartilham a MESMA imagem (um unico Video). */
  meshCount?: number;
  /** Nome do vizinho externo declarado no FBX. */
  externalPath?: string;
}

/**
 * FBX ASCII 7.4 minimo aceito pelo FBXLoader do three: uma malha triangular (3 vertices, 1 triangulo) em cm, uma
 * UV por canto (0,0)-(1,0)-(0,1) e um material "Madeira". Textura ligada por `DiffuseColor`.
 */
function asciiFbx(opts: FixtureOptions = {}): Uint8Array {
  const texture = opts.texture ?? 'embedded';
  const meshCount = opts.meshCount ?? 1;
  const externalPath = opts.externalPath ?? 'texturas/madeira.png';
  const L: string[] = [];
  const at = (depth: number, text: string): void => {
    L.push(`${'\t'.repeat(depth)}${text}`);
  };
  L.push('; FBX 7.4.0 project file');
  at(0, 'FBXHeaderExtension:  {');
  at(1, 'FBXHeaderVersion: 1003');
  at(1, 'FBXVersion: 7400');
  at(0, '}');
  at(0, 'GlobalSettings:  {');
  at(1, 'Version: 1000');
  at(1, 'Properties70:  {');
  at(2, 'P: "UnitScaleFactor", "Number", "", "double", 1');
  at(1, '}');
  at(0, '}');
  at(0, 'Objects:  {');
  const connections: string[] = [];
  for (let m = 0; m < meshCount; m += 1) {
    const geometryId = 1000 + m;
    const modelId = 2000 + m;
    const materialId = 3000 + m;
    at(1, `Geometry: ${geometryId}, "Geometry::peca${m}", "Mesh" {`);
    at(2, 'Vertices: *9 {');
    at(3, 'a: -50,-50,0,50,-50,0,0,50,0');
    at(2, '}');
    at(2, 'PolygonVertexIndex: *3 {');
    at(3, 'a: 0,1,-3');
    at(2, '}');
    at(2, 'LayerElementUV: 0 {');
    at(3, 'Version: 101');
    at(3, 'Name: "UVChannel_0"');
    at(3, 'MappingInformationType: "ByPolygonVertex"');
    at(3, 'ReferenceInformationType: "IndexToDirect"');
    at(3, 'UV: *6 {');
    at(4, 'a: 0,0,1,0,0,1');
    at(3, '}');
    at(3, 'UVIndex: *3 {');
    at(4, 'a: 0,1,2');
    at(3, '}');
    at(2, '}');
    at(2, 'LayerElementMaterial: 0 {');
    at(3, 'Version: 101');
    at(3, 'Name: ""');
    at(3, 'MappingInformationType: "AllSame"');
    at(3, 'ReferenceInformationType: "IndexToDirect"');
    at(3, 'Materials: *1 {');
    at(4, 'a: 0');
    at(3, '}');
    at(2, '}');
    at(1, '}');
    at(1, `Model: ${modelId}, "Model::peca${m}", "Mesh" {`);
    at(2, 'Version: 232');
    at(1, '}');
    at(1, `Material: ${materialId}, "Material::${meshCount > 1 ? `Madeira${m}` : 'Madeira'}", "" {`);
    at(2, 'Version: 102');
    at(2, 'ShadingModel: "phong"');
    at(2, 'Properties70:  {');
    at(3, 'P: "DiffuseColor", "Color", "", "A",0.2,0.4,0.6');
    at(2, '}');
    at(1, '}');
    connections.push(`\tC: "OO", ${modelId}, 0`);
    connections.push(`\tC: "OO", ${geometryId}, ${modelId}`);
    connections.push(`\tC: "OO", ${materialId}, ${modelId}`);
    if (texture !== 'none') {
      const textureId = 4000 + m;
      at(1, `Texture: ${textureId}, "Texture::difusa${m}", "" {`);
      at(2, 'Version: 202');
      at(2, `FileName: "${externalPath}"`);
      at(2, `RelativeFilename: "${externalPath}"`);
      at(2, 'Properties70:  {');
      at(3, 'P: "Scaling", "Vector3D", "Vector", "",1,1,1');
      at(3, 'P: "Translation", "Vector3D", "Vector", "",0,0,0');
      at(2, '}');
      at(1, '}');
      connections.push(`\tC: "OP", ${textureId}, ${materialId}, "DiffuseColor"`);
      connections.push(`\tC: "OO", 5000, ${textureId}`); // o mesmo Video para todas as texturas
    }
  }
  if (texture !== 'none') {
    const content = texture === 'invalid' ? b64(enc('isto nao e uma imagem')) : texture === 'badbase64' ? '%%%nao-e-base64%%%' : PNG_2X2_BASE64;
    at(1, 'Video: 5000, "Video::difusa", "Clip" {');
    at(2, 'Type: "Clip"');
    at(2, 'UseMipMap: 0');
    at(2, `Filename: "${externalPath}"`);
    at(2, `RelativeFilename: "${externalPath}"`);
    if (texture !== 'external') at(2, `Content: "${content}"`);
    at(1, '}');
  }
  at(0, '}');
  at(0, 'Connections:  {');
  for (const line of connections) L.push(line);
  at(0, '}');
  at(0, 'Takes:  {');
  at(1, 'Current: ""');
  at(0, '}');
  return enc(`${L.join('\n')}\n`);
}

// ---------------------------------------------------------------- FBX binario

type BProp =
  | { t: 'S'; v: string }
  | { t: 'L'; v: number }
  | { t: 'I'; v: number }
  | { t: 'D'; v: number }
  | { t: 'R'; v: Uint8Array }
  | { t: 'd'; v: number[] }
  | { t: 'i'; v: number[] };

interface BNode {
  name: string;
  props: BProp[];
  children: BNode[];
}

const S = (v: string): BProp => ({ t: 'S', v });
const L64 = (v: number): BProp => ({ t: 'L', v });
const I32 = (v: number): BProp => ({ t: 'I', v });
const F64 = (v: number): BProp => ({ t: 'D', v });
const RAW = (v: Uint8Array): BProp => ({ t: 'R', v });
const F64A = (v: number[]): BProp => ({ t: 'd', v });
const I32A = (v: number[]): BProp => ({ t: 'i', v });
const bnode = (name: string, props: BProp[] = [], children: BNode[] = []): BNode => ({ name, props, children });

const u32 = (v: number): Uint8Array => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
};
const i64 = (v: number): Uint8Array => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, BigInt(v), true);
  return b;
};
const f64 = (v: number): Uint8Array => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v, true);
  return b;
};
const concat = (parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

function encodeProp(prop: BProp): Uint8Array {
  switch (prop.t) {
    case 'S': {
      const bytes = enc(prop.v);
      return concat([enc('S'), u32(bytes.length), bytes]);
    }
    case 'L':
      return concat([enc('L'), i64(prop.v)]);
    case 'I':
      return concat([enc('I'), u32(prop.v)]);
    case 'D':
      return concat([enc('D'), f64(prop.v)]);
    case 'R':
      return concat([enc('R'), u32(prop.v.length), prop.v]);
    case 'd': {
      const data = new Uint8Array(prop.v.length * 8);
      prop.v.forEach((x, i) => new DataView(data.buffer).setFloat64(i * 8, x, true));
      return concat([enc('d'), u32(prop.v.length), u32(0), u32(0), data]);
    }
    case 'i': {
      const data = new Uint8Array(prop.v.length * 4);
      prop.v.forEach((x, i) => new DataView(data.buffer).setInt32(i * 4, x, true));
      return concat([enc('i'), u32(prop.v.length), u32(0), u32(0), data]);
    }
  }
}

const propsBytes = (node: BNode): Uint8Array => concat(node.props.map(encodeProp));

/** Tamanho total do registro (cabecalho + propriedades + filhos + registro nulo). */
const nodeSize = (node: BNode): number =>
  13 + enc(node.name).length + propsBytes(node).length + node.children.reduce((sum, child) => sum + nodeSize(child), 0) + (node.children.length > 0 ? 13 : 0);

/** Escreve os nos em sequencia (versao < 7500: offsets de 32 bits e registro nulo de 13 bytes). */
function writeNodes(nodes: BNode[], start: number, out: Uint8Array): number {
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let off = start;
  for (const node of nodes) {
    const size = nodeSize(node);
    const name = enc(node.name);
    const props = propsBytes(node);
    view.setUint32(off, off + size, true);
    view.setUint32(off + 4, node.props.length, true);
    view.setUint32(off + 8, props.length, true);
    out[off + 12] = name.length;
    out.set(name, off + 13);
    out.set(props, off + 13 + name.length);
    let cursor = writeNodes(node.children, off + 13 + name.length + props.length, out);
    if (node.children.length > 0) cursor += 13; // registro nulo (os bytes ja sao zero)
    off += size;
    if (cursor !== off) throw new Error('fixture binaria inconsistente');
  }
  return off;
}

/** FBX binario 7.4 com uma malha triangular e (ou nao) PNG 2x2 embutido em `Video.Content`. */
function binaryFbx(withTexture = true): Uint8Array {
  const png = png2x2();
  const geometry = bnode('Geometry', [L64(1000), S('Geometry::peca'), S('Mesh')], [
    bnode('Vertices', [F64A([-50, -50, 0, 50, -50, 0, 0, 50, 0])]),
    bnode('PolygonVertexIndex', [I32A([0, 1, -3])]),
    bnode('LayerElementUV', [I32(0)], [
      bnode('Version', [I32(101)]),
      bnode('Name', [S('UVChannel_0')]),
      bnode('MappingInformationType', [S('ByPolygonVertex')]),
      bnode('ReferenceInformationType', [S('IndexToDirect')]),
      bnode('UV', [F64A([0, 0, 1, 0, 0, 1])]),
      bnode('UVIndex', [I32A([0, 1, 2])]),
    ]),
    bnode('LayerElementMaterial', [I32(0)], [
      bnode('Version', [I32(101)]),
      bnode('Name', [S('')]),
      bnode('MappingInformationType', [S('AllSame')]),
      bnode('ReferenceInformationType', [S('IndexToDirect')]),
      bnode('Materials', [I32A([0])]),
    ]),
  ]);
  const objects: BNode[] = [
    geometry,
    bnode('Model', [L64(2000), S('Model::peca'), S('Mesh')], [bnode('Version', [I32(232)])]),
    bnode('Material', [L64(3000), S('Material::Madeira'), S('')], [
      bnode('Version', [I32(102)]),
      bnode('ShadingModel', [S('phong')]),
      bnode('Properties70', [], [bnode('P', [S('DiffuseColor'), S('Color'), S(''), S('A'), F64(0.2), F64(0.4), F64(0.6)])]),
    ]),
  ];
  const connections: BNode[] = [
    bnode('C', [S('OO'), L64(2000), L64(0)]),
    bnode('C', [S('OO'), L64(1000), L64(2000)]),
    bnode('C', [S('OO'), L64(3000), L64(2000)]),
  ];
  if (withTexture) {
    objects.push(
      bnode('Texture', [L64(4000), S('Texture::difusa'), S('')], [
        bnode('Version', [I32(202)]),
        bnode('FileName', [S('tex.png')]),
        bnode('RelativeFilename', [S('tex.png')]),
      ]),
      bnode('Video', [L64(5000), S('Video::difusa'), S('Clip')], [
        bnode('Type', [S('Clip')]),
        bnode('Filename', [S('tex.png')]),
        bnode('RelativeFilename', [S('tex.png')]),
        bnode('Content', [RAW(png)]),
      ]),
    );
    connections.push(bnode('C', [S('OP'), L64(4000), L64(3000), S('DiffuseColor')]), bnode('C', [S('OO'), L64(5000), L64(4000)]));
  }
  const nodes: BNode[] = [
    bnode('FBXHeaderExtension', [], [bnode('FBXHeaderVersion', [I32(1003)]), bnode('FBXVersion', [I32(7400)])]),
    bnode('GlobalSettings', [], [
      bnode('Version', [I32(1000)]),
      bnode('Properties70', [], [bnode('P', [S('UnitScaleFactor'), S('Number'), S(''), S('double'), F64(1)])]),
    ]),
    bnode('Objects', [], objects),
    bnode('Connections', [], connections),
  ];
  // 200 bytes de rodape (o three para a leitura ao entrar no rodape do FBX).
  const total = 27 + nodes.reduce((sum, n) => sum + nodeSize(n), 0) + 200;
  const out = new Uint8Array(total);
  out.set(enc('Kaydara FBX Binary  \0'), 0);
  out[21] = 0x1a;
  out[22] = 0x00;
  new DataView(out.buffer).setUint32(23, 7400, true);
  writeNodes(nodes, 27, out);
  return out;
}

const read = (bytes: Uint8Array, ctx: ReaderContext = emptyContext()): Promise<ImportedModel> => readFbx({ name: 'peca.fbx', bytes }, undefined, ctx);

/** Textura esperada do PNG 2x2 (mesmos bytes, so o nome vem do arquivo). */
function expectPngTexture(model: ImportedModel, fileName: string): void {
  expect(model.textures).toHaveLength(1);
  const tex = model.textures[0]!;
  expect(tex.fileName).toBe(fileName);
  expect(tex.mime).toBe('image/png');
  expect(tex.bytes.length).toBe(77);
  // IHDR do PNG: largura 2 e altura 2 (bytes 16..23), lido do proprio arquivo
  expect(Array.from(tex.bytes.subarray(16, 24))).toEqual([0, 0, 0, 2, 0, 0, 0, 2]);
  expect(model.stats.textures).toBe(1);
}

describe('FBX: textura difusa vem para o asset', () => {
  it('ASCII com PNG 2x2 embutido: textura do material, UVs do formato e geometria em metros', async () => {
    const model = await read(asciiFbx({ texture: 'embedded' }));
    expect(model.defs).toHaveLength(1);
    expect(model.instances).toHaveLength(1);
    const def = model.defs[0]!;
    // FBX em cm (UnitScaleFactor 1) e Y para cima: (-50,-50,0) -> (-0,5; 0; -0,5) em Z para cima
    expect(clean(def.positions)).toEqual([-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 0, 0.5]);
    // UV do FBX (V para cima, origem embaixo-esquerda) normalizada no leitor para a convencao do asset: v' = 1 - v
    expect(clean(def.uvs)).toEqual([0, 1, 1, 1, 0, 0]);
    expect(Array.from(def.indices)).toEqual([0, 1, 2]);
    expect(model.materials).toHaveLength(1);
    expect(model.materials[0]!.name).toBe('Madeira');
    expect(model.materials[0]!.textureIndex).toBe(0);
    expectPngTexture(model, 'madeira.png'); // nome vem do RelativeFilename declarado no Video
    expect(model.warnings.some((w) => /texturas embutidas não são extraídas/.test(w))).toBe(false);
  });

  it('binário com Content cru: mesma textura, material pela conexão DiffuseColor', async () => {
    const model = await read(binaryFbx(true));
    expect(model.defs).toHaveLength(1);
    expect(clean(model.defs[0]!.uvs)).toEqual([0, 1, 1, 1, 0, 0]);
    // No binário o three nao remove o prefixo do attrName (comportamento atual do leitor)
    expect(model.materials).toHaveLength(1);
    expect(model.materials[0]!.name).toBe('Material::Madeira');
    expect(model.materials[0]!.textureIndex).toBe(0);
    expectPngTexture(model, 'tex.png');
  });

  it('FBX sem textura: fica só a cor, como antes', async () => {
    const model = await read(asciiFbx({ texture: 'none' }));
    expect(model.textures).toHaveLength(0);
    expect(model.materials[0]!.textureIndex).toBeUndefined();
    expect(model.materials[0]!.name).toBe('Madeira');
    expect(clean(model.defs[0]!.uvs)).toEqual([0, 1, 1, 1, 0, 0]);
    expect(model.stats.textures).toBe(0);
  });

  it('textura embutida inválida (não é PNG/JPEG): cor difusa + aviso, sem lançar', async () => {
    const model = await read(asciiFbx({ texture: 'invalid' }));
    expect(model.textures).toHaveLength(0);
    expect(model.materials[0]!.textureIndex).toBeUndefined();
    expect(model.materials[0]!.name).toBe('Madeira');
    expect(model.warnings.some((w) => /formato não suportado \(só PNG e JPEG\)/.test(w))).toBe(true);
  });

  it('textura embutida com base64 inválido: cor difusa + aviso, sem lançar', async () => {
    const model = await read(asciiFbx({ texture: 'badbase64' }));
    expect(model.textures).toHaveLength(0);
    expect(model.materials[0]!.textureIndex).toBeUndefined();
    expect(model.warnings.some((w) => /está corrompida/.test(w))).toBe(true);
  });

  it('textura externa vizinha no pacote: usa o arquivo do ZIP', async () => {
    const files: FileMap = new Map([
      ['modelo/texturas/madeira.png', png2x2()],
      ['modelo/peca.fbx', asciiFbx({ texture: 'external' })],
    ]);
    const ctx: ReaderContext = { files, baseDir: 'modelo/' };
    const model = await read(files.get('modelo/peca.fbx')!, ctx);
    expect(model.materials[0]!.textureIndex).toBe(0);
    expectPngTexture(model, 'madeira.png');
  });

  it('ZIP com o FBX e a textura vizinha: o leitor do ZIP entrega a textura', async () => {
    const zip = zipSync({
      'bloco/peca.fbx': asciiFbx({ texture: 'external' }),
      'bloco/texturas/madeira.png': png2x2(),
    });
    const model = await readZip({ name: 'bloco.zip', bytes: zip }, undefined);
    expect(model.sourceFormat).toBe('zip');
    expect(model.materials[0]!.textureIndex).toBe(0);
    expectPngTexture(model, 'madeira.png');
  });

  it('textura externa ausente: aviso e cor difusa', async () => {
    const model = await read(asciiFbx({ texture: 'external' }));
    expect(model.textures).toHaveLength(0);
    expect(model.materials[0]!.textureIndex).toBeUndefined();
    expect(model.warnings.some((w) => /não foi encontrada ao lado do FBX/.test(w))).toBe(true);
  });

  it('duas malhas com a mesma imagem: uma só textura no asset', async () => {
    const model = await read(asciiFbx({ texture: 'embedded', meshCount: 2 }));
    expect(model.defs).toHaveLength(2);
    expect(model.instances).toHaveLength(2);
    expect(model.materials).toHaveLength(2);
    expect(model.materials.map((m) => m.textureIndex)).toEqual([0, 0]);
    expectPngTexture(model, 'madeira.png');
  });

  it('determinístico: 3 execuções do mesmo FBX dão o mesmo resultado', async () => {
    const bytes = binaryFbx(true);
    const runs: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const model = await read(bytes);
      runs.push(
        JSON.stringify({
          pos: clean(model.defs[0]!.positions),
          uv: clean(model.defs[0]!.uvs),
          tex: model.textures.map((t) => [t.fileName, t.mime, t.bytes.length]),
          mats: model.materials.map((m) => [m.name, m.textureIndex ?? -1]),
        }),
      );
    }
    expect(runs[1]).toBe(runs[0]);
    expect(runs[2]).toBe(runs[0]);
  });
});
