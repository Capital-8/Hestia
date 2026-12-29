import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

const IDS = ['fam_inc_extintor_pqs', 'fam_inc_bloco_emergencia', 'fam_inc_placa_saida'] as const;

function comp(id: string, familyId: string, order: number, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId, typeId: familyId === 'fam_inc_placa_saida' ? 'p300' : null,
    levelId: 'lv_0', order, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

function cena(...componentes: Component[]): Project {
  const p = createEmptyProject('preventivo');
  const familias: Record<string, Familia> = {};
  for (const id of IDS) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

const ops = (p: Project, opts: Parameters<typeof componentsPlanOps>[7] = {}) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, opts);

describe('plantas dos itens do preventivo: chamada numerada e anotação de emergência', () => {
  it('numera extintor, bloco de emergência e placa em sequência única, com anotação NI/P/H', () => {
    const p = cena(
      comp('ext', 'fam_inc_extintor_pqs', 1),
      comp('bloco', 'fam_inc_bloco_emergencia', 2),
      comp('placa', 'fam_inc_placa_saida', 3),
    );
    const r = ops(p, { escala: 100 });
    const textos = r.labels.map((l) => l.text);
    expect(textos).toContain('1');
    expect(textos).toContain('2');
    expect(textos).toContain('3');
    expect(textos).toContain('NI: 5 lx · P: 6 W · H: 2,20 m');
  });

  it('a anotação de emergência usa os valores editados e liga/desliga', () => {
    const p = cena(comp('bloco', 'fam_inc_bloco_emergencia', 1, { values: { nivelIluminacao: 30, potencia: 8, hInst: 2300 } }));
    expect(ops(p, { escala: 100 }).labels.map((l) => l.text)).toContain('NI: 30 lx · P: 8 W · H: 2,30 m');

    const q = cena(comp('bloco2', 'fam_inc_bloco_emergencia', 1, { values: { mostrarAnotacao: false } }));
    const textos = ops(q, { escala: 100 }).labels.map((l) => l.text);
    expect(textos.some((t) => t.startsWith('NI:'))).toBe(false);
    expect(textos).toContain('1');
  });

  it('a posição arrastável da chamada muda o número e a anotação', () => {
    const p = cena(comp('bloco', 'fam_inc_bloco_emergencia', 1, { chamadaPlaca: { x: 4, y: 5 } }));
    const r = ops(p, { escala: 100 });
    expect(r.labels.find((l) => l.text === '1')?.at).toEqual({ x: 4, y: 5 });
    expect(r.labels.find((l) => l.text.startsWith('NI:'))?.at).not.toEqual({ x: 4, y: 5 });
  });

  it('item oculto não desenha chamada nem anotação', () => {
    const p = cena(comp('bloco', 'fam_inc_bloco_emergencia', 1));
    const r = componentsPlanOps(p, 'lv_0', LIGHT, new Set(['bloco']), false, 'medium', false, { escala: 100 });
    expect(r.labels).toHaveLength(0);
  });
});
