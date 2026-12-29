import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeEspalhamento, makePlanta, ProjectStore, type Espalhamento, type Planta } from '@hestia/model';
import { estatisticasVegetacao, plantasDoProjeto, plantasDoEspalhamento, zerarEstatisticasVegetacao } from './vegetacao.ts';

const mistura = [{ especieId: 'clusia', peso: 1, altura: 2, copa: 1.5 }];

function cenario(plantas: number): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Fluidez'));
  const lado = Math.sqrt(plantas / 2);
  const densidade = (plantas / (lado * lado)) * 1.1;
  s.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e1', levelId: 'lv_0', forma: 'regiao',
      tracado: [{ x: 0, y: 0 }, { x: lado, y: 0 }, { x: lado, y: lado }, { x: 0, y: lado }],
      mistura, densidade, distanciaMinima: 0.3, semente: 7,
    }),
  });
  s.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e2', levelId: 'lv_0', forma: 'pincelada',
      tracado: [{ x: -5, y: 0 }, { x: -5, y: 4 }],
      mistura, densidade: 0.8, distanciaMinima: 0.3, raio: 1, semente: 11,
    }),
  });
  return s;
}

beforeEach(() => zerarEstatisticasVegetacao());

describe('fluidez da vegetação em projeto grande (2.000–10.000 plantas)', () => {
  it('gera cada espalhamento uma vez e não recalcula os outros ao inserir ou mover uma planta', () => {
    const s = cenario(4000);
    const p0 = s.project;
    const lista0 = plantasDoProjeto(p0, 'lv_0');
    expect(lista0.length).toBeGreaterThanOrEqual(2000);
    expect(lista0.length).toBeLessThanOrEqual(10000);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(2);

    // Selecionar, passar o mouse ou redesenhar o mesmo projeto não gera de novo.
    zerarEstatisticasVegetacao();
    expect(plantasDoProjeto(p0, 'lv_0')).toBe(lista0);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    // Inserir uma planta isolada não recalcula nenhum espalhamento existente.
    zerarEstatisticasVegetacao();
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'px', levelId: 'lv_0', especieId: 'clusia', at: { x: 2, y: 2 }, altura: 2, copa: 1.5 }) });
    const lista1 = plantasDoProjeto(s.project, 'lv_0');
    expect(lista1.length).toBe(lista0.length + 1);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    // Mover e editar as propriedades da planta inserida também não recalculam os outros.
    zerarEstatisticasVegetacao();
    s.exec({ type: 'transform', ids: ['px'], transform: { kind: 'translate', d: { x: 3, y: 1 } } });
    expect((s.project.elements.px as Planta).at).toEqual({ x: 5, y: 3 });
    expect(plantasDoProjeto(s.project, 'lv_0').length).toBe(lista0.length + 1);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    zerarEstatisticasVegetacao();
    s.exec({ type: 'updatePlanta', id: 'px', patch: { altura: 3.5, copa: 2.2, giro: 0.5 } });
    expect(plantasDoProjeto(s.project, 'lv_0').length).toBe(lista0.length + 1);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    // Editar as propriedades de UM espalhamento recalcula só ele.
    zerarEstatisticasVegetacao();
    s.exec({ type: 'updateEspalhamento', id: 'e1', patch: { densidade: (s.project.elements.e1 as Espalhamento).densidade * 1.05 } });
    const lista2 = plantasDoProjeto(s.project, 'lv_0');
    expect(lista2.length).toBeGreaterThan(lista0.length);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(1);

    // Desfazer e refazer não regeneram os espalhamentos: o histórico devolve projetos com os mesmos objetos.
    zerarEstatisticasVegetacao();
    s.undo();
    plantasDoProjeto(s.project, 'lv_0');
    s.redo();
    plantasDoProjeto(s.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
  });

  it('plantasDoEspalhamento devolve a mesma lista memoizada e o teto de tempo fica folgado', () => {
    const s = cenario(6000);
    const e = s.project.elements.e1 as Espalhamento;
    const t0 = performance.now();
    const a = plantasDoEspalhamento(s.project, e);
    const b = plantasDoEspalhamento(s.project, e);
    for (let i = 0; i < 20; i++) plantasDoProjeto(s.project, 'lv_0');
    const ms = performance.now() - t0;
    expect(a.length).toBeGreaterThan(5000);
    expect(b).toBe(a);
    console.log(`vegetação 6000 plantas: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(4000);
  }, 120_000);
});
