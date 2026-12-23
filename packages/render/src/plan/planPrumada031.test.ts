import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeLevel, type Component, type Familia, type Project } from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/*
 * Ficha hidro-aparelhos (031), P1: a prumada de 0 a 3,6 m fica no Térreo (lv_0) e atravessa o Pavimento 2 (lv_1, cota 3,2 m);
 * ela aparece também na planta do Pavimento 2, com nome, DN e sentido (sobe/desce). Acima do topo não aparece.
 */

function projeto(): { p: Project; lv0: string; lv1: string } {
  const base = createEmptyProject('prumada-031');
  const lv0 = base.levels[0]!.id;
  const lv1 = makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }).id;
  const familia = structuredClone(familiaDaBiblioteca('fam_prumada_esgoto')!);
  const p: Project = {
    ...base,
    levels: [...base.levels, makeLevel({ id: lv1, name: 'Pavimento 2', elevation: 3.2 })],
    componentFamilies: { ...(base.componentFamilies ?? {}), [familia.id]: familia },
  };
  return { p, lv0, lv1 };
}

function prumada(p: Project, lv0: string, id: string, extra: Partial<Component> = {}): void {
  p.elements[id] = {
    id,
    kind: 'component',
    familyId: 'fam_prumada_esgoto',
    typeId: 'dn100',
    levelId: lv0,
    order: 1,
    x: 2,
    y: 1,
    z: 0,
    rotation: 0,
    mirrored: false,
    values: { A: 3600, DN: 100, L: 100, P: 100 },
    mark: '',
    ...extra,
  } as Component;
}

const ops = (p: Project, levelId: string) => componentsPlanOps(p, levelId, LIGHT, undefined, false, 'medium', false, { escala: 100 });
const textos = (p: Project, levelId: string): string[] => ops(p, levelId).labels.map((l) => l.text);

describe('prumada em todos os pavimentos que atravessa (031 P1)', () => {
  it('0 a 3,6 m aparece no Térreo e no Pavimento 2 (3,2 m), com nome, DN 100 e sobe', () => {
    const { p, lv0, lv1 } = projeto();
    prumada(p, lv0, 'pr_esg');
    const noTerreo = textos(p, lv0);
    const noPav2 = textos(p, lv1);
    for (const lista of [noTerreo, noPav2]) {
      const rotulo = lista.find((t) => /Prumada de esgoto/.test(t));
      expect(rotulo, JSON.stringify(lista)).toBeDefined();
      expect(rotulo).toContain('DN 100');
      expect(rotulo).toContain('sobe');
    }
    // O anel da prumada é desenhado no pavimento de cima (traço do tubo vertical).
    expect(ops(p, lv1).strokes.length).toBeGreaterThan(0);
  });

  it('prumada que termina antes da laje do Pavimento 2 não aparece lá', () => {
    const { p, lv0, lv1 } = projeto();
    prumada(p, lv0, 'pr_curta', { values: { A: 2500, DN: 100, L: 100, P: 100 } });
    expect(textos(p, lv1)).toEqual([]);
    expect(textos(p, lv0).some((t) => /Prumada de esgoto/.test(t) && /DN 100/.test(t))).toBe(true);
  });

  it('prumada invertida (eixo local para baixo) mostra "desce"', () => {
    const { p, lv0 } = projeto();
    prumada(p, lv0, 'pr_desce', { inclinacao: [Math.PI, 0] });
    expect(textos(p, lv0).some((t) => /Prumada de esgoto/.test(t) && t.includes('desce'))).toBe(true);
  });

  it('o marcador da família é o mesmo que a biblioteca oferece (fam_prumada_*)', () => {
    const f: Familia | undefined = familiaDaBiblioteca('fam_prumada_esgoto');
    expect(f?.ligacoes?.length).toBe(2);
  });
});
