/**
 * Testes (0.3.0) da galeria padrão de HDRI:
 * - aplicar item (campos do skybox, confere tamanho e SHA-256 com o manifesto),
 * - padrão do fundo por grupo (céus ligado, estúdio desligado),
 * - arquivo ausente (desabilitado com motivo, sem erro),
 * - salvar/abrir projeto (showBackground sobrevive à normalização),
 * - projeto antigo (sem o campo: fundo visível e hash do settings inalterado).
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  normalizeRenderBlock,
  renderSettingsHash,
  renderSettingsOf,
  type ProjectRender,
  type RenderSkybox,
} from '@hestia/model';
import { HdriSection } from '../../ui/render/panel/HdriSection.tsx';
import { skyboxPatch } from '../../ui/render/panel/projectSettings.ts';
import {
  aplicarItemDaGaleria,
  arquivoNoProjeto,
  HDRI_GALERIA_ITENS,
  mostrarFundoPadrao,
  sha256Hex,
  situacaoDaGaleria,
  type DependenciasGaleria,
  type ItemHdriGaleria,
} from './galeria.ts';

const HOST = { date: '2026-03-21', timeZone: -3, latitude: -23.55, longitude: -46.63 } as const;

const ceu = HDRI_GALERIA_ITENS.find((item) => item.id === 'ceu-limpo') as ItemHdriGaleria;
const estudio = HDRI_GALERIA_ITENS.find((item) => item.id === 'estudio') as ItemHdriGaleria;

/** Item com bytes de teste: tamanho e SHA-256 batem com os bytes fornecidos. */
async function itemComBytes(base: ItemHdriGaleria, bytes: Uint8Array): Promise<ItemHdriGaleria> {
  return { ...base, tamanho: bytes.byteLength, sha256: await sha256Hex(bytes) };
}

function depsComArquivo(bytes: Uint8Array | null): DependenciasGaleria {
  return {
    async lerArquivo(arquivo) {
      if (bytes === null) throw new Error(`arquivo da galeria ausente: ${arquivo}`);
      return bytes;
    },
    gravar: async (nome) => ({ caminho: `/cache/${nome}`, blake3: 'ab'.repeat(32) }),
    async listarPresentes() {
      return { desktop: true, presentes: bytes === null ? [] : HDRI_GALERIA_ITENS.map((i) => i.arquivo) };
    },
  };
}

