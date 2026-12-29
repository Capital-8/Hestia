import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeColumn } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useI18n } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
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
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P2' }) });
  return s;
}

afterEach(() => {
  useTabelaFerrosUi.setState({ aberto: false });
  useI18n.setState({ lang: 'pt' });
  useUi.setState({ selection: [] });
});

describe('painel Tabela de ferros: escolha por elemento, total por elemento e tabela dos pesos', () => {
  it('mostra a escolha por elemento, o total de cada elemento e o quadro Tabela dos pesos com botão próprio', () => {
    const s = projeto();
    editor.load(s.project, 'tabela.hestia.json');
    useUi.setState({ selection: ['c1'] });
    useTabelaFerrosUi.setState({ aberto: true });
    const html = renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: true }));
    expect(html).toContain('tf-escopo');
    expect(html).toContain('P1');
    expect(html).toContain('P2');
    expect(html).toContain('Total P1');
    expect(html).toContain('data-tabela-pesos="1"');
    expect(html).toContain('Tabela dos pesos');
    expect(html).toContain('Colocar tabela dos pesos na prancha');
    // A seleção inicial do modelo restringe a tabela a P1.
    const tabelaHtml = html.slice(html.indexOf('data-tabela-ferros="1"'), html.indexOf('data-tabela-pesos="1"'));
    expect(tabelaHtml).toContain('P1');
    expect(tabelaHtml).not.toContain('P2');

    // Sem seleção, a tabela geral traz o total de cada elemento.
    useUi.setState({ selection: [] });
    const geral = renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: true }));
    expect(geral).toContain('Total P1');
    expect(geral).toContain('Total P2');
  });

  it('os textos novos aparecem nos sete idiomas', () => {
    const s = projeto();
    editor.load(s.project, 'tabela.hestia.json');
    useTabelaFerrosUi.setState({ aberto: true });
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      useI18n.setState({ lang });
      const html = renderToStaticMarkup(createElement(TabelaFerrosPainel, { aberto: true }));
      expect(html).not.toContain('tf_tabela_pesos');
      expect(html).not.toContain('tf_colocar_pesos');
      expect(html).not.toContain('tf_escopo_dica');
      expect(html).toContain('data-tabela-pesos="1"');
    }
  });
});
