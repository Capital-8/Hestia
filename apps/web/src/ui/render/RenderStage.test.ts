/**
 * Testes do palco/HUD Render (F1.14, esqueleto) — props, HUD e ausência de CSS inline.
 *
 * O repositório roda no ambiente `node` e só coleta `*.test.ts`, então o markup é conferido com
 * `react-dom/server`: interessa o contrato público (canvas no buffer real, HUD, ganchos, classes),
 * não pixels. A folha `renderView.css` é da F1.13; aqui garantimos que nada usa `style=`.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { RenderCamera } from '@hestia/plugin-api';
import type { QuadroPrevia } from '../../render/preview/channel.ts';
import type { AcoesEntradaCamera, AlvoCamera, EntradaCamera, JanelaCamera } from '../../render/camera/input.ts';
import { RenderHud, DICAS_PADRAO, formatarFps, formatarResolucao, type RenderHudProps } from './RenderHud.tsx';
import {
  RenderStage,
  aplicarVisibilidade,
  apresentadorParaStage,
  criarGanchosStage,
  type MontarEntradaCamera,
  type RenderStageCapacidades,
  type RenderStageProps,
  type RenderStageSessao,
} from './RenderStage.tsx';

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

const capacidades = (over: Partial<RenderStageCapacidades> = {}): RenderStageCapacidades => ({
  perfil: 'desktop',
  previa: 'shm',
  largura: 1920,
  altura: 1080,
  features: ['mesh.inline', 'material.metalness'],
  webgpu: true,
  ...over,
});

const hud = (over: Partial<RenderHudProps> = {}): RenderHudProps => ({
  modo: 'orbit',
  fps: 32.4,
  largura: 1920,
  altura: 1080,
  backend: 'nativo',
  ...over,
});

const stage = (over: Partial<RenderStageProps> = {}): RenderStageProps => ({
  sessao: sessao(),
  capacidades: capacidades(),
  hud: hud(),
  ...over,
});

const markupStage = (over: Partial<RenderStageProps> = {}): string =>
  renderToStaticMarkup(createElement(RenderStage, stage(over)));

const markupHud = (over: Partial<RenderHudProps> = {}): string =>
  renderToStaticMarkup(createElement(RenderHud, hud(over)));

/** Markup do `<button>` com este `aria-label` (vazio se não existir). */
const buttonOf = (markup: string, label: string): string => {
  const start = markup.indexOf(`aria-label="${label}"`);
  if (start < 0) return '';
  const begin = markup.lastIndexOf('<button', start);
  return markup.slice(begin, markup.indexOf('</button>', start) + '</button>'.length);
};

describe('RenderStage — canvas no buffer real e capacidades', () => {
  it('renderiza o palco com canvas 1920×1080 (não o tamanho CSS) e focável', () => {
    const markup = markupStage();
    expect(markup).toContain('class="rv-stage"');
    expect(markup).toContain('class="rv-canvas"');
    expect(markup).toContain('width="1920"');
    expect(markup).toContain('height="1080"');
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain('aria-label="Prévia de renderização ao vivo"');
  });

  it('anuncia perfil, canal de prévia e WebGPU sem abrir canal por conta própria', () => {
    const markup = markupStage();
    expect(markup).toContain('data-perfil="desktop"');
    expect(markup).toContain('data-previa="shm"');
    expect(markup).toContain('data-webgpu="true"');

    const web = markupStage({ capacidades: capacidades({ perfil: 'web', previa: 'none', webgpu: false }) });
    expect(web).toContain('data-perfil="web"');
    expect(web).toContain('data-previa="none"');
    expect(web).toContain('data-webgpu="false"');
  });

  it('aceita fonte de prévia e ações sem mudar o contrato da F1.13', () => {
    const markup = markupStage({
      capacidades: capacidades({ previa: 'ws' }),
      previa: { nomeShm: null, aoMudancaCanal: vi.fn() },
      acoes: { aoPausar: vi.fn(), aoGaleria: vi.fn(), aoCapturar: vi.fn(), aoAjuda: vi.fn() },
    });
    expect(markup).toContain('data-canal="ws"');
    expect(buttonOf(markup, 'Pausar prévia')).not.toContain('disabled');
    expect(buttonOf(markup, 'Abrir galeria de renderização')).not.toContain('disabled');
    expect(buttonOf(markup, 'Capturar imagem')).not.toContain('disabled');
  });

  it('não tem CSS inline nem estilo calculado — só classes rv-*', () => {
    expect(markupStage()).not.toMatch(/\sstyle=/);
    expect(markupStage()).not.toMatch(/\sstyle="true"/);
  });

  it('publica as ações do HUD no canto direito e o chip de orientação (M4/M5)', () => {
    const markup = markupStage({ acoes: { aoPausar: vi.fn(), aoGaleria: vi.fn(), aoCapturar: vi.fn() } });
    expect(markup).toContain('class="rv-hud-acoes"');
    expect(markup).toContain('class="rv-chip"');
    expect(markup).toContain('aria-label="Norte"');
  });
});

