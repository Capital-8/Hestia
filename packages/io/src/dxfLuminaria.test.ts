import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, FAMILIA_ARMARIO, type Component, type Project } from '@hestia/model';
import { DXF_LAYER_LUMINARIA, LUMINARIA_COLOR, dxfLuminariaEntities } from './dxfLuminaria.ts';
import { dxfComponentEntities } from './dxfComponentes.ts';
import { writeDxf2000 } from './dxfDoc.ts';
import { parseDxfText } from './dxfImport.ts';

/** Spot do catálogo (pegada de 90 mm × 90 mm), no nível `lv_0`, em (1, 2) e sem rotação. */
function spot(id = 'luz1', extra: Partial<Component> = {}): Component {
  return {
    id,
    kind: 'component',
    familyId: 'fam_luz_spot_embutir',
    typeId: 'padrao',
    levelId: 'lv_0',
    order: 1,
    x: 1,
    y: 2,
    z: 2.7,
    rotation: 0,
    mirrored: false,
    mark: id,
    ...extra,
  };
}

function projectWith(...components: Component[]): Project {
  const p = createEmptyProject('Luminárias');
  p.componentFamilies = { [familiaDaBiblioteca('fam_luz_spot_embutir')!.id]: structuredClone(familiaDaBiblioteca('fam_luz_spot_embutir')!) };
  for (const comp of components) p.elements[comp.id] = comp;
  return p;
}

describe('DXF: símbolo da luminária', () => {
  it('a camada própria é HESTIA_LUMINARIA e a cor é o amarelo (ACI 2)', () => {
    expect(DXF_LAYER_LUMINARIA).toBe('HESTIA_LUMINARIA');
    expect(LUMINARIA_COLOR).toBe(2);
  });

  it('cada luminária vira um círculo fechado e oito raios, todos na camada própria', () => {
    const entities = dxfLuminariaEntities(projectWith(spot()), 'lv_0');
    expect(entities).toHaveLength(9);
    const circulo = entities[0]!;
    expect(circulo.kind).toBe('polyline');
    if (circulo.kind === 'polyline') {
      expect(circulo.layer).toBe(DXF_LAYER_LUMINARIA);
      expect(circulo.closed).toBe(true);
      expect(circulo.points).toHaveLength(32);
      // Raio = metade da maior medida da pegada (90 mm), com o piso de 50 mm; centro = centro da pegada.
      expect(circulo.points[0]!.x).toBeCloseTo(1.095, 9);
      expect(circulo.points[0]!.y).toBeCloseTo(2.045, 9);
    }
    const raios = entities.filter((e) => e.kind === 'line');
    expect(raios).toHaveLength(8);
    for (const raio of raios) expect(raio.layer).toBe(DXF_LAYER_LUMINARIA);
    expect(entities.every((e) => e.color === LUMINARIA_COLOR)).toBe(true);
  });

  it('a rotação do componente gira o símbolo: com 90° o primeiro raio aponta para +y', () => {
    const [primeiro] = dxfLuminariaEntities(projectWith(spot('luz1', { rotation: Math.PI / 2 })), 'lv_0').filter((e) => e.kind === 'line');
    expect(primeiro!.kind).toBe('line');
    if (primeiro!.kind === 'line') {
      // A pegada de 90 mm girada 90° vai de x = 1 − 0,09 a 1 e de y = 2 a 2 + 0,09: centro (0,955; 2,045).
      expect(primeiro!.a.x).toBeCloseTo(0.955, 9);
      expect(primeiro!.a.y).toBeCloseTo(2.095, 9);
      expect(primeiro!.b.x).toBeCloseTo(0.955, 9);
      expect(primeiro!.b.y).toBeCloseTo(2.115, 9);
    }
  });

  it('outro componente (sem luz) não desenha nada e o nível vazio devolve lista vazia', () => {
    const p = projectWith();
    p.componentFamilies![FAMILIA_ARMARIO.id] = structuredClone(FAMILIA_ARMARIO);
    p.elements.c1 = { ...spot('c1'), familyId: FAMILIA_ARMARIO.id, typeId: 'A80' };
    expect(dxfLuminariaEntities(p, 'lv_0')).toEqual([]);
    expect(dxfLuminariaEntities(projectWith(spot()), 'lv_1')).toEqual([]);
  });

  it('a luminária tem símbolo próprio: não repete o contorno na camada COMPONENTES', () => {
    const p = projectWith(spot());
    expect(dxfComponentEntities(p, 'lv_0')).toEqual([]);
  });

  it('o leitor do DXF devolve o círculo e os raios na camada HESTIA_LUMINARIA', () => {
    const text = writeDxf2000({ layers: [], entities: dxfLuminariaEntities(projectWith(spot()), 'lv_0') });
    const out = parseDxfText(text);
    expect(out.paths.filter((path) => path.layer === DXF_LAYER_LUMINARIA)).toHaveLength(9);
    expect(out.layers.some((l) => l.name === DXF_LAYER_LUMINARIA)).toBe(true);
  });
});
