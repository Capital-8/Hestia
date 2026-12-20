import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeWall, type Component, type Familia } from '@hestia/model';

const espiao = vi.hoisted(() => ({ quantitativos: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    linhasQuantitativoPreventivoCompleto: (...a: Parameters<typeof m.linhasQuantitativoPreventivoCompleto>) => {
      espiao.quantitativos += 1;
      return m.linhasQuantitativoPreventivoCompleto(...a);
    },
  };
});

import { editor } from '../../editor/controller.ts';
import { useI18n } from '../../editor/i18n.ts';
import { QuantitativoPreventivo } from './QuantitativoPreventivo.tsx';
import { usePreventivoUi } from './preventivoStore.ts';
import {
  estatisticasLinhasPreventivoPainel,
  linhasDoPreventivo,
  zerarEstatisticasLinhasPreventivoPainel,
} from './quantitativoPreventivo.ts';

function projeto() {
  const base = createEmptyProject('preventivo');
  const familia = structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs') as Familia);
  base.componentFamilies = { [familia.id]: familia };
  base.elements.c1 = {
    id: 'c1', kind: 'component', familyId: familia.id, typeId: 'pqs6', levelId: 'lv_0', order: 2,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: '',
  } as Component;
  base.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
  return base;
}

afterEach(() => {
  usePreventivoUi.setState({ quantitativoAberto: false });
  useI18n.setState({ lang: 'pt' });
});

describe('janela QuantitativoPreventivo: fechada não calcula; aberta reaproveita fontes iguais', () => {
  it('fechada não chama o quantitativo; parede não invalida e mover componente invalida', () => {
    useI18n.setState({ lang: 'pt' });
    editor.load(projeto(), 'preventivo.hestia.json');
    usePreventivoUi.setState({ quantitativoAberto: false });
    espiao.quantitativos = 0;
    zerarEstatisticasLinhasPreventivoPainel();

    expect(renderToStaticMarkup(createElement(QuantitativoPreventivo))).toBe('');
    expect(espiao.quantitativos).toBe(0);
    expect(estatisticasLinhasPreventivoPainel()).toEqual({ calculos: 0, acertos: 0 });

    // A janela aberta usa o mesmo memo: primeiro cálculo e repique por fontes iguais.
    linhasDoPreventivo(editor.project, 'pt');
    expect(espiao.quantitativos).toBe(1);
    expect(estatisticasLinhasPreventivoPainel()).toEqual({ calculos: 1, acertos: 0 });

    editor.store.exec({ type: 'updateElements', ids: ['w1'], patch: { height: 3.1 } });
    linhasDoPreventivo(editor.project, 'pt');
    expect(espiao.quantitativos).toBe(1);
    expect(estatisticasLinhasPreventivoPainel()).toEqual({ calculos: 1, acertos: 1 });

    editor.store.exec({ type: 'updateComponent', id: 'c1', patch: { x: 2 } });
    linhasDoPreventivo(editor.project, 'pt');
    expect(espiao.quantitativos).toBe(2);
    expect(estatisticasLinhasPreventivoPainel()).toEqual({ calculos: 2, acertos: 1 });
  });
});
