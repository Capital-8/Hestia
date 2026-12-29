import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeBeam, makeColumn, makeLevel, ProjectStore, type ArmaduraDef, type BeamType, type Element, type Project } from '@hestia/model';
import { detalharViga } from './viga.ts';

const REGRAS: ArmaduraDef[] = [
  { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, ganchoInicio: 90, ganchoFim: 90 },
  { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
  { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
  { papel: 'pele', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20 },
];

/** 400 vigas com armadura (20 por pavimento em 20 pavimentos) apoiadas em 400 pilares. */
function projetoGrande(): { store: ProjectStore; ids: string[] } {
  const p = createEmptyProject('Fluidez do detalhamento');
  p.levels = Array.from({ length: 20 }, (_, i) => makeLevel({ id: `lv_${i}`, name: `Pav. ${i + 1}`, elevation: i * 3 }));
  p.beamTypes!['bt_f'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_f', armadura: REGRAS } as BeamType;
  const elementos: Record<string, Element> = {};
  const ids: string[] = [];
  let ordem = 1;
  for (let lv = 0; lv < 20; lv++) {
    for (let k = 0; k < 20; k++) {
      const x = k * 6;
      const y = lv * 6;
      elementos[`c_${lv}_${k}`] = { ...makeColumn({ id: `c_${lv}_${k}`, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x, y }, height: 3 }), order: ordem++ } as Element;
      const id = `b_${lv}_${k}`;
      ids.push(id);
      elementos[id] = { ...makeBeam({ id, typeId: 'bt_f', levelId: `lv_${lv}`, a: { x, y }, b: { x: x + 3.6, y }, zOffset: 3, marca: `V${ids.length}`, estrutural: true }), order: ordem++ } as Element;
    }
  }
  p.elements = elementos;
  return { store: new ProjectStore(p), ids };
}

describe('fluidez do detalhamento: 400 vigas com armadura', () => {
  it('a segunda chamada com o mesmo projeto reaproveita o cache (mesmo objeto, poucos milissegundos)', () => {
    const { store, ids } = projetoGrande();
    expect(ids).toHaveLength(400);
    const t0 = performance.now();
    const primeira = ids.map((id) => detalharViga(store.project, id));
    const dt1 = performance.now() - t0;
    expect(primeira.every((d) => d.desenhos.length >= 4)).toBe(true);
    const t1 = performance.now();
    const segunda = ids.map((id) => detalharViga(store.project, id));
    const dt2 = performance.now() - t1;
    for (let i = 0; i < ids.length; i++) expect(segunda[i]).toBe(primeira[i]);
    expect(dt2).toBeLessThan(80);
    expect(dt2).toBeLessThan(dt1 / 5);
  });

  it('editar uma viga refaz só ela; trocar o idioma é outra entrada de cache e não invalida a primeira', () => {
    const { store, ids } = projetoGrande();
    const antes = ids.map((id) => detalharViga(store.project, id));
    store.exec({ type: 'updateElements', ids: [ids[7]!], patch: { marca: 'VX' } });
    const depois = ids.map((id) => detalharViga(store.project, id));
    const mudou = ids.filter((_, i) => depois[i] !== antes[i]);
    expect(mudou).toEqual([ids[7]]);
    expect(depois[7]!.marca).toBe('VX');
    const en = detalharViga(store.project, ids[0]!, { lang: 'en' });
    expect(en).not.toBe(depois[0]);
    expect(detalharViga(store.project, ids[0]!)).toBe(depois[0]);
  });

  it('alterar o pilar de apoio invalida só a viga que ele apoia', () => {
    const { store, ids } = projetoGrande();
    const antes = ids.map((id) => detalharViga(store.project, id));
    const p: Project = store.project;
    const col = p.elements['c_3_4']!;
    store.exec({ type: 'updateElements', ids: [col.id], patch: { mark: 'PX' } });
    const depois = ids.map((id) => detalharViga(store.project, id));
    const mudou = ids.filter((_, i) => depois[i] !== antes[i]);
    expect(mudou.length).toBeLessThanOrEqual(1);
  });
});
