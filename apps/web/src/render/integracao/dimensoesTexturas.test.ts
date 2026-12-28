/**
 * Bloco 4.2: valida o tamanho real do cabeçalho (PNG, JPEG, WebP) de todas as texturas
 * empacotadas do programa contra as dimensões declaradas no código e em `LICENCAS.md`.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CATALOGO_VEGETACAO,
  dimensaoTexturaVegetacao,
  registrarMateriaisEspecie,
} from '@hestia/render';

const RAIZ = resolve(__dirname, '../../../../..');
const DIR_PUBLICO = resolve(RAIZ, 'apps/web/public');
const DIR_VEG = resolve(DIR_PUBLICO, 'texturas-vegetacao');
const DIR_BASICAS = resolve(DIR_PUBLICO, 'texturas-basicas');
const DIR_MINIATURAS = resolve(DIR_PUBLICO, 'miniaturas-vegetacao');

interface Dim {
  width: number;
  height: number;
}

function lerDimensaoPng(buf: Buffer): Dim | null {
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47
    || buf[4] !== 0x0d || buf[5] !== 0x0a || buf[6] !== 0x1a || buf[7] !== 0x0a
  ) {
    return null;
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function lerDimensaoJpeg(buf: Buffer): Dim | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buf[i + 1]!;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) return null;
    if (
      marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3
      || marker === 0xc5 || marker === 0xc6 || marker === 0xc7
      || marker === 0xc9 || marker === 0xca || marker === 0xcb
      || marker === 0xcd || marker === 0xce || marker === 0xcf
    ) {
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      return { width, height };
    }
    i += 2 + len;
  }
  return null;
}

function lerDimensaoWebp(buf: Buffer): Dim | null {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    const width = 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16));
    const height = 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16));
    return { width, height };
  }
  if (chunk === 'VP8L') {
    if (buf[20] !== 0x2f) return null;
    const b0 = buf[21]!;
    const b1 = buf[22]!;
    const b2 = buf[23]!;
    const b3 = buf[24]!;
    const width = 1 + (b0 | ((b1 & 0x3f) << 8));
    const height = 1 + (((b1 & 0xc0) >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10));
    return { width, height };
  }
  if (chunk === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  return null;
}

function lerDimensaoImagem(caminho: string): Dim {
  const buf = readFileSync(caminho);
  const ext = extname(caminho).toLowerCase();
  const dim =
    ext === '.png' ? lerDimensaoPng(buf)
      : ext === '.jpg' || ext === '.jpeg' ? lerDimensaoJpeg(buf)
        : ext === '.webp' ? lerDimensaoWebp(buf)
          : null;
  expect(dim, `cabeçalho inválido em ${caminho}`).not.toBeNull();
  return dim!;
}

function listarImagens(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .sort();
}

function lerTabelaLicencas(caminho: string): Map<string, Dim> {
  const mapa = new Map<string, Dim>();
  const texto = readFileSync(caminho, 'utf8');
  for (const linha of texto.split(/\r?\n/)) {
    const m = /^\|\s*`([^`]+)`\s*\|[^|]*\|\s*(\d+)[×x](\d+)\s*\|/.exec(linha);
    if (!m) continue;
    mapa.set(m[1]!, { width: Number(m[2]), height: Number(m[3]) });
  }
  return mapa;
}

describe('dimensões reais vs declaradas de todas as texturas (Bloco 4.2)', () => {
  it('todas as texturas de vegetação batem com dimensaoTexturaVegetacao e LICENCAS.md', () => {
    const arquivos = listarImagens(DIR_VEG);
    expect(arquivos.length).toBeGreaterThanOrEqual(200);
    const licencas = lerTabelaLicencas(resolve(DIR_VEG, 'LICENCAS.md'));
    const divergencias: string[] = [];

    for (const nome of arquivos) {
      const real = lerDimensaoImagem(resolve(DIR_VEG, nome));
      if (real.width < 64 || real.height < 64) {
        divergencias.push(`${nome}: dimensão degenerada ${real.width}×${real.height}`);
      }
      const decl = dimensaoTexturaVegetacao(`texturas-vegetacao/${nome}`);
      if (real.width !== decl.width || real.height !== decl.height) {
        divergencias.push(`${nome}: real ${real.width}×${real.height} != declarado ${decl.width}×${decl.height}`);
      }
      const doc = licencas.get(nome);
      if (doc && (real.width !== doc.width || real.height !== doc.height)) {
        divergencias.push(`${nome}: real ${real.width}×${real.height} != LICENCAS.md ${doc.width}×${doc.height}`);
      }
    }

    expect(divergencias, divergencias.join('\n')).toEqual([]);
  });

  it('todas as espécies do catálogo emitem texturas com dimensões iguais ao arquivo real', () => {
    const materials: Array<Record<string, unknown>> = [];
    const textures: Array<Record<string, unknown>> = [];
    const texVistas = new Set<string>();
    const matVistas = new Set<string>();

    for (const sp of CATALOGO_VEGETACAO) {
      registrarMateriaisEspecie(sp, materials, textures, texVistas, matVistas);
    }

    expect(textures.length).toBeGreaterThan(0);
    const divergencias: string[] = [];
    for (const tex of textures) {
      const uri = String(tex.uri);
      const declW = Number(tex.width);
      const declH = Number(tex.height);
      const caminho = resolve(DIR_PUBLICO, uri);
      if (!existsSync(caminho)) {
        divergencias.push(`${uri}: arquivo ausente`);
        continue;
      }
      const real = lerDimensaoImagem(caminho);
      if (real.width !== declW || real.height !== declH) {
        divergencias.push(`${uri}: real ${real.width}×${real.height} != emitido ${declW}×${declH}`);
      }
    }

    expect(divergencias, divergencias.join('\n')).toEqual([]);
  });

  it('todas as texturas básicas e miniaturas têm cabeçalho válido e dimensões não degeneradas', () => {
    const basicas = listarImagens(DIR_BASICAS);
    expect(basicas.length).toBeGreaterThan(0);
    const divergencias: string[] = [];

    for (const nome of basicas) {
      const real = lerDimensaoImagem(resolve(DIR_BASICAS, nome));
      if (real.width < 64 || real.height < 64 || real.width !== real.height) {
        divergencias.push(`texturas-basicas/${nome}: inválido ${real.width}×${real.height}`);
      }
    }

    if (existsSync(DIR_MINIATURAS)) {
      const miniaturas = listarImagens(DIR_MINIATURAS);
      expect(miniaturas.length).toBeGreaterThan(0);
      for (const nome of miniaturas) {
        const real = lerDimensaoImagem(resolve(DIR_MINIATURAS, nome));
        if (real.width < 64 || real.height < 64 || real.width !== real.height) {
          divergencias.push(`miniaturas-vegetacao/${nome}: inválido ${real.width}×${real.height}`);
        }
      }
    }

    expect(divergencias, divergencias.join('\n')).toEqual([]);
  });
});
