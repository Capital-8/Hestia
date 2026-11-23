/**
 * Fixture compartilhada dos testes de UV/V dos blocos (`docs/render/UV-CONVENCAO.md`).
 *
 * PNG 2×2 ASSIMÉTRICO: topo-esquerdo vermelho, topo-direito verde, base-esquerda azul, base-direita branco. Assimétrico
 * porque com uma imagem simétrica o espelho vertical passaria despercebido. Também traz a amostragem pelas duas regras
 * (contrato/render e 3D/three.js), usada por `sceneUvBlocos.test.ts` e `sceneUvCompatibilidade.test.ts`.
 */
import { deflateSync } from 'node:zlib';

export type Pixel = [number, number, number];

export const VERMELHO: Pixel = [255, 0, 0];
export const VERDE: Pixel = [0, 255, 0];
export const AZUL: Pixel = [0, 0, 255];
export const BRANCO: Pixel = [255, 255, 255];

/** Lado do PNG de prova e as linhas na ordem do arquivo: linha 0 = topo, coluna 0 = esquerda. */
export const LADO = 2;
export const LINHAS: Pixel[][] = [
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

export const PNG = pngAssimetrico();

/** Amostra o PNG pela regra do CONTRATO: origem no canto superior esquerdo (v cresce para baixo), como o PNG. */
export function amostraContrato(u: number, v: number): Pixel {
  const texel = (t: number): number => Math.min(LADO - 1, Math.max(0, Math.floor(t * LADO)));
  return LINHAS[texel(v)]![texel(u)]!;
}

/**
 * Amostra como o three.js no 3D. O PNG chega por `createImageBitmap` e, para `ImageBitmap`, o `texture.flipY` do three
 * NÃO tem efeito (documentado no `Texture.flipY`): a orientação é a do bitmap criado. Com o bitmap como veio (asset
 * novo), a linha amostrada é `floor(v·H)`, a mesma do contrato. `flipY = true` modela o `imageOrientation: 'flipY'`
 * (asset legado): a base do PNG vai para `v = 0` (o espelho).
 */
export function amostra3d(u: number, v: number, flipY = false): Pixel {
  const texel = (t: number): number => Math.min(LADO - 1, Math.max(0, Math.floor(t * LADO)));
  const linha = flipY ? LADO - 1 - texel(v) : texel(v);
  return LINHAS[linha]![texel(u)]!;
}
