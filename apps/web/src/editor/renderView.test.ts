import { describe, expect, it, vi } from 'vitest';
import type { OpenView } from './openViews.ts';
import {
  abrirGaleriaRender,
  atalhoGlobalNaViewRender,
  chromeDoEditorVisivel,
  fecharAbaRender,
  fecharGaleriaRender,
  larguraPainel,
  renderViewAtiva,
  teclaDaViewRender,
  useRenderView,
  type RenderViewActions,
} from './renderView.ts';

const PLAN: OpenView = { kind: 'plan', levelId: 'lv_0' };
const RENDER: OpenView = { kind: 'render' };

describe('shell da view Render', () => {
  it('só é ativa com a aba aberta (fechar a aba não deixa o editor escondido)', () => {
    expect(renderViewAtiva({ view: 'render', openViews: [PLAN, RENDER] })).toBe(true);
    expect(renderViewAtiva({ view: 'render', openViews: [PLAN] })).toBe(false);
    expect(renderViewAtiva({ view: 'plan', openViews: [PLAN, RENDER] })).toBe(false);
  });

  it('docks, opções, gizmos e controles de edição não são visíveis na view Render', () => {
    expect(chromeDoEditorVisivel('render')).toBe(false);
    expect(chromeDoEditorVisivel('plan')).toBe(true);
    expect(chromeDoEditorVisivel('3d')).toBe(true);
  });

  it('o store da casca não é zerado ao sair e voltar (mesma sessão de painel/navegação)', () => {
    useRenderView.setState((s) => ({ navMode: 'fly', panel: { ...s.panel, advanced: true } }));
    expect(useRenderView.getState().navMode).toBe('fly');
    expect(useRenderView.getState().panel.advanced).toBe(true);
  });
});

describe('atalhos globais com a view Render ativa (A2)', () => {
  it('Ctrl/Cmd + S/Z/Y, F1 e ? continuam do app', () => {
    const tecla = (key: string, mod = false) => ({ key, ctrlKey: mod, metaKey: false, altKey: false });
    expect(atalhoGlobalNaViewRender(tecla('s', true))).toBe(true);
    expect(atalhoGlobalNaViewRender(tecla('Z', true))).toBe(true);
    expect(atalhoGlobalNaViewRender(tecla('y', true))).toBe(true);
    expect(atalhoGlobalNaViewRender(tecla('F1'))).toBe(true);
    expect(atalhoGlobalNaViewRender(tecla('?'))).toBe(true);
    expect(atalhoGlobalNaViewRender(tecla('s'))).toBe(false);
    expect(atalhoGlobalNaViewRender(tecla('w'))).toBe(false);
  });
});

describe('galeria × pausa manual (M6)', () => {
  it('abrir/fechar a galeria não força retomada; a sessão decide a pausa', () => {
    const acoes = { enquadrar: vi.fn(), reporCamera: vi.fn(), capturar: vi.fn(), pausar: vi.fn(), retomar: vi.fn(), abrirGaleria: vi.fn(), fecharGaleria: vi.fn() };
    useRenderView.setState({ actions: acoes, gallery: false, paused: true });
    abrirGaleriaRender();
    expect(acoes.abrirGaleria).toHaveBeenCalledTimes(1);
    expect(useRenderView.getState().paused).toBe(true);
    fecharGaleriaRender();
    expect(acoes.fecharGaleria).toHaveBeenCalledTimes(1);
    expect(useRenderView.getState().paused).toBe(true);
    useRenderView.setState({ actions: null, paused: false });
  });
});


describe('teclado e fechamento com still (M7/A3/M3)', () => {
  it('M7: Ctrl+S num campo do painel é do app; desfazer/refazer continuam do campo', () => {
    const tecla = (key: string, mod = false) => ({ key, ctrlKey: mod, metaKey: false, altKey: false });
    expect(teclaDaViewRender(tecla('s', true), true)).toBe('prevent');
    expect(teclaDaViewRender(tecla('S', true), true)).toBe('prevent');
    expect(teclaDaViewRender(tecla('z', true), true)).toBe('ignorar');
    expect(teclaDaViewRender(tecla('y', true), true)).toBe('ignorar');
    expect(teclaDaViewRender(tecla('s', true), false)).toBe('prevent');
    expect(teclaDaViewRender(tecla('?'), true)).toBe('ignorar');
    expect(teclaDaViewRender(tecla('w'), false)).toBe('ignorar');
  });

  it('A3: fechar com still vivo pede confirmação e só encerra se o usuário aceitar', () => {
    const acoes = (precisa: boolean, fecharSessao: () => void): RenderViewActions => ({
      enquadrar: () => undefined,
      reporCamera: () => undefined,
      capturar: () => undefined,
      pausar: () => undefined,
      retomar: () => undefined,
      precisaConfirmacaoFechamento: () => precisa,
      fecharSessao,
    });
    let fechou = 0;
    useRenderView.setState({ actions: acoes(true, () => { fechou += 1; }), gallery: true });
    expect(fecharAbaRender(() => false)).toBe(false);
    expect(fechou).toBe(0);
    expect(fecharAbaRender(() => true)).toBe(true);
    expect(fechou).toBe(1);
    expect(useRenderView.getState().gallery).toBe(false);

    useRenderView.setState({ actions: acoes(false, () => { fechou += 1; }) });
    let perguntou = false;
    expect(fecharAbaRender(() => { perguntou = true; return false; })).toBe(true);
    expect(perguntou).toBe(false);
    expect(fechou).toBe(2);
    useRenderView.setState({ actions: null });
  });

  it('M3: a largura do painel fica presa a 280–420 px', () => {
    expect(larguraPainel(320)).toBe(320);
    expect(larguraPainel(100)).toBe(280);
    expect(larguraPainel(900)).toBe(420);
    expect(larguraPainel(Number.NaN)).toBe(320);
  });
});