describe('RenderStage — HUD composto com props da F1.13', () => {
  it('mostra modo, resolução, fps e backend na linha de estado', () => {
    const markup = markupStage();
    expect(markup).toContain('class="rv-hud"');
    expect(markup).toContain('Órbita');
    expect(markup).toContain('1920×1080');
    // SSR/montagem não tem frame desenhado: o fps é medido, então começa em 0 (não herda valor fake).
    expect(markup).toContain('0 fps');
    expect(markup).toContain('Nativo');
  });

  it('aceita dicas explícitas e velocidade no modo Voo', () => {
    const markup = markupStage({
      hud: hud({ modo: 'fly', velocidade: 2.25, dicas: { contexto: 'dica-contexto-x', atalhos: 'atalhos-y' } }),
    });
    expect(markup).toContain('Voo');
    expect(markup).toContain('2,3 m/s');
    expect(markup).toContain('dica-contexto-x');
    expect(markup).toContain('atalhos-y');
  });
});

describe('RenderHud — dicas, repouso e botões', () => {
  it('usa as dicas padrão do modo quando nenhuma é passada', () => {
    const orbita = markupHud();
    expect(orbita).toContain(DICAS_PADRAO.orbit.contexto);
    expect(orbita).toContain(DICAS_PADRAO.orbit.atalhos);

    const voo = markupHud({ modo: 'fly' });
    expect(voo).toContain(DICAS_PADRAO.fly.contexto);
  });

  it('esconde as linhas 2–3 em repouso, mantendo a linha de estado', () => {
    const markup = markupHud({ dicasVisiveis: false });
    expect(markup).toContain('class="rv-hud-estado"');
    expect(markup).not.toContain('class="rv-hud-dica"');
    expect(markup).not.toContain('class="rv-hud-atalhos"');
  });

  it('W28-C2: o indicador de navegação diz Caminhada ou Voo e some na órbita', () => {
    const caminhada = markupHud({ modo: 'caminhada' });
    expect(caminhada).toContain('data-navegacao="caminhada"');
    expect(caminhada).toContain('title="Espaço alterna voo e caminhada"');
    const livre = markupHud({ modo: 'livre' });
    expect(livre).toContain('data-navegacao="voo"');
    expect(markupHud({ modo: 'orbit' })).not.toContain('rv-hud-navegacao');
  });

  it('pausar/retomar troca rótulo e aria-pressed; captura bloqueada explica o motivo', () => {
    const pausado = markupHud({ pausado: true, onPausar: vi.fn(), onGaleria: vi.fn() });
    const retomar = buttonOf(pausado, 'Retomar prévia');
    expect(retomar).toContain('aria-pressed="true"');
    expect(retomar).not.toContain('disabled');

    const captura = buttonOf(markupHud({ capturaBloqueada: 'Backend preparando', onCapturar: vi.fn() }), 'Capturar imagem');
    expect(captura).toContain('disabled');
    expect(captura).toContain('title="Backend preparando"');
  });

  it('sem callbacks, os botões ficam desabilitados (nenhuma ação implícita)', () => {
    const markup = markupHud();
    expect(buttonOf(markup, 'Pausar prévia')).toContain('disabled');
    expect(buttonOf(markup, 'Abrir galeria de renderização')).toContain('disabled');
    expect(buttonOf(markup, 'Capturar imagem')).toContain('disabled');
  });
});

