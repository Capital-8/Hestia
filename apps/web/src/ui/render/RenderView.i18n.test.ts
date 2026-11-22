/**
 * Teste i18n do HUD/palco Render (ficha W4-I18N-HUD).
 *
 * A HUD recebe `textos`/`dicas` por props (API mantida): a composição (`RenderView`) os resolve da
 * tabela `rv_*` com `t()` no idioma ativo — o mesmo mecanismo do painel (`useI18n.getState().lang`).
 * Aqui a HUD/palco são renderizados com esses textos resolvidos no idioma ativo: em `en` a HUD mostra
 * "Pause preview" (nunca "Pausar prévia") e em `pl` o rótulo de modo é "Orbita". Markup via
 * `react-dom/server` (ambiente `node`).
 *
 * Sem `textos`, a HUD cai nos padrões do contrato — constantes pt sourced da tabela
 * (`DICAS_PADRAO`/`ROTULO_MODO`/`ROTULO_BACKEND`).
 *
 * Nota: `renderToStaticMarkup` não serve para a `RenderView` com idioma trocado — o zustand v5
 * resolve `useT()` pelo estado inicial (pt) no servidor; o texto da composição é então conferido em
 * pt (último teste) e o do idioma ativo pela resolução `t(lang, …)` que ela própria usa.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@hestia/model';
import type { RenderCamera } from '@hestia/plugin-api';
import { t, useI18n, type Lang } from '../../editor/i18n.ts';
import { esquecerIntegracaoRenderView } from '../../render/integracao/sessaoView.ts';
import { DICAS_PADRAO, RenderHud, ROTULO_BACKEND, ROTULO_MODO, type RenderHudProps, type RenderHudTextos } from './RenderHud.tsx';
import { RenderStage, type RenderStageCapacidades, type RenderStageProps, type RenderStageSessao } from './RenderStage.tsx';
import { RenderView } from './RenderView.tsx';

// `useProjectVersion` (produção) chama `useSyncExternalStore` sem o snapshot de servidor que o
// `react-dom/server` exige; a view montada aqui não reage a mudanças de projeto, então o hook vira
// leitura do projeto atual e o `editor` real permanece (nada deste teste escreve nele).
vi.mock('../../editor/controller.ts', async (importOriginal) => {
  const atual = await importOriginal<typeof import('../../editor/controller.ts')>();
  return { ...atual, useProject: (): Project => atual.editor.project };
});

/** O mapeamento exato que a composição (`RenderView`, F1.13) passa ao HUD. */
const textosDaComposicao = (lang: Lang): RenderHudTextos => ({
  modos: { orbit: t(lang, 'rv_nav_orbit'), fly: t(lang, 'rv_nav_fly') },
  backends: {
    nativo: t(lang, 'rv_status_backend_native'),
    wasm: t(lang, 'rv_status_backend_wasm'),
    indisponivel: t(lang, 'rv_status_backend_absent'),
  },
  pausar: t(lang, 'rv_session_pause'),
  retomar: t(lang, 'rv_session_resume'),
  galeria: t(lang, 'rv_gallery_open'),
  capturar: t(lang, 'rv_capture_still'),
  hud: t(lang, 'rv_aria_hud'),
  acoes: t(lang, 'rv_aria_hud_actions'),
  norte: t(lang, 'rv_aria_north'),
  palco: t(lang, 'rv_aria_stage'),
  canvas: t(lang, 'rv_aria_canvas'),
});

/** As dicas que a composição resolve para o modo Órbita (mesma forma de `RenderView`). */
const dicasDaComposicao = (lang: Lang): RenderHudProps['dicas'] => ({
  contexto: t(lang, 'rv_hud_tip_orbit'),
  atalhos: t(lang, 'rv_hud_shortcuts'),
});

const CAMERA: RenderCamera = {
  projection: 'perspective',
  target: { x: 0, y: 0, z: 0 },
  position: { x: 10, y: -10, z: 5 },
  up: { x: 0, y: 0, z: 1 },
  fovY: Math.PI / 3,
  orthoHeight: 10,
  near: 0.05,
  far: 5_000,
};

