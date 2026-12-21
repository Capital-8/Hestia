import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SHADOWS,
  DEFAULT_RENDER_VIDEO,
  RENDER_DESKTOP_LIMITS,
  createEmptyProject,
  makePlanta,
  ventoDoProjeto,
  type Planta,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { I18N, t, useI18n, type Lang } from '../../editor/i18n.ts';
import { View3DGroup } from '../GraphicsProps.tsx';
import { RenderPanel } from '../render/panel/RenderPanel.tsx';
import { DEFAULT_PANEL_SESSION } from '../render/panel/QualitySection.tsx';
import { DEFAULT_PANEL_UI } from '../render/panel/RenderPanel.tsx';
import { VideoStrip } from '../render/VideoStrip.tsx';
import { PlantaProperties } from './VegetacaoProperties.tsx';
import {
  PERIODO_LACO_PADRAO_S,
  VentoVegetacaoCampos,
  faixaDoVento,
  gravarVento,
} from './VentoVegetacaoCampos.tsx';

const IDIOMAS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

const CHAVES_NOVAS = [
  'veg_wind_section',
  'veg_wind_breeze',
  'veg_wind_moderate',
  'veg_wind_strong',
  'veg_wind_scale',
  'veg_wind_dir_arrow',
  'veg_wind_gust',
  'veg_wind_animate_capture',
  'veg_wind_loop',
  'veg_wind_loop_seconds',
  'veg_wind_motion_blur',
  'veg_wind_live_preview',
  'veg_wind_rigidity',
] as const;

const htmlVento = (): string => renderToStaticMarkup(createElement(VentoVegetacaoCampos, { variante: 'secao', completo: true }));

const propsPainel = () => ({
  render: {
    output: { ...DEFAULT_RENDER_OUTPUT },
    quality: { ...DEFAULT_PROJECT_RENDER_QUALITY },
    shadows: { ...DEFAULT_RENDER_SHADOWS },
    ground: { ...DEFAULT_RENDER_GROUND },
    atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE },
  },
  session: { ...DEFAULT_PANEL_SESSION },
  status: { state: 'preview' as const, backend: 'ready' as const, message: '' },
  capabilities: { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
  ui: { ...DEFAULT_PANEL_UI },
  onProject: vi.fn(),
  onSession: vi.fn(),
  onPreview: vi.fn(),
  onUi: vi.fn(),
  onResetSection: vi.fn(),
  onResetAll: vi.fn(),
});

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  editor.load(createEmptyProject('Vento'), 'vento.hestia.json');
});

afterEach(() => {
  useI18n.setState({ lang: 'pt' });
});

describe('vento da vegetação: UI no kit e fonte única no projeto', () => {
  it('faixas de rótulo Calmo/Brisa/Moderado/Forte e controles completos', () => {
    expect(faixaDoVento(0)).toBe('calmo');
    expect(faixaDoVento(5)).toBe('calmo');
    expect(faixaDoVento(6)).toBe('brisa');
    expect(faixaDoVento(19)).toBe('brisa');
    expect(faixaDoVento(20)).toBe('moderado');
    expect(faixaDoVento(38)).toBe('moderado');
    expect(faixaDoVento(39)).toBe('forte');
    expect(faixaDoVento(120)).toBe('forte');
    const html = htmlVento();
    for (const rotulo of ['Calmo', 'Brisa', 'Moderado', 'Forte', 'Rajadas (%)', 'Animar vegetação na captura e no vídeo', 'Vídeo em laço', 'Período do laço (segundos)', 'Desfoque de movimento', 'Seguir a direção do sol']) {
      expect(html).toContain(rotulo);
    }
    expect(html).toContain('id="rp-veg-vento"');
    expect(html).toContain('id="rp-veg-vento-dir"');
    expect(html).toContain('id="rp-veg-vento-rajadas"');
    expect(html).toContain('id="rp-veg-vento-laco"');
  });

  it('a seção aparece no painel de render e no painel de vídeo, com os mesmos controles do projeto', () => {
    const painel = renderToStaticMarkup(createElement(RenderPanel, propsPainel()));
    expect(painel).toContain('Vento da vegetação');
    expect(painel).toContain('id="rp-veg-vento"');
    expect(painel).toContain('Rajadas (%)');

    const video = renderToStaticMarkup(
      createElement(VideoStrip, {
        cenas: [],
        video: { ...DEFAULT_RENDER_VIDEO },
        onChangeVideo: vi.fn(),
        onPreverFrame: vi.fn(),
        onGerarVideo: vi.fn(),
      }),
    );
    expect(video).toContain('Vento da vegetação');
    expect(video).toContain('id="video-veg-vento"');
    expect(video).toContain('Animar vegetação na captura e no vídeo');
  });

  it('a vista 3D mostra o interruptor de animação ao vivo e a espécie mostra a rigidez ao vento (leitura)', () => {
    const vista3d = renderToStaticMarkup(createElement(View3DGroup));
    expect(vista3d).toContain('Vento da vegetação');
    expect(vista3d).toContain('Animação ao vivo (usa mais a máquina)');
    expect(vista3d).toContain('id="v3-veg-wind-live"');

    const planta = { ...makePlanta({ id: 'p1', levelId: emNivel(), especieId: 'ipe_amarelo', at: { x: 0, y: 0 } }), order: 0 } as Planta;
    const props = renderToStaticMarkup(createElement(PlantaProperties, { plantas: [planta] }));
    expect(props).toContain('Rigidez ao vento');
    expect(props).toContain('0,85');
    expect(props).not.toContain('id="veg-rigidez-editar"');
  });

  it('gravar vento altera o projeto e desfaz em um passo; valor igual não cria passo nem remete', () => {
    expect(gravarVento({ rajadas: 0.7, animarNaCaptura: true, periodoLacoSegundos: 6, desfoqueDeMovimento: false, previaAoVivo: true }, 'Alterar vento')).toBe(true);
    expect(ventoDoProjeto(editor.project)).toMatchObject({
      rajadas: 0.7,
      animarNaCaptura: true,
      periodoLacoSegundos: 6,
      desfoqueDeMovimento: false,
      previaAoVivo: true,
    });
    expect(editor.store.undoLabel).toBe('Alterar vento');
    const versao = editor.store.version;
    expect(gravarVento({ rajadas: 0.7 }, 'Alterar vento')).toBe(false);
    expect(editor.store.version).toBe(versao);
    editor.undo();
    expect(editor.project.vento).toBeUndefined();
    expect(PERIODO_LACO_PADRAO_S).toBe(4);
  });

  it('os textos novos do vento estão completos nos sete idiomas', () => {
    for (const lang of IDIOMAS) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const chave of CHAVES_NOVAS) {
        expect(dic[chave]?.trim(), `${lang}.${chave}`).toBeTruthy();
        expect(t(lang, chave)).not.toBe(chave);
      }
      const dicPt = I18N.pt as unknown as Record<string, string>;
      if (lang !== 'pt') {
        for (const chave of CHAVES_NOVAS) expect(dic[chave], `${lang}.${chave} não pode ficar em pt`).not.toBe(dicPt[chave]);
      }
    }
  });
});

function emNivel(): string {
  return editor.project.levels[0]!.id;
}
