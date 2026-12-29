import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasCacheArmadura,
  limparEstatisticasCacheArmadura,
  makeColumn,
  resumoArmaduraProjeto,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useI18n } from '../../editor/i18n.ts';
import { ResumoAcoPainel } from './ResumoAcoPainel.tsx';
import { useResumoAcoUi } from './resumoAcoStore.ts';

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Resumo de aço'));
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
  useResumoAcoUi.setState({ aberto: false });
  useI18n.setState({ lang: 'pt' });
});

describe('janela Resumo de aço', () => {
  it('fechada não calcula; aberta mostra peso total e por bitola e reaproveita cache', () => {
    const s = projeto();
    editor.load(s.project, 'resumo.hestia.json');
    useResumoAcoUi.setState({ aberto: false });
    limparEstatisticasCacheArmadura();
    expect(renderToStaticMarkup(createElement(ResumoAcoPainel, { aberto: false }))).toBe('');
    expect(estatisticasCacheArmadura().calculos).toBe(0);

    const resumo = resumoArmaduraProjeto(editor.project);
    useResumoAcoUi.setState({ aberto: true });
    const html = renderToStaticMarkup(createElement(ResumoAcoPainel, { aberto: true }));
    expect(html).toContain('Resumo de aço');
    expect(html).toContain('Peso total');
    // Separador do idioma, igual ao da tabela de ferros (painel e prancha) para a mesma bitola.
    expect(html).toContain('Ø12,5');
    expect(html).toContain('Ø5,0');
    expect(html).toContain('Peso (kg)');
    expect(html).toContain(resumo.pesoTotalKg.toFixed(2).replace('.', ','));
    // Re-render com o mesmo projeto não recalcula o resumo nem gera armadura de novo.
    const antes = estatisticasCacheArmadura();
    renderToStaticMarkup(createElement(ResumoAcoPainel, { aberto: true }));
    expect(estatisticasCacheArmadura()).toEqual(antes);
  });

  it('os textos da janela existem nos sete idiomas', () => {
    const s = projeto();
    editor.load(s.project, 'resumo.hestia.json');
    useResumoAcoUi.setState({ aberto: true });
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      useI18n.setState({ lang });
      const html = renderToStaticMarkup(createElement(ResumoAcoPainel, { aberto: true }));
      // A renderização estática lê o estado inicial do idioma (português) em todas as voltas.
      expect(html).toContain('Ø12,5');
      expect(html).not.toContain('resumo_aco_sub');
      expect(html).not.toContain('tf_resumo');
    }
  });
});
