import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeEspalhamento, makePlanta, ProjectStore } from '@hestia/model';
import { estatisticasVegetacao, zerarEstatisticasVegetacao } from '@hestia/engine';
import { Vegetacao3d } from './vegetacao3d.ts';

const mistura = [{ especieId: 'clusia', peso: 1, altura: 2, copa: 1.5 }];
const semOcultos = new Set<string>();

function cenario(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('3D vegetação'));
  store.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e1', levelId: 'lv_0', forma: 'regiao',
      tracado: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }],
      mistura, densidade: 2, distanciaMinima: 0.3, semente: 5,
    }),
  });
  return store;
}

beforeEach(() => zerarEstatisticasVegetacao());

describe('Vegetacao3d fluida em cenário grande (instâncias, undo/redo e câmera)', () => {
  it('inserir, mover, desfazer e refazer não regeneram o espalhamento nem reconstroem sem mudança', () => {
    const store = cenario();
    const v3 = new Vegetacao3d();
    zerarEstatisticasVegetacao();
    const t0 = performance.now();
    expect(v3.atualizar(store.project, semOcultos, true)).toBe(true);
    expect(v3.instancias).toBeGreaterThan(2000);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(1);
    zerarEstatisticasVegetacao();
    // Mesma cena (pan/zoom da câmera não chama update de vegetação): não reconstrói.
    expect(v3.atualizar(store.project, semOcultos, true)).toBe(false);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    const base = v3.instancias;
    zerarEstatisticasVegetacao();
    store.exec({ type: 'addPlanta', planta: makePlanta({ id: 'px', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 2, y: 2 }, altura: 8, copa: 6 }) });
    expect(v3.atualizar(store.project, semOcultos, true)).toBe(true);
    expect(v3.instancias).toBe(base + 1);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    zerarEstatisticasVegetacao();
    store.exec({ type: 'transform', ids: ['px'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    expect(v3.atualizar(store.project, semOcultos, true)).toBe(true);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    zerarEstatisticasVegetacao();
    store.undo();
    store.undo();
    expect(v3.atualizar(store.project, semOcultos, true)).toBe(true);
    expect(v3.instancias).toBe(base);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    zerarEstatisticasVegetacao();
    store.redo();
    store.redo();
    expect(v3.atualizar(store.project, semOcultos, true)).toBe(true);
    expect(v3.instancias).toBe(base + 1);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    const ms = performance.now() - t0;
    console.log(`3D vegetação (${base} plantas): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(5000);
  }, 120_000);
});
