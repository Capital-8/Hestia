import { beforeEach, describe, expect, it } from 'vitest';
import { BIBLIOTECA_BASE, BIBLIOTECA_MEP, createEmptyProject, type Component, type Project } from '@hestia/model';
import { editor } from './controller.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';
import { tagAllNotTagged, untaggedCountsByCategory } from './tagActions.ts';

/*
 * "Etiquetar todos" com as categorias elétricas e hidráulicas (G4 da vistoria de 11/12): a contagem e a etiqueta leem a
 * família do componente, gravam na vista ativa e não repetem a etiqueta. Valores literais.
 */

function familia(id: string) {
  const f = [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP].find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function componente(p: Project, id: string, familyId: string): Component {
  const c = { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id } as Component;
  p.elements[id] = c;
  return c;
}

function iniciar(ids: string[]): Project {
  const p = createEmptyProject('tags-mep');
  for (const id of ids) {
    const f = familia(id);
    (p.componentFamilies ??= {})[f.id] = f;
  }
  editor.load(p, 'teste.hestia.json');
  useUi.setState({ view: 'plan', levelId: 'lv_0', sectionId: null, selection: [], hover: null, options: DEFAULT_OPTIONS, planKind: 'floor', areaPlanId: null, planViewId: null });
  return p;
}

describe('Etiquetar todos: categorias MEP', () => {
  beforeEach(() => { useUi.setState({ options: DEFAULT_OPTIONS }); });

  it('conta tomada, interruptor, luminária, quadro, caixa, eletroduto, tubo e louça pelos componentes da vista', () => {
    const p = iniciar(['fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_luz_plafon', 'fam_quadro_distribuicao_eletrico', 'fam_caixa_4x2', 'fam_eletroduto_rigido', 'fam_pvc_esgoto_tubo_corte', 'fam_vaso_sanitario']);
    componente(p, 't1', 'fam_tomada_2p_t');
    componente(p, 'i1', 'fam_interruptor_simples');
    componente(p, 'l1', 'fam_luz_plafon');
    componente(p, 'q1', 'fam_quadro_distribuicao_eletrico');
    componente(p, 'c1', 'fam_caixa_4x2');
    componente(p, 'e1', 'fam_eletroduto_rigido');
    componente(p, 'tu1', 'fam_pvc_esgoto_tubo_corte');
    componente(p, 'v1', 'fam_vaso_sanitario');
    const counts = untaggedCountsByCategory();
    expect(counts).toMatchObject({
      mepTomada: 1,
      mepInterruptor: 1,
      mepLuminaria: 1,
      mepQuadro: 1,
      mepCaixa: 1,
      mepEletroduto: 1,
      mepTubo: 1,
      mepLouca: 1,
    });
  });

  it('etiqueta só as categorias escolhidas e a segunda chamada não duplica', () => {
    const p = iniciar(['fam_tomada_2p_t', 'fam_quadro_distribuicao_eletrico']);
    componente(p, 't1', 'fam_tomada_2p_t');
    componente(p, 'q1', 'fam_quadro_distribuicao_eletrico');
    expect(tagAllNotTagged({ categories: new Set(['mepTomada']) })).toBe(1);
    const tags = editor.project.levels[0]!.tags ?? [];
    expect(tags.map((t) => t.hostId)).toEqual(['t1']);
    // O quadro continua sem etiqueta; a tomada já está etiquetada e não entra de novo.
    expect(untaggedCountsByCategory()).toMatchObject({ mepQuadro: 1 });
    expect(untaggedCountsByCategory().mepTomada).toBeUndefined();
    expect(tagAllNotTagged({ categories: new Set(['mepTomada']) })).toBe(0);
    expect(tagAllNotTagged({ categories: new Set(['mepQuadro']) })).toBe(1);
  });

  it('sem categorias, etiqueta também os componentes MEP (como o resto dos elementos)', () => {
    const p = iniciar(['fam_tomada_2p_t']);
    componente(p, 't1', 'fam_tomada_2p_t');
    expect(tagAllNotTagged()).toBe(1);
    expect((editor.project.levels[0]!.tags ?? []).map((t) => t.hostId)).toEqual(['t1']);
  });
});