describe('visibilidade da aba', () => {
  it('ocultar pausa; voltar retoma só quando não há pausa do usuário (M1)', () => {
    const efeitos = {
      pausar: vi.fn(),
      retomar: vi.fn(),
      abaOculta: vi.fn(),
      abaVisivel: vi.fn(),
    };

    aplicarVisibilidade(true, false, efeitos);
    expect(efeitos.pausar).toHaveBeenCalledTimes(1);
    expect(efeitos.abaOculta).toHaveBeenCalledTimes(1);
    expect(efeitos.retomar).not.toHaveBeenCalled();

    efeitos.pausar.mockClear();
    aplicarVisibilidade(false, true, efeitos);
    expect(efeitos.retomar).not.toHaveBeenCalled();
    expect(efeitos.abaVisivel).toHaveBeenCalledTimes(1);

    aplicarVisibilidade(false, false, efeitos);
    expect(efeitos.retomar).toHaveBeenCalledTimes(1);
  });
});

describe('ganchos do palco', () => {
  it('primeiroFrameApresentado e definirCamera delegam à sessão', () => {
    const alvo = sessao();
    const ganchos = criarGanchosStage(alvo);

    ganchos.primeiroFrameApresentado();
    expect(alvo.primeiroFrameApresentado).toHaveBeenCalledTimes(1);

    ganchos.definirCamera(CAMERA);
    expect(alvo.definirCamera).toHaveBeenCalledWith(CAMERA);
  });

  it('montarEntradaCamera delega à fábrica injetada com alvo, janela, ações e modo', () => {
    const criada = { desmontar: vi.fn() } as unknown as EntradaCamera;
    const montar = vi.fn<MontarEntradaCamera>(() => criada);
    const ganchos = criarGanchosStage(sessao(), { montarEntrada: montar });

    const alvo = { addEventListener: vi.fn() } as unknown as AlvoCamera;
    const janela = { addEventListener: vi.fn() } as unknown as JanelaCamera;
    const acoes = {} as AcoesEntradaCamera;

    const entrada = ganchos.montarEntradaCamera(alvo, janela, acoes, 'fly');
    expect(montar).toHaveBeenCalledWith(alvo, janela, acoes, 'fly');
    expect(entrada).toBe(criada);
  });

  it('apresentarQuadro entrega o frame externo (web/F1.17) sem abrir canal', () => {
    const externo = vi.fn();
    const ganchos = criarGanchosStage(sessao(), { apresentarQuadro: externo });
    const quadro = { frameId: 1, width: 1, height: 1, stride: 4, format: 'rgba8', colorSpace: 'srgb', pixels: new Uint8Array(4) } as QuadroPrevia;
    ganchos.apresentarQuadro(quadro);
    expect(externo).toHaveBeenCalledWith(quadro);
    expect(ganchos.primeiroFrameApresentado).toBeTypeOf('function');
  });
});

describe('formatação do HUD', () => {
  it('resolução usa o sinal × e não aceita valor inválido', () => {
    expect(formatarResolucao(1920, 1080)).toBe('1920×1080');
    expect(formatarResolucao(Number.NaN, -1)).toBe('0×0');
  });

  it('fps é inteiro e nunca vira NaN', () => {
    expect(formatarFps(32.4)).toBe('32 fps');
    expect(formatarFps(Number.NaN)).toBe('0 fps');
  });
});


describe('web sem WebGPU e motivo da prévia (M1/M2)', () => {
  it('M1: `web` com `webgpu: false` não cria Canvas2D — a fábrica nem é chamada', () => {
    const criar = vi.fn(() => ({ desenhar: () => true, redimensionar: () => undefined, destruir: () => undefined, descricao: 'teste' }));
    expect(apresentadorParaStage({ perfil: 'web', webgpu: false }, criar)).toBeNull();
    expect(criar).not.toHaveBeenCalled();
    expect(apresentadorParaStage({ perfil: 'web', webgpu: true }, criar)).not.toBeNull();
    expect(apresentadorParaStage({ perfil: 'desktop', webgpu: false }, criar)).not.toBeNull();
    expect(criar).toHaveBeenCalledTimes(2);
  });

  it('M2: o motivo do fallback aparece no palco para suporte/DV-71', () => {
    expect(markupStage({ capacidades: capacidades({ previa: 'ws', motivoPrevia: 'shm_sem_nome' }) })).toContain('data-motivo-previa="shm_sem_nome"');
    expect(markupStage({ capacidades: capacidades({ previa: 'ws' }) })).not.toContain('data-motivo-previa');
  });
});