const sessao = (): RenderStageSessao => ({
  primeiroFrameApresentado: vi.fn(),
  definirCamera: vi.fn(),
  cameraAtual: vi.fn(() => CAMERA),
  cameraInicialDaSessao: vi.fn(() => CAMERA),
  caixaDaCenaAtual: vi.fn(() => null),
  definirModo: vi.fn(),
});

const capacidades: RenderStageCapacidades = {
  perfil: 'desktop',
  previa: 'shm',
  largura: 1920,
  altura: 1080,
  features: ['mesh.inline'],
  webgpu: true,
};

const hudBase = (): RenderHudProps => ({ modo: 'orbit', fps: 0, largura: 1920, altura: 1080, backend: 'nativo' });

const markupHud = (over: Partial<RenderHudProps>): string =>
  renderToStaticMarkup(createElement(RenderHud, { ...hudBase(), ...over }));

const markupStage = (over: Partial<RenderStageProps> = {}): string =>
  renderToStaticMarkup(createElement(RenderStage, { sessao: sessao(), capacidades, hud: hudBase(), ...over }));

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
});
afterEach(() => {
  useI18n.setState({ lang: 'pt' });
  esquecerIntegracaoRenderView();
});

describe('HUD e palco no idioma ativo (W4-I18N-HUD)', () => {
  it('com en ativo, a HUD mostra "Pause preview" e nada de "Pausar prévia"', () => {
    useI18n.setState({ lang: 'en' });
    const lang = useI18n.getState().lang;
    const html = markupHud({ textos: textosDaComposicao(lang), dicas: dicasDaComposicao(lang) });
    expect(html).toContain('Pause preview');
    expect(html).not.toContain('Pausar prévia');
    // Modo, backend, ações e dicas também saem da tabela, não dos padrões PT do contrato.
    expect(html).toContain('>Orbit</span>');
    expect(html).toContain('aria-label="Open gallery"');
    expect(html).toContain('aria-label="Capture image"');
    expect(html).toContain('Drag: orbit · right: pan · wheel: zoom');
    expect(html).not.toContain('Arraste: orbitar');
  });

  it('com en ativo, o palco anuncia stage/canvas/Norte em inglês e a velocidade usa fmtNum', () => {
    useI18n.setState({ lang: 'en' });
    const lang = useI18n.getState().lang;
    const html = markupStage({
      hud: { ...hudBase(), textos: textosDaComposicao(lang), dicas: dicasDaComposicao(lang), modo: 'fly', velocidade: 2.25 },
    });
    expect(html).toContain('aria-label="Render stage"');
    expect(html).toContain('aria-label="Live render preview"');
    expect(html).toContain('aria-label="North"');
    expect(html).not.toContain('Palco de renderização');
    expect(html).not.toContain('Prévia de renderização ao vivo');
    // `fmtNum` do idioma ativo: ponto decimal (pt seria "2,3 m/s").
    expect(html).toContain('2.3 m/s');
  });

  it('com pl ativo, o rótulo de modo "Orbita" aparece na linha de estado', () => {
    useI18n.setState({ lang: 'pl' });
    const lang = useI18n.getState().lang;
    const html = markupHud({ textos: textosDaComposicao(lang), dicas: dicasDaComposicao(lang) });
    expect(html).toContain('>Orbita</span>');
    expect(html).toContain('Wstrzymaj podgląd');
    expect(html).not.toContain('Órbita');
    expect(html).not.toContain('Pausar prévia');
  });

  it('sem `textos`, a HUD cai nos padrões do contrato — constantes pt sourced da tabela', () => {
    useI18n.setState({ lang: 'en' });
    const html = markupHud({});
    expect(html).toContain(DICAS_PADRAO.orbit.contexto);
    expect(html).toContain(ROTULO_MODO.orbit);
    expect(html).toContain(ROTULO_BACKEND.nativo);
    expect(html).toContain('Pausar prévia');
  });

  it('em pt, a composição RenderView passa os textos da tabela ao HUD e ao palco', () => {
    const html = renderToStaticMarkup(createElement(RenderView));
    expect(html).toContain('Pausar prévia');
    expect(html).toContain('aria-label="Palco de renderização"');
    expect(html).toContain('aria-label="Norte"');
  });
});
