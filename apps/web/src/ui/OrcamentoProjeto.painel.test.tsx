import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { familiaDaBiblioteca, makeWall, type Component, type Familia, type Project } from '@hestia/model';

const espiao = vi.hoisted(() => ({ orcamentos: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    orcamentoDoProjeto: (...a: Parameters<typeof m.orcamentoDoProjeto>) => {
      espiao.orcamentos += 1;
      return m.orcamentoDoProjeto(...a);
    },
  };
});

import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { OrcamentoProjeto, useOrcamento } from './OrcamentoProjeto.tsx';
import { estatisticasOrcamentoPainel, orcamentoDoProjetoMemo, zerarEstatisticasOrcamentoPainel } from './orcamentoProjeto.ts';
import { createEmptyProject } from '@hestia/model';

function projeto(): Project {
  const p = createEmptyProject('painel');
  const familia = structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs') as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.c1 = {
    id: 'c1', kind: 'component', familyId: familia.id, typeId: 'pqs6', levelId: 'lv_0', order: 2,
    x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: '',
  } as Component;
  p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
  return p;
}

afterEach(() => {
  useOrcamento.setState({ aberta: false });
  useI18n.setState({ lang: 'pt' });
});

describe('painel Orçamento do projeto: fechado não calcula; aberto reaproveita por fontes', () => {
  it('fechado não chama o orçamento; mudar parede reaproveita e mover componente recalcula', () => {
    useI18n.setState({ lang: 'pt' });
    editor.load(projeto(), 'painel.hestia.json');
    useOrcamento.setState({ aberta: false });
    espiao.orcamentos = 0;
    zerarEstatisticasOrcamentoPainel();

    expect(renderToStaticMarkup(createElement(OrcamentoProjeto))).toBe('');
    expect(espiao.orcamentos).toBe(0);
    expect(estatisticasOrcamentoPainel()).toEqual({ calculos: 0, acertos: 0 });

    // O corpo aberto usa o mesmo memo do painel: primeiro cálculo, depois reaproveita fontes iguais.
    orcamentoDoProjetoMemo(editor.project, null);
    expect(espiao.orcamentos).toBe(1);
    expect(estatisticasOrcamentoPainel()).toEqual({ calculos: 1, acertos: 0 });

    // Edição que não toca em componentes (parede) reaproveita o orçamento da mesma versão.
    editor.store.exec({ type: 'updateElements', ids: ['w1'], patch: { height: 3.1 } });
    orcamentoDoProjetoMemo(editor.project, null);
    expect(espiao.orcamentos).toBe(1);
    expect(estatisticasOrcamentoPainel()).toEqual({ calculos: 1, acertos: 1 });

    // Mover um componente troca a fonte relevante e recalcula.
    editor.store.exec({ type: 'updateComponent', id: 'c1', patch: { x: 2 } });
    orcamentoDoProjetoMemo(editor.project, null);
    expect(espiao.orcamentos).toBe(2);
    expect(estatisticasOrcamentoPainel()).toEqual({ calculos: 2, acertos: 1 });
    useOrcamento.setState({ aberta: false });
  });

  it('os textos do painel continuam nos sete idiomas (sem texto novo solto)', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      expect(dic.mov_orcamento?.trim(), lang).toBeTruthy();
    }
  });
});
