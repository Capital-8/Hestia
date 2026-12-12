import { describe, expect, it } from 'vitest';
import { FAMILIA_ARMARIO, createEmptyProject, type Component, type Project } from '@hestia/model';
import type { ContextMenuCtx } from '../editor/contextMenu.ts';
import { t } from '../editor/i18n.ts';
import { comComponente, ID_EDITAR_SISTEMA } from './componenteMenu.ts';

/*
 * "Editar sistema" no menu de uma peça/tubo: aparece quando o componente tem sistema, com submenu quando ele participa de mais de
 * um. A entrada sai antes de "Excluir", como as demais ações de componente.
 */

const S1 = 'sis_1';
const S2 = 'sis_2';

const componente = (ligacoes?: Component['ligacoes']): Component => ({
  id: 'c1',
  kind: 'component',
  familyId: FAMILIA_ARMARIO.id,
  typeId: 'A60',
  levelId: 'lv_0',
  order: 1,
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: 'c1',
  ...(ligacoes ? { ligacoes } : {}),
});

const projeto = (c: Component): Project => {
  const p = createEmptyProject('t');
  p.componentFamilies = { [FAMILIA_ARMARIO.id]: structuredClone(FAMILIA_ARMARIO) };
  p.sistemasMep = {
    [S1]: { id: S1, nome: 'Esgoto', dominio: 'esgoto' },
    [S2]: { id: S2, nome: 'Ventilação', dominio: 'ventilacao' },
  };
  p.elements[c.id] = c;
  return p;
};

const ctx: ContextMenuCtx = {
  view: 'plan',
  tool: 'select',
  selectionKinds: ['component'],
  hasSelection: true,
  singleType: true,
  recent: [],
  last: null,
  canSelectPrevious: false,
  propsOpen: false,
  browserOpen: false,
  lang: 'pt',
  reveal: false,
  singleCategory: null,
  hasHidden: false,
  hasClip: false,
  canCopy: false,
};

const menu = (c: Component): ReturnType<typeof comComponente> => {
  const p = projeto(c);
  return comComponente([{ id: 'delete', label: 'Excluir' }], ctx, 'pt', [c], p.componentFamilies, p);
};

describe('menu de componente: editar sistema', () => {
  it('oferece "Editar sistema" quando a peça tem sistema, antes de Excluir', () => {
    const c = componente({ a: { componenteId: 'x', ligacaoId: 'a', sistemaId: S1 } });
    const entradas = menu(c);
    const i = entradas.findIndex((e) => e.id === ID_EDITAR_SISTEMA);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(entradas[i]?.label).toBe(t('pt', 'sis_modo_entrar'));
    expect(entradas.findIndex((e) => e.id === 'delete')).toBeGreaterThan(i);
    expect(entradas[i]?.children).toBeUndefined();
  });

  it('com dois sistemas, abre um submenu com o nome de cada um', () => {
    const c = componente({
      a: { componenteId: 'x', ligacaoId: 'a', sistemaId: S1 },
      b: { componenteId: 'y', ligacaoId: 'b', sistemaId: S2 },
    });
    const entrada = menu(c).find((e) => e.id === ID_EDITAR_SISTEMA);
    expect(entrada?.children?.map((x) => x.label)).toEqual(['Esgoto', 'Ventilação']);
    expect(entrada?.children?.[0]?.id).toBe(`${ID_EDITAR_SISTEMA}:${S1}`);
  });

  it('não oferece a entrada quando a peça não tem sistema', () => {
    expect(menu(componente()).some((e) => e.id === ID_EDITAR_SISTEMA)).toBe(false);
  });
});
