import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeEspalhamento, makePlanta, makeTrepadeira, makeWall, ProjectStore, type Planta } from '@hestia/model';
import { estatisticasVegetacao, plantasDoProjeto, zerarEstatisticasVegetacao } from '@hestia/engine';
import { makeEnv, P, tool } from './testEnv.ts';
import { pickVegetacaoAt, vegetacaoIdsInBox } from './vegetacaoPick.ts';
import type { PlantaTool, PincelTool } from './vegetacaoTool.ts';
import type { SelectTool } from './selectTool.ts';
import type { PreviewItem } from './types.ts';

const mistura = [{ especieId: 'clusia', peso: 1, altura: 2, copa: 1.5 }];

function cenarioGrande() {
  const store = new ProjectStore(createEmptyProject('Interação vegetação'));
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: -5 }, b: { x: 6, y: -5 } }) });
  store.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e1', levelId: 'lv_0', forma: 'regiao',
      tracado: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }],
      mistura, densidade: 2, distanciaMinima: 0.3, semente: 5,
    }),
  });
  store.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e2', levelId: 'lv_0', forma: 'regiao',
      tracado: [{ x: 100, y: 0 }, { x: 110, y: 0 }, { x: 110, y: 10 }, { x: 100, y: 10 }],
      mistura, densidade: 2, distanciaMinima: 0.3, semente: 9,
    }),
  });
  store.exec({ type: 'addPlanta', planta: makePlanta({ id: 'px', levelId: 'lv_0', especieId: 'clusia', at: { x: 70, y: 70 }, altura: 2, copa: 1.5 }) });
  store.exec({ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 't1', levelId: 'lv_0', hostId: 'w1', especieId: 'clusia' }) });
  return store;
}

const tem = (items: PreviewItem[], pred: (i: PreviewItem) => boolean): boolean => items.some(pred);
const destaque = (items: PreviewItem[], id: string): boolean =>
  tem(items, (i) => i.kind === 'highlight' && i.ids.includes(id));

beforeEach(() => zerarEstatisticasVegetacao());

