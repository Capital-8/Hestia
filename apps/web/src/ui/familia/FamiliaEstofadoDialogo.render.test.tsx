import { FAMILIA_ARMARIO } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { useI18n } from '../../editor/i18n.ts';
import { FamiliaEstofadoDialogo } from './FamiliaEstofadoDialogo.tsx';
import { useFamilia } from './familiaStore.ts';

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useFamilia.getState().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  useFamilia.getState().set({ dialogo: 'estofado' });
});

describe('painel de estofado', () => {
  const render = (): string => renderToStaticMarkup(createElement(FamiliaEstofadoDialogo));

  it('abre na janela do kit com as predefinições e a prévia 3D', () => {
    const html = render();
    expect(html.match(/kit-janela/g)?.length).toBe(1);
    for (const nome of ['Almofada de assento', 'Almofada de encosto', 'Travesseiro', 'Colchão', 'Pufe redondo']) expect(html).toContain(nome);
    expect(html).toContain('Prévia 3D do estofado');
    expect(html).toContain('<canvas');
    expect(html).toContain('Tecido Linho');
    expect(html).toContain('Criar estofado');
  });

  it('usa só controles do kit, sem input number nem select cru', () => {
    const html = render();
    expect(html).not.toContain('type="number"');
    expect(html).not.toContain('type="checkbox"');
    const selects = [...html.matchAll(/<select\b[^>]*>/g)].map((m) => m[0]);
    expect(selects.every((s) => s.includes('kit-lista'))).toBe(true);
  });
});
