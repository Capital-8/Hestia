import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, estatisticasTabelaFerros, makeColumn, zerarEstatisticasTabelaFerros } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useI18n } from '../../editor/i18n.ts';
import { TabelaFerrosPainel } from './TabelaFerrosPainel.tsx';
import { useTabelaFerrosUi } from './tabelaFerrosStore.ts';

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Tabela de ferros'));
  s.exec({
    type: 'upsertColumnType',
    columnType: {
      ...s.project.columnTypes!['ct_conc_20x40']!,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' },
      ],
    },
  });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  return s;
}

afterEach(() => {
  useTabelaFerrosUi.setState({ aberto: false });
  useI18n.setState({ lang: 'pt' });
});

describe('painel Tabela de ferros: fechado não calcula; aberto lista e reaproveita cache', () => {
  it('fechado não chama a geração; aberto lista posições e resumo nos 7 idiomas', () => {
    const s = projeto();
    editor.load(s.project, 'tabela.hestia.json');
    useTabelaFerrosUi.setState({ aberto: false });
    zerarEstatisticasTabelaFerros();
    expect(renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: false }))).toBe('');
    expect(estatisticasTabelaFerros()).toEqual({ geracoes: 0, reusos: 0 });

    useTabelaFerrosUi.setState({ aberto: true });
    const html = renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: true }));
    expect(html).toContain('Tabela de ferros');
    expect(html).toContain('P1');
    expect(html).toContain('N1');
    expect(html).toContain('N2');
    expect(html).toContain('Resumo de aço');
    expect(html).toContain('Exportar CSV');
    expect(html).toContain('Colocar na prancha');
    const ger = estatisticasTabelaFerros().geracoes;
    expect(ger).toBe(1);
    // Re-render com o mesmo projeto reaproveita o cache do elemento.
    renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: true }));
    expect(estatisticasTabelaFerros().geracoes).toBe(ger);
    expect(estatisticasTabelaFerros().reusos).toBeGreaterThan(0);
  });

  it('mover um elemento recalcula só ele no painel', () => {
    const s = projeto();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P2' }) });
    editor.load(s.project, 'tabela.hestia.json');
    useTabelaFerrosUi.setState({ aberto: true });
    zerarEstatisticasTabelaFerros();
    renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: true }));
    expect(estatisticasTabelaFerros().geracoes).toBe(2);
    editor.store.exec({ type: 'updateElements', ids: ['c1'], patch: { at: { x: 1, y: 1 } } });
    renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: true }));
    expect(estatisticasTabelaFerros()).toMatchObject({ geracoes: 3 });
  });

  it('os textos do painel existem nos sete idiomas', () => {
    const s = projeto();
    editor.load(s.project, 'tabela.hestia.json');
    useTabelaFerrosUi.setState({ aberto: true });
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      useI18n.setState({ lang });
      const html = renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: true }));
      expect(html).toContain('P1');
      expect(html).not.toContain('tf_titulo');
    }
  });
});
