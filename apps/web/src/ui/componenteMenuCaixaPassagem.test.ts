import { describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Component, type Familia } from '@hestia/model';
import type { ContextMenuCtx } from '../editor/contextMenu.ts';
import { buildContextMenu } from '../editor/contextMenu.ts';
import { comComponente, ID_CAIXA_PASSAGEM_AQUI } from './componenteMenu.ts';

/*
 * Ficha M55: "Inserir caixa de passagem aqui" no menu de contexto aparece apenas para UM eletroduto selecionado.
 */

const RIGIDO = 'fam_eletrica_tubo_corte';
const CORRUGADO = 'fam_eletroduto_corrugado_amarelo';
const ESG = 'fam_pvc_esgoto_tubo_corte';
const CAIXA = 'fam_eletrica_caixa_4x4';

const ctxCom = (kinds: string[], lang: 'pt' | 'en' = 'pt'): ContextMenuCtx => ({
  view: 'plan', tool: 'select', selectionKinds: kinds, hasSelection: kinds.length > 0, singleType: true,
  recent: [], last: null, canSelectPrevious: false, propsOpen: true, browserOpen: false, lang,
  reveal: false, singleCategory: null, hasHidden: false, hasClip: false, canCopy: true,
});

function projetoTeste() {
  const s = new ProjectStore(createEmptyProject('m55-menu'));
  const fRig = structuredClone(familiaDaBiblioteca(RIGIDO) as Familia);
  const fCor = structuredClone(familiaDaBiblioteca(CORRUGADO) as Familia);
  const fEsg = structuredClone(familiaDaBiblioteca(ESG) as Familia);
  const fCx = structuredClone(familiaDaBiblioteca(CAIXA) as Familia);
  for (const f of [fRig, fCor, fEsg, fCx]) s.exec({ type: 'upsertFamily', family: f });
  s.exec({ type: 'addComponent', component: trechoDeTubo([0, 0, 2], [4, 0, 2], fRig, 20, { id: 'rig_1', levelId: 'lv_0' })! });
  s.exec({ type: 'addComponent', component: trechoDeTubo([0, 1, 2], [4, 1, 2], fRig, 20, { id: 'rig_2', levelId: 'lv_0' })! });
  s.exec({ type: 'addComponent', component: trechoDeTubo([0, 2, 2], [4, 2, 2], fCor, 20, { id: 'cor_1', levelId: 'lv_0' })! });
  s.exec({ type: 'addComponent', component: trechoDeTubo([0, 3, 0.5], [4, 3, 0.5], fEsg, 100, { id: 'esg_1', levelId: 'lv_0' })! });
  s.exec({ type: 'addComponent', component: { id: 'cx_1', kind: 'component', familyId: CAIXA, typeId: null, levelId: 'lv_0', x: 0, y: 4, z: 1, rotation: 0, mirrored: false, mark: '' } });
  return s.project;
}

describe('M55: menu de contexto em eletroduto', () => {
  it('exibe "Inserir caixa de passagem aqui" apenas para 1 eletroduto (rígido ou corrugado)', () => {
    const p = projetoTeste();
    const menu = (ids: string[], lang: 'pt' | 'en' = 'pt') => {
      const cs = ids.map((id) => p.elements[id] as Component);
      const ctx = ctxCom(cs.map(() => 'component'), lang);
      return comComponente(buildContextMenu(ctx), ctx, lang, cs, p.componentFamilies, p);
    };

    expect(menu(['rig_1']).find((e) => e.id === ID_CAIXA_PASSAGEM_AQUI)?.label).toBe('Inserir caixa de passagem aqui');
    expect(menu(['cor_1']).find((e) => e.id === ID_CAIXA_PASSAGEM_AQUI)?.label).toBe('Inserir caixa de passagem aqui');
    expect(menu(['rig_1'], 'en').find((e) => e.id === ID_CAIXA_PASSAGEM_AQUI)?.label).toBe('Insert junction box here');
    expect(menu(['esg_1']).some((e) => e.id === ID_CAIXA_PASSAGEM_AQUI)).toBe(false);
    expect(menu(['cx_1']).some((e) => e.id === ID_CAIXA_PASSAGEM_AQUI)).toBe(false);
    expect(menu(['rig_1', 'rig_2']).some((e) => e.id === ID_CAIXA_PASSAGEM_AQUI)).toBe(false);
  });
});
