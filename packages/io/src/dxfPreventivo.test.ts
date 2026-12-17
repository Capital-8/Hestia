import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import {
  DXF_LAYER_INCENDIO_CHAMADA,
  DXF_LAYER_INCENDIO_TEXTO,
  dxfPreventivoCamadas,
  dxfPreventivoEntities,
} from './dxfPreventivo.ts';

function cena(...componentes: Component[]): Project {
  const p = createEmptyProject('preventivo');
  const familias: Record<string, Familia> = {};
  for (const id of ['fam_inc_extintor_pqs', 'fam_inc_bloco_emergencia']) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

function comp(id: string, familyId: string, order: number, extra: Partial<Component> = {}): Component {
  return { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra };
}

describe('DXF dos itens do preventivo', () => {
  it('desenha chamada numerada e anotação de emergência em camadas próprias', () => {
    const p = cena(
      comp('ext', 'fam_inc_extintor_pqs', 1, { typeId: 'pqs6' }),
      comp('bloco', 'fam_inc_bloco_emergencia', 2, { values: { nivelIluminacao: 30, potencia: 8, hInst: 2300 } }),
    );
    const ents = dxfPreventivoEntities(p, 'lv_0', { escala: 100 });
    expect(ents.some((e) => e.layer === DXF_LAYER_INCENDIO_CHAMADA && e.kind === 'text' && e.text === '1')).toBe(true);
    expect(ents.some((e) => e.layer === DXF_LAYER_INCENDIO_CHAMADA && e.kind === 'text' && e.text === '2')).toBe(true);
    expect(ents.some((e) => e.layer === DXF_LAYER_INCENDIO_TEXTO && e.kind === 'text' && e.text === 'NI: 30 lx · P: 8 W · H: 2,30 m')).toBe(true);
    expect(dxfPreventivoCamadas(ents)).toEqual([DXF_LAYER_INCENDIO_TEXTO, DXF_LAYER_INCENDIO_CHAMADA]);
  });

  it('respeita ocultos, outro nível e anotação desligada', () => {
    const p = cena(comp('bloco', 'fam_inc_bloco_emergencia', 1, { values: { mostrarAnotacao: false } }));
    expect(dxfPreventivoEntities(p, 'lv_0', { escala: 100, hidden: new Set(['bloco']) })).toEqual([]);
    expect(dxfPreventivoEntities(p, 'lv_1', { escala: 100 })).toEqual([]);
    const textos = dxfPreventivoEntities(p, 'lv_0', { escala: 100 }).flatMap((e) => (e.kind === 'text' ? [e.text] : []));
    expect(textos).toContain('1');
    expect(textos.some((t) => t.startsWith('NI:'))).toBe(false);
  });
});
