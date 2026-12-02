import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makePlanView, makeWall } from '@hestia/model';
import { editor } from './controller.ts';
import { viewKey } from './openViews.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';
import { activateView, closeTab, openFaceStudioTab, tabOf } from './viewTabActions.ts';
import { abrirGaleriaRender, useRenderView } from './renderView.ts';
import { definirRenderHabilitadoParaTeste, avisoRenderEmBreve } from './recursos.ts';
import { useI18n } from './i18n.ts';

/** Projeto vazio e opções padrão: o modo de perímetro abre pela ferramenta Piso. */
function iniciar(): void {
  useUi.setState({ options: DEFAULT_OPTIONS });
  editor.load(createEmptyProject(), 'teste.hestia.json');
}

describe('activateView com o modo de perímetro aberto', () => {
  // O Render está desligado na 0.2.7; os testes das abas Render valem com ele ligado (0.2.8).
  beforeEach(() => { definirRenderHabilitadoParaTeste(true); iniciar(); });
  afterEach(() => definirRenderHabilitadoParaTeste(null));

  it('navegação recusada pelo modo não acrescenta a aba', () => {
    editor.setTool('floor');
    const antes = useUi.getState().openViews;
    activateView({ kind: '3d' });
    expect(useUi.getState().view).toBe('plan');
    expect(useUi.getState().openViews).toEqual(antes);
  });

  it('sem o modo, a navegação é aceita e a aba entra', () => {
    activateView({ kind: '3d' });
    expect(useUi.getState().view).toBe('3d');
    expect(useUi.getState().openViews).toContainEqual({ kind: '3d' });
  });

  it('abrir a planta de cobertura de um nível põe a aba de cobertura, distinta da de piso', () => {
    const { levelId } = useUi.getState();
    activateView({ kind: 'plan', levelId });
    activateView({ kind: 'plan', levelId, planKind: 'roof' });
    expect(useUi.getState().planKind).toBe('roof');
    expect(useUi.getState().openViews).toEqual([{ kind: 'plan', levelId }, { kind: 'plan', levelId, planKind: 'roof' }]);
  });

  it('reabrir a vista já ativa com o modo aberto ainda garante a aba', () => {
    editor.setTool('floor');
    const { levelId } = useUi.getState();
    useUi.setState({ openViews: [] });
    activateView({ kind: 'plan', levelId });
    expect(useUi.getState().openViews).toEqual([{ kind: 'plan', levelId }]);
  });

  it('Renderizar abre exatamente uma aba Render, mesmo repetindo a ação', () => {
    activateView({ kind: 'render' });
    activateView({ kind: 'render' });
    expect(useUi.getState().view).toBe('render');
    expect(useUi.getState().openViews.filter((v) => v.kind === 'render')).toHaveLength(1);
    expect(tabOf(editor.project, { kind: 'render' })).toEqual({ icon: 'render', label: 'Render' });
  });

  it('fechar a aba Render devolve o editor à planta e reabrir preserva o estado da casca', () => {
    activateView({ kind: 'render' });
    useRenderView.setState({ navMode: 'fly', paused: true });
    closeTab({ kind: 'render' });
    expect(useUi.getState().view).toBe('plan');
    expect(useUi.getState().openViews.some((v) => v.kind === 'render')).toBe(false);
    activateView({ kind: 'render' });
    expect(useRenderView.getState().navMode).toBe('fly');
    expect(useRenderView.getState().paused).toBe(true);
  });

  it('A3: fechar a aba com still vivo só acontece depois da confirmação', () => {
    activateView({ kind: 'render' });
    let fechou = 0;
    useRenderView.setState({
      actions: {
        enquadrar: () => undefined,
        reporCamera: () => undefined,
        capturar: () => undefined,
        pausar: () => undefined,
        retomar: () => undefined,
        precisaConfirmacaoFechamento: () => true,
        fecharSessao: () => { fechou += 1; },
      },
    });
    const global = globalThis as { confirm?: (mensagem: string) => boolean };
    const antes = global.confirm;
    global.confirm = () => false;
    try {
      closeTab({ kind: 'render' });
      expect(useUi.getState().openViews.some((v) => v.kind === 'render')).toBe(true);
      expect(fechou).toBe(0);

      global.confirm = () => true;
      closeTab({ kind: 'render' });
      expect(useUi.getState().openViews.some((v) => v.kind === 'render')).toBe(false);
      expect(fechou).toBe(1);
    } finally {
      global.confirm = antes;
      useRenderView.setState({ actions: null });
    }
  });

  it('a galeria abre a view Render e cai no modo galeria', () => {
    useRenderView.setState({ gallery: false });
    activateView({ kind: 'render' });
    abrirGaleriaRender();
    expect(useUi.getState().view).toBe('render');
    expect(useRenderView.getState().gallery).toBe(true);
    expect(useRenderView.getState().paused).toBe(true);
  });

  it('aba de planta de disciplina: nome com a disciplina, ativa e fecha deixando a padrão', () => {
    const p = createEmptyProject();
    p.planViews = [makePlanView({ id: 'pv_e', levelId: 'lv_0', name: 'Fôrmas', discipline: 'estrutura' })];
    editor.load(p, 'teste.hestia.json');
    const pv = { kind: 'plan', levelId: 'lv_0', planViewId: 'pv_e' } as const;
    expect(tabOf(editor.project, pv)).toEqual({ icon: 'plan', label: 'Fôrmas · Estrutura' });
    activateView(pv);
    expect(useUi.getState().planViewId).toBe('pv_e');
    expect(useUi.getState().openViews.map(viewKey)).toEqual(['plan:lv_0', 'pv:pv_e']);
    closeTab(pv);
    expect(useUi.getState().planViewId).toBeNull();
    expect(useUi.getState().openViews.map(viewKey)).toEqual(['plan:lv_0']);
  });

  it('openFaceStudioTab abre a aba do estúdio da face quando o elemento existe e é pintável', () => {
    editor.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
    openFaceStudioTab('w1', 'sideExt', 'all');
    expect(useUi.getState().view).toBe('face');
    expect(useUi.getState().faceView).toEqual({ elementId: 'w1', face: 'sideExt', layer: 'all' });
    expect(tabOf(editor.project, { kind: 'face', elementId: 'w1', face: 'sideExt', layer: 'all' })).toEqual({ icon: 'elevation', label: 'Face · sideExt' });
    expect(tabOf(editor.project, { kind: 'face', elementId: 'missing', face: 'sideExt', layer: 'all' })).toBeNull();
  });
});

describe('activateView com o Render desligado na versão', () => {
  beforeEach(() => { definirRenderHabilitadoParaTeste(false); iniciar(); });
  afterEach(() => definirRenderHabilitadoParaTeste(null));

  it('abrir o Render não faz nada: sem aba, vista inalterada e aviso na barra de status', () => {
    const antes = useUi.getState().openViews;
    activateView({ kind: 'render' });
    expect(useUi.getState().view).toBe('plan');
    expect(useUi.getState().openViews).toEqual(antes);
    expect(useUi.getState().status).toBe(avisoRenderEmBreve(useI18n.getState().lang));
  });

  it('as outras vistas continuam abrindo', () => {
    activateView({ kind: '3d' });
    expect(useUi.getState().view).toBe('3d');
  });

  it('o aviso existe nos sete idiomas e não cai no inglês fora de en', () => {
    const textos = (['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const).map((l) => avisoRenderEmBreve(l));
    expect(new Set(textos).size).toBe(7);
    expect(textos[0]).toBe('Render em tempo real chega na versão 0.2.8');
  });
});
