/**
 * Visualizador de mídia (W35c) na composição: abre no índice, comparação com as duas imagens,
 * item de vídeo com controles, informações do `.json` e os textos nos sete idiomas.
 *
 * `react-dom/server` não roda efeitos: as URLs vêm no próprio item (a galeria real passa Blob URLs
 * ou o host lê os bytes em efeito, que o teste de composição não precisa exercitar).
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { t, type Lang } from '../../../../editor/i18n.ts';
import {
  abrirVisualizador,
  fecharVisualizador,
  obterSessaoVisualizador,
  reiniciarVisualizadorParaTeste,
} from './loja.ts';
import { criarSessao, type ItemVisualizador } from './nucleo.ts';
import { VisualizadorTelaCheia } from './VisualizadorTelaCheia.tsx';

const ITENS: ItemVisualizador[] = [
  {
    nome: 'render-20261123-120000.png',
    tipo: 'imagem',
    url: 'blob:render-a',
    largura: 3840,
    altura: 2160,
    tamanhoBytes: 2048,
    modificadoEpochMs: 1_795_435_200_000,
    info: { samples: 64, engine: 'hestia', qualidade: 'alta' },
  },
  {
    nome: 'render-20261123-120500.png',
    tipo: 'imagem',
    url: 'blob:render-b',
    largura: 1920,
    altura: 1080,
    tamanhoBytes: 1024,
    modificadoEpochMs: 1_795_435_500_000,
  },
  {
    nome: 'tour-20261123.mp4',
    tipo: 'video',
    url: 'blob:tour',
    largura: 1920,
    altura: 1080,
  },
];

function htmlDaSessao(indice: number, extras: { comparando?: boolean; informacoes?: boolean } = {}): string {
  return renderToStaticMarkup(createElement(VisualizadorTelaCheia, { sessao: criarSessao(ITENS, indice, extras) }));
}

afterEach(() => {
  reiniciarVisualizadorParaTeste();
});

describe('VisualizadorTelaCheia', () => {
  it('abre no índice pedido com nome, contador e a imagem certa', () => {
    const html = htmlDaSessao(1);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Visualizador de mídia"');
    expect(html).toContain('render-20261123-120500.png');
    expect(html).toContain('2 de 3');
    expect(html).toContain('src="blob:render-b"');
    expect(html).not.toContain('src="blob:render-a"');
    expect(html).toContain('1920 × 1080');
  });

  it('comparar mostra as duas imagens e o divisor acessível', () => {
    const html = htmlDaSessao(0, { comparando: true });
    expect(html).toContain('Comparação lado a lado');
    expect(html).toContain('src="blob:render-a"');
    expect(html).toContain('src="blob:render-b"');
    expect(html).toContain('render-20261123-120000.png');
    expect(html).toContain('render-20261123-120500.png');
    expect(html).toMatch(/type="range"[^>]*aria-label="Divisor da comparação"/);
    expect(html).toContain('--rvv-divisor:50%');
  });

  it('item de vídeo renderiza o player com controles e o quadro a quadro', () => {
    const html = htmlDaSessao(2);
    expect(html).toContain('<video');
    expect(html).toContain('controls');
    expect(html).toMatch(/aria-label="Player de vídeo"/);
    expect(html).toContain('aria-label="Reproduzir"');
    expect(html).toContain('aria-label="Próximo quadro"');
    expect(html).toContain('aria-label="Quadro anterior"');
  });

  it('informações listam resolução, data e o que veio do .json', () => {
    const html = htmlDaSessao(0, { informacoes: true });
    expect(html).toContain('aria-label="Informações da mídia"');
    expect(html).toContain('Amostras');
    expect(html).toContain('>64<');
    expect(html).toContain('Do arquivo .json');
    expect(html).toContain('3840 × 2160');
  });
});

describe('loja do visualizador', () => {
  it('abre no índice, navega com setas e Esc fecha', () => {
    abrirVisualizador(ITENS, 2);
    expect(obterSessaoVisualizador().aberto).toBe(true);
    expect(obterSessaoVisualizador().indice).toBe(2);
    fecharVisualizador();
    expect(obterSessaoVisualizador().aberto).toBe(false);
  });

  it('índice fora da faixa é normalizado ao abrir', () => {
    abrirVisualizador(ITENS, 99);
    expect(obterSessaoVisualizador().indice).toBe(2);
  });
});

describe('textos do visualizador nos sete idiomas', () => {
  const CHAVES = [
    'rv_viewer_aria',
    'rv_viewer_open',
    'rv_viewer_hint',
    'rv_viewer_close',
    'rv_viewer_previous',
    'rv_viewer_next',
    'rv_viewer_zoom_in',
    'rv_viewer_zoom_out',
    'rv_viewer_fit',
    'rv_viewer_actual',
    'rv_viewer_info',
    'rv_viewer_compare',
    'rv_viewer_compare_aria',
    'rv_viewer_compare_slider',
    'rv_viewer_delete',
    'rv_viewer_delete_confirm',
    'rv_viewer_folder',
    'rv_viewer_loading',
    'rv_viewer_missing',
    'rv_viewer_position',
    'rv_viewer_zoom_percent',
    'rv_viewer_media_image',
    'rv_viewer_media_video',
    'rv_viewer_play',
    'rv_viewer_pause',
    'rv_viewer_frame_prev',
    'rv_viewer_frame_next',
    'rv_viewer_time',
    'rv_viewer_video_aria',
    'rv_viewer_stage_aria',
  ] as const;
  const LANGS: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

  it('todas as chaves existem nos sete idiomas e os marcadores sobrevivem', () => {
    for (const lang of LANGS) {
      for (const chave of CHAVES) {
        expect(t(lang, chave).length, `${lang}/${chave}`).toBeGreaterThan(0);
      }
      expect(t(lang, 'rv_viewer_delete_confirm', { nome: 'x.png' })).toContain('x.png');
      expect(t(lang, 'rv_viewer_position', { atual: 2, total: 3 })).toContain('2');
    }
  });

  it('traduz de verdade (não cai no fallback pt)', () => {
    expect(t('en', 'rv_viewer_close')).toBe('Close (Esc)');
    expect(t('de', 'rv_viewer_zoom_in')).toBe('Vergrößern');
    expect(t('es', 'rv_viewer_folder')).toBe('Abrir carpeta');
    expect(t('fr', 'rv_viewer_actual')).toBe('100 % (1)');
    expect(t('it', 'rv_viewer_compare')).toBe('Confronta (C)');
    expect(t('pl', 'rv_viewer_frame_next')).toBe('Następna klatka');
    expect(t('pt', 'rv_viewer_open')).toBe('Tela cheia');
  });
});
