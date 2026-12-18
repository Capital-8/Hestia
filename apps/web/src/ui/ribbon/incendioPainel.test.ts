import { describe, expect, it } from 'vitest';
import { ACTIONS } from './actions/index.ts';
import type { RibbonItem } from './model.ts';
import { painelIncendio } from './sistemas/incendio.ts';

/* Fichas M94 a M98: o painel Incêndio só tem botões que colocam, mostram e conferem; só as placas de sinalização têm sugestão. */

const ids = (items: readonly RibbonItem[]): string[] =>
  items.flatMap((i) => (i.kind === 'action' ? [i.action] : i.kind === 'split' ? ids([i.main, ...i.menu]) : i.kind === 'stack' ? ids(i.items) : []));
// premissa atualizada: liberado pelo dono 12/12 (ferramentas podem estar em pilha ou no "Mais ▾")
const ferramentasDe = (items: readonly RibbonItem[]): string[] =>
  items.flatMap((i) => (i.kind === 'tool' ? [i.tool] : i.kind === 'split' ? ferramentasDe([i.main, ...i.menu]) : i.kind === 'stack' ? ferramentasDe(i.items) : []));

describe('painel Incêndio', () => {
  const todos = ids(painelIncendio().items);

  it('M94: extintores (6 tipos), placas (5) e conferência', () => {
    for (const id of ['incExtintorPqs4', 'incExtintorPqs6', 'incExtintorPqs12', 'incExtintorCo2_4', 'incExtintorCo2_6', 'incExtintorAgua10']) expect(todos).toContain(id);
    for (const id of ['incPlacaSaida', 'incPlacaExtintor', 'incPlacaHidrante', 'incPlacaAlarme', 'incPlacaSeta']) expect(todos).toContain(id);
    expect(todos).not.toContain('incMostrarCobertura');
    expect(todos).toContain('incConferirExtintores');
  });

  it('M95: abrigo, mangotinho, recalque e conferência', () => {
    for (const id of ['incHidranteAbrigo', 'incHidranteMangotinho', 'incHidranteRecalque', 'incConferirHidrantes']) expect(todos).toContain(id);
    expect(todos).not.toContain('incMostrarAlcance');
  });

  it('0.3.0: abrigo de gás, ventilação permanente e suporte de extintor só colocam (sem conferência)', () => {
    for (const id of ['incAbrigoGas1', 'incAbrigoGas2', 'incAbrigoGas4', 'incVentilacaoPar', 'incVentilacaoUnica', 'incSuporteExtintorParede', 'incSuporteExtintorPiso']) expect(todos).toContain(id);
    for (const id of ['incConferirAbrigoGas', 'incConferirVentilacao', 'incConferirSuporteExtintor']) expect(todos).not.toContain(id);
  });

  it('M96: Grade no ambiente (ferramenta) e Conferir chuveiros e detectores', () => {
    // premissa atualizada: liberado pelo dono 12/12 (a grade de chuveiros fica só como "Sprinkler" na pilha)
    const pilha = painelIncendio().items.find((i) => i.kind === 'stack');
    expect(pilha && pilha.kind === 'stack' ? ferramentasDe(pilha.items) : []).toContain('gradeAmbiente');
    expect(ferramentasDe(painelIncendio().items).filter((x) => x === 'gradeAmbiente')).toHaveLength(1);
    expect(todos).toContain('incConferirChuveiros');
  });

  it('M97: dispositivos de alarme e emergência e a conferência', () => {
    for (const id of ['incDetectorFumaca', 'incDetectorTemperatura', 'incAcionador', 'incAvisador', 'incCentralAlarme', 'incBlocoEmergencia', 'incConferirAlarme']) expect(todos).toContain(id);
  });

  it('M98: Rota de fuga (ferramenta), Sugerir placas e Conferir rotas', () => {
    const itens = painelIncendio().items;
    // premissa atualizada: liberado pelo dono 12/12
    const ferramentas = ferramentasDe(itens);
    expect(ferramentas).toContain('rotaFuga');
    expect(todos).toContain('incSugerirPlacas');
    expect(todos).toContain('incConferirRotas');
  });

  it('todo botão tem ação registrada e nenhum sugere ou gera posições', () => {
    // A única sugestão automática é a de placas de sinalização (M98); não são pontos elétricos.
    for (const id of todos.filter((x) => x !== 'incSugerirPlacas')) {
      const def = ACTIONS[id as keyof typeof ACTIONS];
      expect(def, id).toBeDefined();
      expect(JSON.stringify(def.label).toLowerCase(), id).not.toMatch(/sugerir|sugest|suggest|auto|gerar|generate/);
    }
  });
});
