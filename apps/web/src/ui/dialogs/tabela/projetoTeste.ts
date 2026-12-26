/** Projeto sintético dos testes das tabelas: a casa de exemplo mais telhado, rampa, pilares, vigas e sapatas. */
import { readFileSync } from 'node:fs';
import { makeBeam, makeColumn, makeFooting, makeRamp, makeRoof, migrateProject, type Project } from '@hestia/model';

const CASA = new URL('../../../../../../modelos/casa-vitrine.hestia.json', import.meta.url);

export function projetoDeTeste(copias = 1): Project {
  const base = migrateProject(JSON.parse(readFileSync(CASA, 'utf8')));
  const elements: Record<string, unknown> = { ...base.elements };
  let order = 10000;
  const por = (e: object & { id?: string }): void => {
    elements[e.id!] = { ...e, order: order++ };
  };
  const [l0, l1 = base.levels[0]!] = base.levels;
  const lv0 = l0!.id;
  por(makeRoof({ id: 'tb_roof', typeId: Object.keys(base.roofTypes)[0]!, levelId: l1.id, boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 0, y: 6 }] }));
  por(makeRamp({ id: 'tb_ramp', typeId: 'rmt_concreto_padrao', levelId: lv0, a: { x: -8, y: 0 }, b: { x: -2, y: 0 } } as Parameters<typeof makeRamp>[0]));
  for (let i = 0; i < 6 * copias; i++) {
    const levelId = i % 2 ? l1.id : lv0;
    const at = { x: (i % 40) * 4, y: 20 + Math.floor(i / 40) * 4 };
    por(makeColumn({ id: `tb_col${i}`, typeId: i % 3 ? 'ct_conc_20x40' : 'ct_conc_30x30', levelId, at, mark: `P${i + 1}` }));
    por(makeBeam({ id: `tb_beam${i}`, typeId: 'bt_conc_15x40', levelId, a: at, b: { x: at.x + 3 + (i % 3) * 0.5, y: at.y }, mark: `V${i + 1}` }));
    por(makeFooting({ id: `tb_foot${i}`, typeId: 'ft_iso_100x100', levelId: lv0, at, mark: `S${i + 1}` }));
  }
  return { ...base, elements: elements as Project['elements'] };
}
