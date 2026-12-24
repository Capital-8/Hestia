import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeLevel, type Component, type Familia, type Project } from '@hestia/model';
import { trechoDeTubo } from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/*
 * Rejulgamento hidro 031: prumada traçada com a ferramenta Tubo (trecho vertical) aparece em todos os pavimentos que
 * atravessa, com nome do sistema, DN e sentido — não só as famílias marcadoras `fam_prumada_*`.
 */

function projeto(): { p: Project; lv0: string; lv1: string; fam: Familia } {
  const base = createEmptyProject('prumada-tubo-031');
  const lv0 = base.levels[0]!.id;
  const lv1 = makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }).id;
  const fam = structuredClone(familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!);
  return {
    p: { ...base, levels: [...base.levels, makeLevel({ id: lv1, name: 'Pavimento 2', elevation: 3.2 })], componentFamilies: { ...(base.componentFamilies ?? {}), [fam.id]: fam } },
    lv0, lv1, fam,
  };
}

const textos = (p: Project, levelId: string): string[] => componentsPlanOps(p, levelId, LIGHT, undefined, false, 'medium', false, { escala: 100 }).labels.map((l) => l.text);

describe('prumada por tubo na planta (reprovados hidro 031)', () => {
  it('trecho vertical de esgoto aparece no Térreo e no Pavimento 2 com nome, DN e sentido', () => {
    const { p, lv0, lv1, fam } = projeto();
    const tubo = trechoDeTubo([1, 1, 0], [1, 1, 3.6], fam, 100, { id: 'pr_tubo', levelId: lv0 })!;
    p.elements['pr_tubo'] = { ...tubo, mark: '' } as Component;
    for (const lv of [lv0, lv1]) {
      const lista = textos(p, lv);
      const rotulo = lista.find((x) => /Esgoto/.test(x));
      expect(rotulo, `${lv}: ${JSON.stringify(lista)}`).toBeDefined();
      expect(rotulo).toContain('DN 100');
      expect(rotulo).toContain('sobe');
    }
    expect(componentsPlanOps(p, lv1, LIGHT, { has: () => false } as unknown as ReadonlySet<string>, false, 'medium', false, { escala: 100 }).strokes.length).toBeGreaterThan(0);
  });
});
