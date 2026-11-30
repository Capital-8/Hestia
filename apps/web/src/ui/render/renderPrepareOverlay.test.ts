import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { t, type Lang } from '../../editor/i18n.ts';
import { RenderPrepareOverlay, etapasVisuaisDoPreparo } from './RenderPrepareOverlay.tsx';
import { RenderStage, type RenderStageCapacidades, type RenderStageSessao } from './RenderStage.tsx';
import { cameraInicial } from '../../render/camera/orbit.ts';

const IDIOMAS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

const SESSAO_FAKE: RenderStageSessao = {
  primeiroFrameApresentado: () => undefined,
  definirCamera: () => undefined,
  cameraAtual: () => cameraInicial(null),
  cameraInicialDaSessao: () => cameraInicial(null),
  caixaDaCenaAtual: () => null,
  definirModo: () => undefined,
};

const CAPACIDADES_FAKE: RenderStageCapacidades = {
  perfil: 'desktop',
  previa: 'shm',
  largura: 1920,
  altura: 1080,
  features: [],
  webgpu: true,
  motivoPrevia: null,
};

describe('RenderPrepareOverlay (Pilar 3: Preparando render… e bloqueio de etapas)', () => {
  it('avança estados visuais pelas etapas reais (enviando cena → materiais/shaders → iluminação)', () => {
    expect(etapasVisuaisDoPreparo('cena').map((e) => e.state)).toEqual(['active', 'pending', 'pending']);
    expect(etapasVisuaisDoPreparo('materiais-shaders').map((e) => e.state)).toEqual(['done', 'active', 'pending']);
    expect(etapasVisuaisDoPreparo('iluminacao').map((e) => e.state)).toEqual(['done', 'done', 'active']);
  });

  it('renderiza sem estilos inline e traduzido nos 7 idiomas', () => {
    for (const lang of IDIOMAS) {
      expect(t(lang, 'rv_prepare_title')).not.toBe('rv_prepare_title');
      expect(t(lang, 'rv_prepare_step_scene')).not.toBe('rv_prepare_step_scene');
      expect(t(lang, 'rv_prepare_step_shaders')).not.toBe('rv_prepare_step_shaders');
      expect(t(lang, 'rv_prepare_step_lighting')).not.toBe('rv_prepare_step_lighting');
    }
    const html = renderToStaticMarkup(createElement(RenderPrepareOverlay, { step: 'materiais-shaders' }));
    expect(html).not.toContain('style=');
    expect(html).toContain('Preparando render…');
    expect(html).toContain('data-step="scene" data-state="done"');
    expect(html).toContain('data-step="shaders" data-state="active"');
    expect(html).toContain('data-step="lighting" data-state="pending"');
  });

  it('monta a sobreposição bloqueante no RenderStage só enquanto preparando=true e destrava ao ficar pronto', () => {
    const baseProps = {
      sessao: SESSAO_FAKE,
      capacidades: CAPACIDADES_FAKE,
      hud: {
        modo: 'livre' as const,
        fps: 0,
        largura: 1920,
        altura: 1080,
        backend: 'nativo' as const,
        dicas: { contexto: 'dica', atalhos: 'atalhos' },
        dicasVisiveis: false,
        pausado: false,
      },
      onPickPixel: vi.fn(),
    };

    const htmlPreparando = renderToStaticMarkup(
      createElement(RenderStage, {
        ...baseProps,
        preparando: true,
        etapaPreparo: 'iluminacao',
      }),
    );
    expect(htmlPreparando).toContain('data-preparing="true"');
    expect(htmlPreparando).toContain('class="rv-prepare-overlay"');
    expect(htmlPreparando).not.toContain('style=');

    const htmlPronto = renderToStaticMarkup(
      createElement(RenderStage, {
        ...baseProps,
        preparando: false,
        etapaPreparo: null,
      }),
    );
    expect(htmlPronto).not.toContain('data-preparing="true"');
    expect(htmlPronto).not.toContain('class="rv-prepare-overlay"');
  });
});