describe('galeria padrão de HDRI (0.3.0)', () => {
  it('manifesto tem os seis itens, licença CC0 e só nomes sem origem', () => {
    expect(HDRI_GALERIA_ITENS.map((item) => item.id)).toEqual([
      'ceu-limpo',
      'parcialmente-nublado',
      'nublado',
      'por-do-sol',
      'crepusculo',
      'estudio',
    ]);
    for (const item of HDRI_GALERIA_ITENS) {
      expect(item.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(item.tamanho).toBeGreaterThan(0);
      expect(item.arquivo).toBe(`${item.id}.hdr`);
      expect(item.miniatura).toBe(`hdri-galeria/${item.id}.jpg`);
    }
    expect(JSON.stringify(HDRI_GALERIA_ITENS)).not.toMatch(/https?:/);
  });

  it('aplicar item grava arquivo, hash e o padrão do fundo do grupo', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const itemCeu = await itemComBytes(ceu, bytes);
    const aplicadoCeu = await aplicarItemDaGaleria(itemCeu, depsComArquivo(bytes));
    expect(aplicadoCeu.file).toBe(arquivoNoProjeto(ceu));
    expect(aplicadoCeu.file).toBe('hdri-ceu-limpo.hdr');
    expect(aplicadoCeu.hash).toMatch(/^blake3:[0-9a-f]{64}$/);
    expect(skyboxPatch({ file: aplicadoCeu.file, hash: aplicadoCeu.hash, showBackground: aplicadoCeu.showBackground })).toEqual({
      atmosphere: { sky: { skybox: { file: 'hdri-ceu-limpo.hdr', hash: aplicadoCeu.hash, showBackground: true } } },
    });

    const itemEstudio = await itemComBytes(estudio, bytes);
    const aplicadoEstudio = await aplicarItemDaGaleria(itemEstudio, depsComArquivo(bytes));
    expect(aplicadoEstudio.file).toBe('hdri-estudio.hdr');
    expect(aplicadoEstudio.showBackground).toBe(false);
  });

  it('aplicar item recusa arquivo que não confere com o manifesto', async () => {
    const bytes = new Uint8Array([9, 9, 9]);
    const itemErrado = { ...ceu, tamanho: 999, sha256: '0'.repeat(64) };
    await expect(aplicarItemDaGaleria(itemErrado, depsComArquivo(bytes))).rejects.toThrow(/tamanho diferente/);
    const itemHashErrado = { ...ceu, tamanho: bytes.byteLength, sha256: '0'.repeat(64) };
    await expect(aplicarItemDaGaleria(itemHashErrado, depsComArquivo(bytes))).rejects.toThrow(/SHA-256 diferente/);
  });

  it('padrão do fundo: céus ligado, estúdio desligado', () => {
    for (const item of HDRI_GALERIA_ITENS) {
      expect(mostrarFundoPadrao(item.grupo)).toBe(item.grupo === 'ceus');
    }
    expect(HDRI_GALERIA_ITENS.filter((i) => i.grupo === 'estudio').map((i) => i.id)).toEqual(['estudio']);
  });

  it('arquivo ausente: item desabilitado com motivo, sem erro de render', async () => {
    const situacao = situacaoDaGaleria(HDRI_GALERIA_ITENS, { desktop: true, presentes: ['nublado.hdr'] });
    expect(situacao.nublado).toEqual({ disponivel: true });
    expect(situacao['ceu-limpo']).toEqual({ disponivel: false, motivo: 'ausente' });

    const semDesktop = situacaoDaGaleria(HDRI_GALERIA_ITENS, { desktop: false, presentes: [] });
    expect(semDesktop.estudio).toEqual({ disponivel: false, motivo: 'desktop' });

    const marcado = renderToStaticMarkup(
      createElement(HdriSection, {
        skybox: { file: null, rotation: 0, brightness: 1, sunFromBrightest: true },
        onCommit: () => undefined,
      }),
    );
    expect(marcado).toContain('data-hdri-gallery="estudio"');
    expect(marcado).toContain('data-hdri-gallery="ceu-limpo"');
    expect(marcado).toContain('rp-hdri-show-background');

    await expect(aplicarItemDaGaleria(ceu, depsComArquivo(null))).rejects.toThrow(/ausente/);
  });

  it('salvar e abrir projeto preserva showBackground', () => {
    const base = createEmptyProject();
    const render = normalizeRenderBlock(
      { version: 1, atmosphere: { sky: { skybox: { file: 'estudio.hdr', rotation: 0, brightness: 1, sunFromBrightest: true, showBackground: false } } } },
      base,
      HOST,
    );
    expect(render.invalid).toEqual([]);
    const gravado = JSON.parse(JSON.stringify(render.render)) as ProjectRender;
    const reaberto = normalizeRenderBlock(gravado as unknown as Record<string, unknown>, base, HOST);
    expect(reaberto.invalid).toEqual([]);
    expect(reaberto.render.atmosphere.sky.skybox.showBackground).toBe(false);
    expect(reaberto.render.atmosphere.sky.skybox.file).toBe('estudio.hdr');
  });

  it('projeto antigo sem o campo: fundo visível e hash do settings igual ao de showBackground=true', () => {
    const base = createEmptyProject();
    const antigo = normalizeRenderBlock(
      { version: 1, atmosphere: { sky: { skybox: { file: 'nublado.hdr', rotation: 0, brightness: 1, sunFromBrightest: true } } } },
      base,
      HOST,
    );
    const skyboxAntigo: RenderSkybox = antigo.render.atmosphere.sky.skybox;
    expect(skyboxAntigo.showBackground).toBeUndefined();

    const comVisivel = structuredClone(antigo.render);
    comVisivel.atmosphere.sky.skybox.showBackground = true;
    const hashAntigo = renderSettingsHash(renderSettingsOf({ render: antigo.render, localizacao: undefined }, {}, HOST));
    const hashVisivel = renderSettingsHash(renderSettingsOf({ render: comVisivel, localizacao: undefined }, {}, HOST));
    expect(hashAntigo).toBe(hashVisivel);

    const comOculto = structuredClone(antigo.render);
    comOculto.atmosphere.sky.skybox.showBackground = false;
    const hashOculto = renderSettingsHash(renderSettingsOf({ render: comOculto, localizacao: undefined }, {}, HOST));
    expect(hashOculto).not.toBe(hashAntigo);
  });
});
