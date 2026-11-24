/**
 * Galeria do modo Render (W10c) renderizada no servidor: estados (carregando, grade, vazia, web),
 * seleção/`aria-pressed`, selo EXR, detalhe com `<dl>`, captura ampliada e comparador.
 *
 * Os efeitos não rodam em `react-dom/server`, então nada aqui lê disco: o host injetado é um dublê e
 * a miniatura fica sem URL (o cartão mostra nome, data e tamanho, que são o que a grade promete).
 * Textos vêm da tabela `rv_gallery_*` no idioma ativo; `en`/`de`/`pl` são conferidos por `t(lang, …)`
 * (mesmo caminho do `RenderView.i18n.test.ts`).
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { t, type Lang } from '../../../editor/i18n.ts';
import { RenderView } from '../RenderView.tsx';
import type { Captura } from './capturas.ts';
import { ComparadorLadoALado } from './ComparadorLadoALado.tsx';
import { DetalheCaptura, GaleriaRender } from './GaleriaRender.tsx';
import { GaleriaGrade } from './GaleriaGrade.tsx';
import type { GaleriaHost } from './host.ts';
import { VisualizadorCaptura } from './VisualizadorCaptura.tsx';

// `useProjectVersion` chama `useSyncExternalStore` sem o snapshot de servidor que o
// `react-dom/server` exige (mesma razão do `RenderView.i18n.test.ts`); a view aqui não reage a
// mudanças de projeto e nada escreve no editor.
vi.mock('../../../editor/controller.ts', async (importOriginal) => {
  const atual = await importOriginal<typeof import('../../../editor/controller.ts')>();
  return { ...atual, useProject: () => atual.editor.project };
});

const CAPTURAS: Captura[] = [
  { nome: 'render-20261123-120000.png', tamanhoBytes: 1_024, modificadoEpochMs: 1_795_435_200_000 },
  { nome: 'render-20261123-120500.exr', tamanhoBytes: 2_048, modificadoEpochMs: 1_795_435_500_000 },
];

function hostFake(disponivel = true): GaleriaHost {
  return {
    disponivel: () => disponivel,
    listar: async () => [...CAPTURAS],
    ler: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    excluir: async () => undefined,
  };
}

describe('GaleriaRender na composição', () => {
  it('sem lista inicial mostra o estado de carregamento com o título da galeria', () => {
    const html = renderToStaticMarkup(createElement(RenderView, { galeria: true }));
    expect(html).toContain('Galeria de renderização');
    expect(html).toContain('Carregando capturas…');
    expect(html).not.toContain('Palco de renderização');
  });

  it('grade com capturas: contagem, nomes, formatos e comparar desabilitado com uma seleção', () => {
    const html = renderToStaticMarkup(createElement(GaleriaRender, { host: hostFake(), capturasIniciais: CAPTURAS }));
    expect(html).toContain('Capturas: 2');
    expect(html).toContain('render-20261123-120000.png');
    expect(html).toContain('render-20261123-120500.exr');
    expect(html).toContain('role="list"');
    expect(html).toContain('PNG');
    expect(html).toContain('EXR');
    expect(html).toMatch(/disabled[^>]*>Comparar</);
    expect(html).toContain('Clique nas capturas para selecionar');
  });

  it('vazia no desktop: CTA honesto de captura e pasta de saída', () => {
    const html = renderToStaticMarkup(createElement(GaleriaRender, { host: hostFake(), capturasIniciais: [] }));
    expect(html).toContain('Nenhuma imagem capturada');
    expect(html).toContain('As capturas salvas na pasta de saída do render aparecem aqui.');
    expect(html).toContain('Capturar imagem');
  });

  it('sem desktop: explica que a galeria do disco é do app desktop', () => {
    const html = renderToStaticMarkup(createElement(GaleriaRender, { host: hostFake(false), capturasIniciais: [] }));
    expect(html).toContain('A galeria do disco existe no app desktop.');
    expect(html).not.toContain('As capturas salvas na pasta de saída');
  });
});

describe('GaleriaGrade', () => {
  it('marca a seleção com aria-pressed e descreve o cartão no aria-label', () => {
    const html = renderToStaticMarkup(
      createElement(GaleriaGrade, {
        capturas: CAPTURAS,
        selecionadas: ['render-20261123-120000.png'],
        host: hostFake(),
        onSelecionar: () => undefined,
        onAbrir: () => undefined,
      }),
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toMatch(/aria-label="render-20261123-120000\.png — [^"]+ — 1,0 KB"/);
    expect(html).toContain('aria-label="Capturas de renderização"');
  });
});

describe('DetalheCaptura', () => {
  it('lista nome/data/tamanho/resolução e as ações', () => {
    const html = renderToStaticMarkup(
      createElement(DetalheCaptura, {
        captura: CAPTURAS[0]!,
        host: hostFake(),
        erroExclusao: null,
        onAbrir: () => undefined,
        onExcluir: () => undefined,
      }),
    );
    expect(html).toContain('<dl');
    expect(html).toContain('Resolução');
    expect(html).toContain('render-20261123-120000.png');
    expect(html).toContain('1,0 KB');
    expect(html).toContain('Abrir');
    expect(html).toContain('Excluir');
  });

  it('EXR não abre: nota honesta e botão desabilitado; erro de exclusão em role=alert', () => {
    const html = renderToStaticMarkup(
      createElement(DetalheCaptura, {
        captura: CAPTURAS[1]!,
        host: hostFake(),
        erroExclusao: 'Não foi possível excluir a captura.',
        onAbrir: () => undefined,
        onExcluir: () => undefined,
      }),
    );
    expect(html).toContain('EXR (HDR linear) aparece na galeria sem prévia.');
    expect(html).toMatch(/disabled[^>]*>Abrir</);
    expect(html).toMatch(/role="alert"[^>]*>Não foi possível excluir a captura\./);
  });
});

describe('captura ampliada e comparação', () => {
  it('a ampliada é um diálogo com o nome da captura e o botão fechar', () => {
    const html = renderToStaticMarkup(
      createElement(VisualizadorCaptura, { captura: CAPTURAS[0]!, host: hostFake(), onFechar: () => undefined }),
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="Captura ampliada"');
    expect(html).toContain('Carregando imagem…');
    expect(html).toMatch(/>Fechar</);
  });

  it('o comparador tem as duas capturas e o divisor acessível no meio', () => {
    const html = renderToStaticMarkup(
      createElement(ComparadorLadoALado, { a: CAPTURAS[0]!, b: CAPTURAS[1]!, host: hostFake(), onFechar: () => undefined }),
    );
    expect(html).toContain('Comparação lado a lado');
    expect(html).toContain('--rv-gal-divisor:50%');
    expect(html).toContain('>render-20261123-120000.png<');
    expect(html).toContain('>render-20261123-120500.exr<');
    expect(html).toMatch(/type="range"[^>]*aria-label="Divisor da comparação"/);
    expect(html).toContain('value="50"');
    expect(html).toContain('role="dialog"');
  });
});

describe('textos da galeria nos sete idiomas', () => {
  const CHAVES = [
    'rv_gallery_title',
    'rv_gallery_back',
    'rv_gallery_empty_title',
    'rv_gallery_empty_body',
    'rv_gallery_cta',
    'rv_gallery_sort_label',
    'rv_gallery_sort_recent',
    'rv_gallery_sort_oldest',
    'rv_gallery_sort_name',
    'rv_gallery_count',
    'rv_gallery_loading',
    'rv_gallery_loading_image',
    'rv_gallery_error',
    'rv_gallery_retry',
    'rv_gallery_view',
    'rv_gallery_view_aria',
    'rv_gallery_close',
    'rv_gallery_delete',
    'rv_gallery_delete_confirm',
    'rv_gallery_delete_error',
    'rv_gallery_compare',
    'rv_gallery_compare_aria',
    'rv_gallery_compare_slider',
    'rv_gallery_compare_hint',
    'rv_gallery_select_hint',
    'rv_gallery_selected',
    'rv_gallery_aria_grid',
    'rv_gallery_detail_aria',
    'rv_gallery_meta_name',
    'rv_gallery_meta_date',
    'rv_gallery_meta_size',
    'rv_gallery_meta_resolution',
    'rv_gallery_missing',
    'rv_gallery_exr_note',
    'rv_gallery_web_note',
  ] as const;
  const LANGS: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

  it('todas as chaves existem e os marcadores sobrevivem nos sete idiomas', () => {
    for (const lang of LANGS) {
      for (const chave of CHAVES) {
        expect(t(lang, chave).length, `${lang}/${chave}`).toBeGreaterThan(0);
      }
      expect(t(lang, 'rv_gallery_delete_confirm', { nome: 'x.png' })).toContain('x.png');
      expect(t(lang, 'rv_gallery_count', { n: 3 })).toContain('3');
      expect(t(lang, 'rv_gallery_selected', { n: 2 })).toContain('2');
    }
  });

  it('traduz de verdade (não cai no fallback pt)', () => {
    expect(t('en', 'rv_gallery_compare')).toBe('Compare');
    expect(t('de', 'rv_gallery_compare')).toBe('Vergleichen');
    expect(t('it', 'rv_gallery_compare')).toBe('Confronta');
    expect(t('pl', 'rv_gallery_compare')).toBe('Porównaj');
    expect(t('en', 'rv_gallery_loading')).toBe('Loading captures…');
    expect(t('es', 'rv_gallery_retry')).toBe('Reintentar');
    expect(t('fr', 'rv_gallery_retry')).toBe('Réessayer');
    expect(t('pt', 'rv_gallery_compare')).toBe('Comparar');
  });
});
