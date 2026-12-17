import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { DXF_LAYER_PLACAS, DXF_LAYER_PLACAS_CHAMADA, DXF_LAYER_PLACAS_TEXTO, dxfPlacaCamadas, dxfPlacaEntities } from './dxfPlacas.ts';

function cena(...componentes: Component[]): Project {
  const p = createEmptyProject('placas');
  const f = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
  p.componentFamilies = { [f.id]: f };
  for (const c of componentes) p.elements[c.id] = { ...c, familyId: f.id };
  return p;
}

function comp(id: string, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId: 'fam_inc_placa_saida', typeId: 'p300', levelId: 'lv_0',
    order: 0, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

describe('DXF das placas de sinalização', () => {
  it('usa camadas próprias: face, textos e chamada numerada', () => {
    const p = cena(comp('p1'));
    const ents = dxfPlacaEntities(p, 'lv_0', { escala: 100 });
    expect(ents.length).toBeGreaterThan(0);
    expect(ents.some((e) => e.layer === DXF_LAYER_PLACAS && e.kind === 'polyline')).toBe(true);
    expect(ents.some((e) => e.layer === DXF_LAYER_PLACAS_CHAMADA && e.kind === 'polyline')).toBe(true);
    expect(ents.some((e) => e.layer === DXF_LAYER_PLACAS_CHAMADA && e.kind === 'text' && e.text === '1')).toBe(true);
    expect(dxfPlacaCamadas(ents)).toEqual([DXF_LAYER_PLACAS, DXF_LAYER_PLACAS_CHAMADA]);
  });

  it('o número da chamada é o mesmo da legenda: duas combinações geram 1 e 2', () => {
    const p = cena(comp('p1', { order: 1 }), comp('p2', { order: 2, values: { tecnologia: 'iluminada' } }));
    const ents = dxfPlacaEntities(p, 'lv_0', { escala: 100 });
    const textosChamada = ents.flatMap((e) => (e.kind === 'text' && e.layer === DXF_LAYER_PLACAS_CHAMADA ? [e.text] : []));
    expect(textosChamada).toEqual(expect.arrayContaining(['1', '2']));
    expect(ents.some((e) => e.kind === 'text' && e.text.includes('lm'))).toBe(true);
  });

  it('símbolo com código sai com código e largura × altura em mm na camada de texto', () => {
    const p = cena(comp('p1'));
    const ents = dxfPlacaEntities(p, 'lv_0', { escala: 100, modo: 'codigo' });
    const textos = ents.flatMap((e) => (e.kind === 'text' ? [e.text] : []));
    expect(textos).toContain('SAÍDA');
    expect(textos).toContain('300 × 150 mm');
    expect(ents.some((e) => e.layer === DXF_LAYER_PLACAS_TEXTO && e.kind === 'text' && e.text === '300 × 150 mm')).toBe(true);
  });

  it('componente de outro nível ou oculto não sai; projeto sem placas não gera entidades', () => {
    const p = cena(comp('p1'));
    expect(dxfPlacaEntities(p, 'lv_1')).toEqual([]);
    expect(dxfPlacaEntities(p, 'lv_0', { hidden: new Set(['p1']) })).toEqual([]);
    expect(dxfPlacaEntities(createEmptyProject('vazio'), 'lv_0')).toEqual([]);
  });
});
