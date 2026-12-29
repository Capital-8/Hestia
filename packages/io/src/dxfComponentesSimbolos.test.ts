import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, createEmptyProject, type Component, type ConjuntoSimbolos, type Familia, type Project } from '@hestia/model';
import { DXF_LAYER_COMPONENTE, dxfComponentEntities } from './dxfComponentes.ts';

const familiaDe = (id: string): Familia => {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};

const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1,
  x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});

describe('DXF dos componentes: preenchimento do desenho do conjunto', () => {
  it('preenchimento vira HATCH sólido na camada COMPONENTES, na cor do traço', () => {
    const familia = familiaDe('fam_tomada_2p_t');
    const p = createEmptyProject('dxf-simbolo');
    p.componentFamilies = { [familia.id]: familia };
    p.elements.c1 = comp('c1', familia.id);
    const conjunto: ConjuntoSimbolos = {
      id: 'c1', nome: 'C1', origem: 'escritorio', escala: 'modelo',
      desenhos: {
        [familia.id]: {
          id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
          primitivos: [{ tipo: 'preenchimento', pontos: [[0, 0], [10, 0], [0, 10]] }],
        },
      },
    };
    p.conjuntosSimbolos = [conjunto];
    p.settings.conjuntoSimbolosId = conjunto.id;
    const entities = dxfComponentEntities(p, 'lv_0');
    expect(entities).toHaveLength(1);
    const h = entities[0]!;
    expect(h.kind).toBe('hatch');
    expect(h.layer).toBe(DXF_LAYER_COMPONENTE);
    if (h.kind === 'hatch') {
      expect(h.pattern).toBe('SOLID');
      expect(h.solid).toBe(true);
      expect(h.loops).toHaveLength(1);
      expect(h.loops[0]).toEqual([{ x: 1, y: 2 }, { x: 1.01, y: 2 }, { x: 1, y: 2.01 }]);
      expect(h.color).toBe(3);
    }
  });

  it('o desenho padrão da tomada alta sai preenchido no DXF; a baixa não tem preenchimento', () => {
    const familia = familiaDe('fam_tomada_2p_t');
    const projeto = (hInst: number): Project => {
      const p = createEmptyProject('dxf-tomada');
      p.componentFamilies = { [familia.id]: familia };
      p.elements.c1 = comp('c1', familia.id, { typeId: 'dn20', values: { hInst } });
      return p;
    };
    const alta = dxfComponentEntities(projeto(2000), 'lv_0');
    expect(alta.some((e) => e.kind === 'hatch')).toBe(true);
    const baixa = dxfComponentEntities(projeto(300), 'lv_0');
    expect(baixa.some((e) => e.kind === 'hatch')).toBe(false);
    expect(baixa.every((e) => e.kind === 'polyline' && e.layer === DXF_LAYER_COMPONENTE)).toBe(true);
  });
});
