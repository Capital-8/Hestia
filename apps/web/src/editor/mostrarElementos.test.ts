import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildOpeningSchedule } from '@hestia/engine';
import { fitBox } from '@hestia/render';
import { projetoDeTeste } from '../ui/dialogs/tabela/projetoTeste.ts';
import { editor } from './controller.ts';
import { caixaEmPlanta, mostrarElementos } from './mostrarElementos.ts';
import { useUi } from './state.ts';

const p = projetoDeTeste();
const [terreo, superior] = p.levels;
const tela = { cx: 0, cy: 0, zoom: 10, width: 800, height: 600 };
const paredes = Object.values(p.elements).filter((e) => e.kind === 'wall');
const paredeDe = (nivel: string) => paredes.find((w) => w.levelId === nivel)!;

beforeEach(() => {
  editor.store.load(projetoDeTeste());
  editor.selectLevel(terreo!.id);
  useUi.setState({ dialog: 'schedule', selection: [], status: '' });
});
afterEach(() => useUi.setState({ dialog: null, selection: [] }));

describe('clicar na linha de uma tabela', () => {
  it('seleciona o elemento, fecha a janela e abre o nível dele', () => {
    const w = paredeDe(superior!.id);
    expect(mostrarElementos([w.id])).toBe(true);
    expect(useUi.getState()).toMatchObject({ selection: [w.id], levelId: superior!.id, view: 'plan', dialog: null });
  });

  it('na vista 3D volta para a planta', () => {
    editor.setView('3d');
    mostrarElementos([paredeDe(terreo!.id).id]);
    expect(useUi.getState().view).toBe('plan');
  });

  it('não mexe na vista quando a peça já está inteira na tela', () => {
    const w = paredeDe(terreo!.id);
    const caixa = caixaEmPlanta(p, [w.id])!;
    const v = fitBox(tela, caixa);
    editor.setViewport(v);
    mostrarElementos([w.id]);
    expect(editor.viewport()).toEqual(v);
  });

  it('fora da tela centraliza sem mudar o zoom; maior que a tela, afasta', () => {
    const w = paredeDe(terreo!.id);
    const c = caixaEmPlanta(p, [w.id])!;
    editor.setViewport({ ...tela, cx: 500, cy: 500, zoom: 20 });
    mostrarElementos([w.id]);
    expect(editor.viewport()).toMatchObject({ cx: (c.minX + c.maxX) / 2, cy: (c.minY + c.maxY) / 2, zoom: 20 });
    editor.setViewport({ ...tela, cx: 500, cy: 500, zoom: 4000 });
    mostrarElementos([w.id]);
    expect(editor.viewport()!.zoom).toBeLessThan(4000);
  });

  it('linha de portas e janelas leva todas as peças dela', () => {
    const linhas = buildOpeningSchedule(p).rows;
    const linha = linhas.find((r) => r.count > 1)!;
    expect(linha.ids).toHaveLength(linha.count);
    for (const id of linha.ids) expect(p.elements[id]).toMatchObject({ typeId: linha.typeId });
    expect(linhas.reduce((n, r) => n + r.ids.length, 0)).toBe(Object.values(p.elements).filter((e) => e.kind === 'door' || e.kind === 'window').length);
    mostrarElementos(linha.ids);
    expect(useUi.getState().selection).toEqual(linha.ids);
  });

  it('peças em dois níveis ficam todas selecionadas, com aviso, no nível atual', () => {
    const ids = [paredeDe(superior!.id).id, paredeDe(terreo!.id).id];
    mostrarElementos(ids);
    expect(useUi.getState()).toMatchObject({ selection: ids, levelId: terreo!.id });
    expect(useUi.getState().status).toBe('2 selecionadas, 1 em outros níveis');
  });

  it('a caixa de comando acompanha a seleção: a dica da parede não fica com portas selecionadas', () => {
    mostrarElementos([paredeDe(terreo!.id).id]);
    expect(useUi.getState().prompt).toContain('Num nó');
    mostrarElementos(buildOpeningSchedule(p).rows.find((r) => r.count > 1)!.ids);
    expect(useUi.getState().prompt).toBeNull();
  });

  it('elemento que não existe mais só avisa e mantém a janela', () => {
    expect(mostrarElementos(['nao_existe'])).toBe(false);
    expect(useUi.getState()).toMatchObject({ dialog: 'schedule', selection: [] });
  });

  it('toda família das tabelas tem caixa em planta', () => {
    // A rampa sintética do projeto de teste não tem trechos calculados: sem geometria não há o que enquadrar.
    for (const kind of ['wall', 'floor', 'ceiling', 'slab', 'roof', 'stair', 'column', 'beam', 'footing', 'door', 'window', 'room']) {
      const e = Object.values(p.elements).find((x) => x.kind === kind);
      if (e) expect(caixaEmPlanta(p, [e.id]), kind).not.toBeNull();
    }
  });
});