describe('fluidez das interações com vegetação em cenário grande', () => {
  it('hover, clique e janela do Selecionar são espaciais e não regeneram plantas', () => {
    const store = cenarioGrande();
    const ctx = makeEnv(store);
    const plantas = plantasDoProjeto(store.project, 'lv_0');
    expect(plantas.length).toBeGreaterThan(2000);
    const alvo = plantas.find((q) => q.origem === 'espalhamento' && q.id.startsWith('e1#'))!;
    const sel = tool('select', ctx.env) as SelectTool;

    zerarEstatisticasVegetacao();
    sel.move(P(alvo.at.x, alvo.at.y));
    expect(destaque(sel.preview(), 'e1')).toBe(true);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    sel.down(P(alvo.at.x, alvo.at.y));
    sel.up(P(alvo.at.x, alvo.at.y));
    expect(ctx.sel()).toContain('e1');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    // Janela pequena em torno de outra planta de e1 (longe de e2): seleciona o espalhamento.
    const outra = plantas.filter((q) => q.origem === 'espalhamento' && q.id.startsWith('e1#'))[Math.floor(plantas.length / 2)]!;
    ctx.env.setSelection([]);
    sel.move(P(outra.at.x - 1, outra.at.y - 1));
    sel.down(P(outra.at.x - 1, outra.at.y - 1));
    sel.drag(P(outra.at.x + 1, outra.at.y + 1));
    sel.up(P(outra.at.x + 1, outra.at.y + 1));
    expect(ctx.sel()).toContain('e1');
    expect(ctx.sel()).not.toContain('e2');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
  });

  it('ativar e desativar as ferramentas, prévia ao vivo e inserir não regeneram os espalhamentos', () => {
    const store = cenarioGrande();
    const ctx = makeEnv(store);
    plantasDoProjeto(store.project, 'lv_0');

    zerarEstatisticasVegetacao();
    const planta = tool('planta', ctx.env) as PlantaTool;
    planta.move(P(75, 70));
    expect(planta.preview().length).toBeGreaterThan(0);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    planta.click(P(75, 70));
    planta.cancel();
    const nova = Object.values(store.project.elements).find((e): e is Planta => e.kind === 'planta' && e.id !== 'px')!;
    expect(nova).toBeDefined();
    plantasDoProjeto(store.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    zerarEstatisticasVegetacao();
    const pincel = tool('pincel', ctx.env) as PincelTool;
    pincel.move(P(20, 20));
    expect(pincel.preview().length).toBeGreaterThan(0);
    pincel.cancel();
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    zerarEstatisticasVegetacao();
    const trep = tool('trepadeira', ctx.env);
    trep.move(P(3, -5));
    expect(destaque(trep.preview(), 'w1')).toBe(true);
    trep.cancel();
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
  });

  it('arrastar a planta pelo Selecionar move só ela e não recalcula os espalhamentos', () => {
    const store = cenarioGrande();
    const ctx = makeEnv(store);
    plantasDoProjeto(store.project, 'lv_0');
    ctx.env.setSelection(['px']);
    const sel = tool('select', ctx.env) as SelectTool;

    zerarEstatisticasVegetacao();
    sel.move(P(70, 70));
    sel.down(P(70, 70));
    sel.drag(P(71, 70));
    sel.up(P(71, 70));
    expect((store.project.elements.px as Planta).at.x).toBeCloseTo(71, 6);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    plantasDoProjeto(store.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
  });

  it('editar propriedades de uma planta/trepadeira ou de um espalhamento recalcula só o espalhamento alterado', () => {
    const store = cenarioGrande();
    plantasDoProjeto(store.project, 'lv_0');

    zerarEstatisticasVegetacao();
    store.exec({ type: 'updatePlanta', id: 'px', patch: { altura: 3, giro: 0.4 } });
    store.exec({ type: 'updateTrepadeira', id: 't1', patch: { cobertura: 0.5 } });
    plantasDoProjeto(store.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    zerarEstatisticasVegetacao();
    store.exec({ type: 'updateEspalhamento', id: 'e2', patch: { variacaoEscala: 0.1 } });
    plantasDoProjeto(store.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(1);

    // O outro espalhamento não foi regenerado: consultar/capturar e a janela usam o índice/memo.
    zerarEstatisticasVegetacao();
    const alvo = plantasDoProjeto(store.project, 'lv_0').find((q) => q.origem === 'espalhamento' && q.id.startsWith('e1#'))!;
    expect(pickVegetacaoAt(store.project, 'lv_0', alvo.at, 0.01)).toBeTruthy();
    expect(vegetacaoIdsInBox(store.project, 'lv_0', alvo.at, { x: alvo.at.x + 2, y: alvo.at.y + 2 })).toContain('e1');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
  });

  it('desfazer e refazer não regeneram espalhamentos; inserir e mover um não recalcula os outros', () => {
    const store = cenarioGrande();
    plantasDoProjeto(store.project, 'lv_0');

    store.exec({ type: 'updateEspalhamento', id: 'e1', patch: { variacaoEscala: 0.05 } });
    plantasDoProjeto(store.project, 'lv_0');
    zerarEstatisticasVegetacao();
    store.undo();
    plantasDoProjeto(store.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    store.redo();
    plantasDoProjeto(store.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    // Inserir e mover uma planta nova não refaz o sorteio dos espalhamentos existentes.
    zerarEstatisticasVegetacao();
    store.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p2', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 80, y: 70 }, altura: 8, copa: 6 }) });
    store.exec({ type: 'transform', ids: ['p2'], transform: { kind: 'translate', d: { x: 2, y: 1 } } });
    const depois = plantasDoProjeto(store.project, 'lv_0');
    expect(depois.find((q) => q.id === 'p2')!.at).toEqual({ x: 82, y: 71 });
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
  });
});
