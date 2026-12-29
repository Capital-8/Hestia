import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  estatisticasIndiceNiveis,
  levelAbove,
  levelElevation,
  makeLevel,
  makeWall,
  ProjectStore,
  viewRangeOf,
  zerarEstatisticasIndiceNiveis,
} from './index.ts';

function comNiveis(): ReturnType<typeof createEmptyProject> {
  const p = createEmptyProject('Índice de níveis');
  p.levels = [
    makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0, viewRange: { top: 2.8, cut: 1.2, bottom: -1, depth: -1.5, direction: 'down' } }),
    makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3.25 }),
    makeLevel({ id: 'lv_2', name: 'Cobertura', elevation: -2.5 }),
  ];
  return p;
}

describe('levelElevation com mapa por nível', () => {
  it('devolve as elevações e faixas de vista atuais, inclusive em lista de níveis não ordenada', () => {
    const p = comNiveis();
    expect(levelElevation(p, 'lv_0')).toBe(0);
    expect(levelElevation(p, 'lv_1')).toBe(3.25);
    expect(levelElevation(p, 'lv_2')).toBe(-2.5);
    expect(levelElevation(p, 'lv_inexistente')).toBe(0);
    expect(viewRangeOf(p, 'lv_0')).toEqual({ top: 2.8, cut: 1.2, bottom: -1, depth: -1.5, direction: 'down' });
    // Nível sem faixa própria no objeto construído à mão cai no padrão; ausente também.
    expect(viewRangeOf(p, 'lv_inexistente').cut).toBe(viewRangeOf(createEmptyProject(), 'lv_0').cut);
    expect(levelAbove(p, 'lv_2')).toBe(p.levels[0]);
    expect(levelAbove(p, 'lv_0')).toBe(p.levels[1]);
    expect(levelAbove(p, 'lv_1')).toBeNull();
  });

  it('reaproveita o mapa entre consultas e edições de elementos; refaz só quando a lista/objeto de nível muda', () => {
    const p = comNiveis();
    zerarEstatisticasIndiceNiveis();
    for (let i = 0; i < 1000; i++) {
      expect(levelElevation(p, i % 2 === 0 ? 'lv_1' : 'lv_2')).toBe(i % 2 === 0 ? 3.25 : -2.5);
    }
    expect(estatisticasIndiceNiveis().montagens).toBe(1);

    const store = new ProjectStore(p);
    expect(levelElevation(store.project, 'lv_1')).toBe(3.25);
    expect(estatisticasIndiceNiveis().montagens).toBe(1);
    // Edição de parede troca o objeto de projeto mas compartilha o mesmo array de níveis.
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: store.project.defaults.wallTypeId, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }) });
    expect(levelElevation(store.project, 'lv_1')).toBe(3.25);
    expect(estatisticasIndiceNiveis().montagens).toBe(1);
    // Mudar a cota cria um array novo de níveis: mapa novo; o projeto antigo guarda o valor antigo.
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 4 }) });
    expect(levelElevation(store.project, 'lv_1')).toBe(4);
    expect(levelElevation(p, 'lv_1')).toBe(3.25);
    expect(estatisticasIndiceNiveis().montagens).toBe(2);
  });

  it('lista mutada no lugar: acrescentar, trocar nível e mudar cota são refletidos', () => {
    const p = comNiveis();
    expect(levelElevation(p, 'lv_1')).toBe(3.25);
    const lista = p.levels;
    // Mudar a cota do próprio objeto é lido direto do objeto guardado no mapa.
    lista[1]!.elevation = 3.5;
    expect(levelElevation(p, 'lv_1')).toBe(3.5);
    // Trocar o objeto na mesma posição invalida a validação posicional.
    lista[0] = makeLevel({ id: 'lv_0', name: 'Térreo novo', elevation: 0.25 });
    expect(levelElevation(p, 'lv_0')).toBe(0.25);
    // Acrescentar id novo obriga a montar o mapa de novo.
    lista.push(makeLevel({ id: 'lv_3', name: 'Novo', elevation: 9 }));
    expect(levelElevation(p, 'lv_3')).toBe(9);
    expect(levelElevation(p, 'lv_1')).toBe(3.5);
    // Remover torna o id ausente (0).
    lista.splice(1, 1);
    expect(levelElevation(p, 'lv_1')).toBe(0);
    expect(levelElevation(p, 'lv_2')).toBe(-2.5);
  });
});
