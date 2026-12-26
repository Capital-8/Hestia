import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, isPlanta, makePlanta, medidaDaEspecie } from '@hestia/model';
import { CATALOGO_VEGETACAO } from '@hestia/render';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { filterTypeChoices } from '../typeSelectorModel.ts';
import { ESPECIE_INICIAL } from '@hestia/tools';
import { ESPECIE_PADRAO, especieOptions, medidaDoCatalogo, medidaNoProjeto } from './opcoesEspecie.ts';
import { misturaDasOpcoes } from './SeletorEspecie.tsx';
import { gravarMedidaEspecie } from './VegetacaoTypeDialog.tsx';

const planta = (id: string, especieId: string) => makePlanta({ id, levelId: editor.project.levels[0]!.id, especieId, at: { x: 0, y: 0 }, altura: 3, copa: 2 });

beforeEach(() => {
  editor.store.load(createEmptyProject());
});

describe('espécies na lista padrão de tipos', () => {
  it('agrupa pelo porte e acha sem acento, em qualquer idioma ou pelo nome científico', () => {
    const todas = especieOptions(editor.project, 'pt');
    expect(new Set(todas.map((e) => e.family)).size).toBeGreaterThan(2);
    for (const busca of ['ipe', 'fluminensis']) expect(filterTypeChoices(todas, busca).length).toBeGreaterThan(0);
  });

  it('a espécie fora da biblioteca aparece quando o projeto a usa', () => {
    const ids = (usadas?: string[]): string[] => especieOptions(editor.project, 'pt', usadas).map((e) => e.id);
    const fora = CATALOGO_VEGETACAO.find((sp) => !ids().includes(sp.id))!.id;
    expect(ids([fora])).toContain(fora);
    expect(ids([fora])).toHaveLength(ids().length + 1);
  });
});

describe('editar tipo de vegetação', () => {
  const nova = { altura: 4.2, copa: 2.6 };

  it('grava as medidas no projeto; as já colocadas só mudam quando pedido', () => {
    editor.store.exec({ type: 'addPlanta', planta: planta('p1', 'clusia') });
    gravarMedidaEspecie('clusia', nova, false, 'x');
    expect(medidaNoProjeto(editor.project, 'clusia')).toEqual(nova);
    expect(editor.project.elements['p1']).toMatchObject({ altura: 3, copa: 2 });
    gravarMedidaEspecie('clusia', nova, true, 'x');
    expect(editor.project.elements['p1']).toMatchObject(nova);
  });

  it('é um passo de desfazer só, e não mexe em outra espécie', () => {
    editor.store.exec({ type: 'addPlanta', planta: planta('p1', 'clusia') });
    editor.store.exec({ type: 'addPlanta', planta: planta('p2', 'ipe_amarelo') });
    gravarMedidaEspecie('clusia', nova, true, 'x');
    expect(editor.project.elements['p2']).toMatchObject({ altura: 3, copa: 2 });
    editor.store.undo();
    expect(medidaNoProjeto(editor.project, 'clusia')).toEqual(medidaDoCatalogo('clusia'));
    expect(Object.values(editor.project.elements).filter(isPlanta).every((e) => e.altura === 3)).toBe(true);
  });

  it('voltar às medidas do catálogo tira a exceção do arquivo', () => {
    gravarMedidaEspecie('clusia', nova, false, 'x');
    gravarMedidaEspecie('clusia', medidaDoCatalogo('clusia'), false, 'x');
    expect(editor.project.settings.medidasVegetacao).toBeUndefined();
  });

  it('a ferramenta ativa e a mistura do pincel seguem o tipo editado', () => {
    useUi.setState((s) => ({ options: { ...s.options, plantaEspecieId: 'clusia', pincelMistura: [{ especieId: 'clusia', peso: 2, altura: 1, copa: 1 }] } }));
    gravarMedidaEspecie('clusia', nova, false, 'x');
    const o = useUi.getState().options;
    expect(o).toMatchObject({ plantaAltura: nova.altura, plantaCopa: nova.copa });
    expect(misturaDasOpcoes(editor.project, o)).toEqual([{ especieId: 'clusia', peso: 2, ...nova }]);
  });

  it('sem nada escolhido, a ferramenta planta com a medida que o painel mostra', () => {
    expect(ESPECIE_INICIAL).toEqual({ especieId: ESPECIE_PADRAO, ...medidaDoCatalogo(ESPECIE_PADRAO) });
    expect(misturaDasOpcoes(editor.project, {} as never)).toEqual([{ especieId: ESPECIE_PADRAO, peso: 1, ...medidaDoCatalogo(ESPECIE_PADRAO) }]);
    gravarMedidaEspecie(ESPECIE_PADRAO, nova, false, 'x');
    expect(misturaDasOpcoes(editor.project, {} as never)[0]).toMatchObject(nova);
  });

  it('medida inválida no arquivo cai na do catálogo', () => {
    const cat = medidaDoCatalogo('clusia');
    for (const ruim of [{ altura: -1, copa: 1 }, { altura: NaN, copa: 1 }, { altura: 2 } as never]) {
      expect(medidaDaEspecie({ settings: { medidasVegetacao: { clusia: ruim } } }, 'clusia', cat)).toEqual(cat);
    }
  });
});
