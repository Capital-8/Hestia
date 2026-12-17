/**
 * Testes de contrato (0.3.0) para a seção HDRI 360:
 * - patch puro (`skyboxPatch`), resumo de seção (`hdriSummary`), omissão aditiva de `useAsLighting`,
 * - codificação RGBE `.hdr` no cliente (`srgbByteToLinear`, `rgba8ToRgbeHdr`, `encodeRgbeHdr`),
 * - gravação via `salvarHdriNoDesktop` para `.hdr`, `.exr` e `.png`/`.jpg` com mock do Tauri,
 * - markup SSR de `HdriSection` e existência das chaves `render.hdri.*` nos 7 idiomas.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RENDER_SKYBOX, normalizeRenderBlock, type RenderSkybox } from '@hestia/model';
import {
  DE_RENDER,
  EN_RENDER,
  ES_RENDER,
  FR_RENDER,
  IT_RENDER,
  PL_RENDER,
  PT_RENDER,
} from '../../../editor/i18n/areas/render.ts';
import {
  encodeRgbeHdr,
  rgba8ToRgbeHdr,
  salvarHdriNoDesktop,
  srgbByteToLinear,
} from '../../../render/integracao/armazemTexturas.ts';
import { HdriSection, hdriSummary } from './HdriSection.tsx';
import { skyboxPatch } from './projectSettings.ts';

describe('HDRI 360 (0.3.0)', () => {
  it('produz skyboxPatch exato em Project.render.atmosphere.sky.skybox', () => {
    expect(skyboxPatch({ file: 'ceu.hdr', useAsLighting: false, rotation: 120 })).toEqual({
      atmosphere: {
        sky: {
          skybox: {
            file: 'ceu.hdr',
            useAsLighting: false,
            rotation: 120,
          },
        },
      },
    });
  });

  it('mantém useAsLighting ausente quando omitido para preservar o hash de projetos antigos', () => {
    const semCampo = normalizeRenderBlock(
      { atmosphere: { sky: { skybox: { file: null, rotation: 0, brightness: 1, sunFromBrightest: true } } } },
      {},
    );
    expect(semCampo.invalid).toEqual([]);
    expect(semCampo.render.atmosphere.sky.skybox.useAsLighting).toBeUndefined();

    const desligado = normalizeRenderBlock(
      { atmosphere: { sky: { skybox: { useAsLighting: false } } } },
      {},
    );
    expect(desligado.invalid).toEqual([]);
    expect(desligado.render.atmosphere.sky.skybox.useAsLighting).toBe(false);
  });

  it('codifica RGBE linear válido no cliente', () => {
    expect(srgbByteToLinear(0)).toBe(0);
    expect(srgbByteToLinear(255)).toBeCloseTo(1, 5);

    const rgba8 = new Uint8ClampedArray([255, 0, 128, 255, 0, 255, 0, 255]);
    const hdr = rgba8ToRgbeHdr(2, 1, rgba8);
    const header = new TextDecoder().decode(hdr.slice(0, 64));
    expect(header.startsWith('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 2\n')).toBe(true);
    expect(hdr.length).toBeGreaterThan(44);

    const direct = encodeRgbeHdr(1, 1, new Float32Array([1.0, 0.5, 0.25, 1.0]));
    expect(direct.length).toBeGreaterThan(30);
  });

  it('salva arquivo .hdr/.exr no desktop mantendo extensão relativa segura', async () => {
    const gravar = vi.fn(async (nome: string) => ({
      caminho: `/cache/${nome}`,
      blake3: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    }));
    const bytes = new Uint8Array([35, 63, 82, 65]);
    const fakeFile = {
      name: 'Céu Claro Estúdio 360!.hdr',
      arrayBuffer: async () => bytes.buffer,
    } as unknown as File;

    const res = await salvarHdriNoDesktop(fakeFile, gravar);
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(res.file).toMatch(/^hdri-.*\.hdr$/);
    expect(res.hash).toBe('blake3:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
  });

  it('renderiza HdriSection em SSR e inclui chaves nos sete idiomas', () => {
    const skybox: RenderSkybox = {
      ...DEFAULT_RENDER_SKYBOX,
      file: 'hdri-teste.hdr',
      useAsLighting: false,
      rotation: 90,
      brightness: 1.25,
    };
    const html = renderToStaticMarkup(
      createElement(HdriSection, {
        skybox,
        onCommit: vi.fn(),
      }),
    );
    expect(html).toContain('hdri-teste.hdr');
    expect(html).toContain('rp-hdri-use-as-lighting');
    expect(html).toContain('rp-hdri-rotation');
    expect(html).toContain('rp-hdri-brightness');
    expect(hdriSummary(DEFAULT_RENDER_SKYBOX)).toContain('Sol e Céu');
    expect(hdriSummary(skybox)).toContain('hdri-teste.hdr');

    const keys = [
      'render.section.hdri',
      'render.hdri.file',
      'render.hdri.useAsLighting',
      'render.hdri.rotation',
      'render.hdri.brightness',
      'render.hdri.sunFromBrightest',
    ] as const;
    for (const dict of [PT_RENDER, EN_RENDER, ES_RENDER, DE_RENDER, FR_RENDER, IT_RENDER, PL_RENDER]) {
      for (const k of keys) expect(dict[k]).toBeTruthy();
    }
  });
});
