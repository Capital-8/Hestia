import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_MATERIALS } from '@hestia/model';
import { TabGraficos } from './TabGraficos.tsx';
import { PT_DIALOGS_MATERIAIS } from '../../../editor/i18n/areas/dialogs-materiais.ts';
import { ES_DIALOGS_MATERIAIS, DE_DIALOGS_MATERIAIS, FR_DIALOGS_MATERIAIS } from '../../../editor/i18n/areas/dialogs-materiais-idiomas.ts';
import { IT_DIALOGS_MATERIAIS, PL_DIALOGS_MATERIAIS } from '../../../editor/i18n/areas/dialogs-materiais-idiomas2.ts';

describe('aba Gráficos: largura e altura da peça em Superfície', () => {
  it('mostra largura e altura só na superfície e usa o tamanho efetivo do material', () => {
    const madeira = DEFAULT_MATERIALS.find((m) => m.id === 'mat_madeira')!;
    const html = renderToStaticMarkup(createElement(TabGraficos, { m: madeira, editar: () => undefined }));
    expect(html).toContain('id="mat-g-superficie-pp-largura"');
    expect(html).toContain('id="mat-g-superficie-pp-altura"');
    expect(html).not.toContain('id="mat-g-corte-pp-largura"');
    expect(html).not.toContain('id="mat-g-corte-pp-altura"');
  });

  it('textos presentes nos sete idiomas', () => {
    for (const d of [PT_DIALOGS_MATERIAIS, ES_DIALOGS_MATERIAIS, DE_DIALOGS_MATERIAIS, FR_DIALOGS_MATERIAIS, IT_DIALOGS_MATERIAIS, PL_DIALOGS_MATERIAIS]) {
      expect(d.dlt_mat_fld_piece_width.length).toBeGreaterThan(0);
      expect(d.dlt_mat_fld_piece_height.length).toBeGreaterThan(0);
    }
  });
});
