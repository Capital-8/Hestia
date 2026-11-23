/** W9: blocos (móveis) no contrato de cena do render: uma malha por definição, uma entidade por instância, textura embutida. */
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ProjectStore, buildFurnitureAsset, createEmptyProject, mat4Det3, type Furniture, type FurnitureImportInput } from '@hestia/model';
import { buildSceneContent } from './sceneExport.ts';
import { hashProvisorioDeBloco, idTexturaDeBloco, nomeTexturaDeBloco } from './sceneBlocos.ts';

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

/** PNG 2×2 RGBA: vermelho/azul na linha de cima, azul/vermelho na de baixo. */
function png2x2(): Uint8Array {
  const vermelho = [255, 0, 0, 255];
  const azul = [0, 0, 255, 255];
  const linhas = [[0, ...vermelho, ...azul], [0, ...azul, ...vermelho]].flat();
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

/** Cubo de 1 m (24 vértices, 4 por face) com UV (0,0)(1,0)(1,1)(0,1) por face, em repetições da textura. */
function cubo(): FurnitureImportInput['defs'][number] {
  const faces: Array<{ n: number[]; q: number[][] }> = [
    { n: [0, 0, -1], q: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
    { n: [0, 0, 1], q: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
    { n: [0, -1, 0], q: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { n: [0, 1, 0], q: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
    { n: [-1, 0, 0], q: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
    { n: [1, 0, 0], q: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  faces.forEach((f, i) => {
    f.q.forEach((p, k) => {
      positions.push(...p);
      normals.push(...f.n);
      uvs.push(k === 0 || k === 3 ? 0 : 1, k === 0 || k === 1 ? 0 : 1);
    });
    indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  return {
    id: 'cubo',
    name: 'Cubo',
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    indices: Uint32Array.from(indices),
    groups: [{ start: 0, count: 36, materialIndex: 0 }],
  };
}

function entrada(extra: { semUv?: boolean; sizeM?: [number, number] } = {}): FurnitureImportInput {
  const def = cubo();
  if (extra.semUv) def.uvs = new Float32Array(0);
  return {
    name: 'Cubo',
    sourceFileName: 'cubo.glb',
    sourceFormat: 'glb',
    recenter: false,
    defs: [def],
    materials: [{ name: 'Madeira', color: [0.5, 0.25, 0.125], opacity: 1, category: 'wood', textureIndex: 0, sizeM: extra.sizeM ?? [0.5, 0.5], roughness: 0.6 }],
    textures: [{ fileName: 'x.png', mime: 'image/png', bytes: png2x2(), width: 2, height: 2 }],
  };
}

const inst = (id: string, extra: Partial<Furniture>): Omit<Furniture, 'order'> => ({
  id, kind: 'furniture', assetId: 'fa1', levelId: '', x: 0, y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: id, ...extra,
});

function projeto(input: FurnitureImportInput, ajusta?: (p: ReturnType<typeof createEmptyProject>) => void) {
  const p0 = createEmptyProject();
  const level = p0.levels[0]!.id;
  const store = new ProjectStore(p0);
  store.exec({ type: 'addFurnitureAsset', asset: buildFurnitureAsset(input, 'fa1') });
  store.exec({ type: 'addFurniture', furniture: inst('f1', { levelId: level, x: 1, y: 2, z: 0 }) });
  store.exec({ type: 'addFurniture', furniture: inst('f2', { levelId: level, x: 3, y: 0, z: 0.5, mirrored: true }) });
  const p = structuredClone(store.project);
  ajusta?.(p);
  return p;
}

/** `-0` → `0` para comparar matrizes com `toEqual`. */
const limpa = (m: number[]): number[] => m.map((v) => v + 0);

describe('blocos no contrato de cena (W9)', () => {
  it('cubo com PNG 2×2 e 2 instâncias: 1 malha com uvs, 2 entidades com transform literal, 1 textura, material com slot color', () => {
    const p = projeto(entrada());
    const c = buildSceneContent(p, null);
    const blocos = c.entities.filter((e) => e.kind === 'furniture');
    expect(blocos.map((e) => e.id)).toEqual(['f1', 'f2']);
    // uma malha só (mesmo hash e mesmo objeto), com 24 vértices e UVs com origem no canto superior esquerdo (v' = 1 − v)
    const [a, b] = [blocos[0]!.mesh!, blocos[1]!.mesh!];
    expect(a.hash).toMatch(/^blake3:[0-9a-f]{64}$/);
    expect(b.hash).toBe(a.hash);
    expect(a.vertexCount).toBe(24);
    expect(a.indexCount).toBe(36);
    expect(a.uvs).toHaveLength(48);
    expect(a.uvs!.slice(0, 8)).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
    expect(a.normals).toHaveLength(72);
    // transforms literais: f1 em (1,2,0); f2 espelhada em X, em (3,0,0,5)
    expect(limpa(blocos[0]!.transform)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 0, 1]);
    expect(limpa(blocos[1]!.transform)).toEqual([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0.5, 1]);
    expect(mat4Det3(blocos[0]!.transform)).toBe(1);
    expect(mat4Det3(blocos[1]!.transform)).toBe(-1); // o sidecar inverte o enrolamento (det < 0)
    // textura embutida
    const asset = p.furniture!.assets.fa1!;
    const tex = asset.textures[0]!;
    expect(c.textures).toHaveLength(1);
    const t = c.textures[0]!;
    expect(t.id).toBe(`bloco-${tex.sha256.slice(0, 32)}`);
    expect(t.uri).toBe(`bloco-${tex.sha256.slice(0, 32)}.png`);
    expect(t.hash).toBe(`sha256:${tex.sha256}`);
    expect(t.mime).toBe('image/png');
    expect(idTexturaDeBloco(tex)).toBe(t.id);
    expect(nomeTexturaDeBloco(tex)).toBe(t.uri);
    expect(hashProvisorioDeBloco(tex)).toBe(t.hash);
    // material com slot color, UV da malha, fator branco, escala física do sizeM
    const fm = asset.materials[0]!;
    const m = c.materials.find((x) => x.id === fm.id)!;
    expect(m.textures).toEqual([{ slot: 'color', textureId: t.id }]);
    expect(m.uvSource).toBe('mesh');
    expect(m.color).toBe('#ffffff');
    expect(m.textureMapping).toEqual({ scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true });
    expect(m.gloss).toBeCloseTo(0.4, 6);
    expect(a.groups).toEqual([{ start: 0, count: 36, materialId: fm.id }]);
  });

  it('o resolver do host troca o hash provisório pelo BLAKE3 e a uri gravados', () => {
    const p = projeto(entrada());
    const sha = p.furniture!.assets.fa1!.textures[0]!.sha256;
    const c = buildSceneContent(p, null, undefined, { resolver: (s) => (s === sha ? { uri: 'bloco-x.png', hash: 'blake3:' + 'ab'.repeat(32) } : undefined) });
    expect(c.textures[0]).toMatchObject({ uri: 'bloco-x.png', hash: 'blake3:' + 'ab'.repeat(32) });
  });

  it('useEmbeddedTexture:false não envia textura e mantém a cor do material', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.materials[0]!.useEmbeddedTexture = false;
    });
    const c = buildSceneContent(p, null);
    expect(c.textures).toEqual([]);
    const fm = p.furniture!.assets.fa1!.materials[0]!;
    const m = c.materials.find((x) => x.id === fm.id)!;
    expect(m.textures).toBeUndefined();
    expect(m.uvSource).toBeUndefined();
    expect(m.color).toBe(fm.color);
    expect(c.entities.filter((e) => e.kind === 'furniture')).toHaveLength(2);
  });

  it('textura ausente (índice inválido) cai na cor sem lançar', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.materials[0]!.textureIndex = 7;
    });
    const c = buildSceneContent(p, null);
    expect(c.textures).toEqual([]);
    const fm = p.furniture!.assets.fa1!.materials[0]!;
    expect(c.materials.find((x) => x.id === fm.id)!.color).toBe(fm.color);
  });

  it('blocos: false (plugins/web) não envia a textura embutida, só a geometria', () => {
    const c = buildSceneContent(projeto(entrada()), null, undefined, false);
    expect(c.textures).toEqual([]);
    expect(c.entities.filter((e) => e.kind === 'furniture').map((e) => e.mesh?.vertexCount)).toEqual([24, 24]);
  });

  it('definição sem UVs usa a variante só de cor (sem textura) e não exporta uvs', () => {
    const p = projeto(entrada({ semUv: true }));
    const c = buildSceneContent(p, null);
    const fm = p.furniture!.assets.fa1!.materials[0]!;
    const mesh = c.entities.find((e) => e.id === 'f1')!.mesh!;
    expect(mesh.uvs).toBeUndefined();
    expect(mesh.groups[0]!.materialId).toBe(`${fm.id}#nu`);
    const v = c.materials.find((x) => x.id === `${fm.id}#nu`)!;
    expect(v.textures).toBeUndefined();
    expect(v.color).toBe(fm.color);
  });

  it('bloco sem malha desenhável ou sem asset continua como entidade sem geometria', () => {
    const p = projeto(entrada(), (q) => {
      delete q.furniture!.assets.fa1;
    });
    const c = buildSceneContent(p, null);
    const blocos = c.entities.filter((e) => e.kind === 'furniture');
    expect(blocos.map((e) => [e.id, e.mesh])).toEqual([['f1', null], ['f2', null]]);
  });
});
