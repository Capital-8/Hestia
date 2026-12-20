import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PILE_TYPES,
  ProjectStore,
  createEmptyProject,
  isPile,
  makeBeam,
  makeColumn,
  makeLevel,
  makePile,
} from '@hestia/model';
import { contagemGeracoesArmadura } from './cache.ts';
import { coletarBarrasEstruturais } from './coleta.ts';
import { coletarArmadurasDoProjeto } from '../model3d/armaduraOverlay.ts';

const REGRA = { papel: 'longitudinal' as const, bitolaMm: 12.5, quantidade: 4 };
const ESTRIBO = { papel: 'estribo' as const, bitolaMm: 5, espacamentoCm: 15 };

function projetoGrande(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('grande-armaduras'));
  const p = s.project;
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: [REGRA, ESTRIBO] };
  p.beamTypes!['bt_conc_15x40'] = {
    ...p.beamTypes!['bt_conc_15x40']!,
    armadura: [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2 },
      ESTRIBO,
    ],
  };
  p.pileTypes = { pt_conc_30: { ...structuredClone(DEFAULT_PILE_TYPES[0]!), armadura: [REGRA, ESTRIBO] } };
  for (let i = 1; i <= 9; i++) s.exec({ type: 'upsertLevel', level: makeLevel({ id: `lv_${i}`, name: `Pavimento ${i + 1}`, elevation: i * 3 }) });
  for (let lv = 0; lv < 10; lv++) {
    for (let i = 0; i < 14; i++) {
      const x = (i % 5) * 4 + (lv % 2) * 0.1;
      const y = Math.floor(i / 5) * 4 + lv * 30;
      s.exec({ type: 'addColumn', column: makeColumn({ id: `c_${lv}_${i}`, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x, y }, height: 3, marca: `P${i + 1}` }) });
    }
    for (let i = 0; i < 13; i++) {
      const x = (i % 5) * 4 + (lv % 2) * 0.1;
      const y = Math.floor(i / 5) * 4 + lv * 30;
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `b_${lv}_${i}`, typeId: 'bt_conc_15x40', levelId: `lv_${lv}`, a: { x, y: y + 1 }, b: { x: x + 3, y: y + 1 }, marca: `V${i + 1}` }) });
      s.exec({ type: 'addPile', pile: makePile({ id: `e_${lv}_${i}`, typeId: 'pt_conc_30', levelId: `lv_${lv}`, at: { x: x + 1.5, y: y + 2 }, length: 4, marca: `E${i + 1}` }) });
    }
  }
  return s;
}

beforeEach(() => {
  contagemGeracoesArmadura.total = 0;
  contagemGeracoesArmadura.porElemento.clear();
});

describe('fluidez do desenho/cache de armaduras (10 pavimentos, 400 elementos armados)', () => {
  it('reaproveita a geração por elemento: primeiro desenho gera 400, mover/inserir/selecionar gera só o afetado', () => {
    const s = projetoGrande();
    expect(Object.keys(s.project.elements)).toHaveLength(400);
    expect(Object.values(s.project.elements).some(isPile)).toBe(true);

    const t0 = performance.now();
    const dados = coletarArmadurasDoProjeto(s.project);
    const msPrimeiro = performance.now() - t0;
    expect(dados.barras.length).toBeGreaterThan(0);
    expect(contagemGeracoesArmadura.total).toBe(400);
    expect(msPrimeiro).toBeLessThan(6000);

    // Mesmo projeto: reaproveita tudo, não recalcula nada.
    const segunda = coletarArmadurasDoProjeto(s.project);
    expect(segunda.totalBarras).toBe(dados.totalBarras);
    expect(contagemGeracoesArmadura.total).toBe(400);

    // Projeção 2D usa o mesmo cache: nenhum recálculo ao coletar de novo.
    const coleta2d = coletarBarrasEstruturais(s.project);
    expect(coleta2d.barras.length).toBeGreaterThan(0);
    expect(contagemGeracoesArmadura.total).toBe(400);

    // Mover uma estaca: só o elemento movido é gerado de novo (os outros 399 continuam em cache).
    const outros = Object.entries(s.project.elements).filter(([id]) => id !== 'e_0_0').map(([id, e]) => [id, e] as const);
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['e_0_0'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    const msMove = performance.now() - tMove;
    expect((s.project.elements.e_0_0 as { at: { x: number } }).at.x).toBeCloseTo(2.5, 6);
    for (const [id, e] of outros) expect(s.project.elements[id], id).toBe(e);
    const depoisMove = coletarArmadurasDoProjeto(s.project);
    expect(depoisMove.totalBarras).toBe(dados.totalBarras);
    expect(contagemGeracoesArmadura.porElemento.get('e_0_0')).toBe(2);
    expect(contagemGeracoesArmadura.total).toBe(401);
    expect(msMove).toBeLessThan(2000);

    // Inserir uma estaca nova: gera só a nova.
    const tInsert = performance.now();
    s.exec({ type: 'addPile', pile: makePile({ id: 'e_nova', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 50, y: 50 } }) });
    const msInsert = performance.now() - tInsert;
    const depoisInsert = coletarArmadurasDoProjeto(s.project);
    expect(depoisInsert.totalBarras).toBeGreaterThan(depoisMove.totalBarras);
    expect(contagemGeracoesArmadura.porElemento.get('e_nova')).toBe(1);
    expect(contagemGeracoesArmadura.total).toBe(402);
    expect(msInsert).toBeLessThan(2000);

    // Undo/redo reaproveita as referências anteriores e não recalcula os intactos.
    s.undo();
    coletarArmadurasDoProjeto(s.project);
    expect(contagemGeracoesArmadura.total).toBe(402);
    s.redo();
    coletarArmadurasDoProjeto(s.project);
    expect(contagemGeracoesArmadura.total).toBe(402);

    // units-ok: medidas de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] armaduras 400 elementos/10 pavimentos: primeiro ${msPrimeiro.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, inserir ${msInsert.toFixed(1)} ms, gerações ${contagemGeracoesArmadura.total}`);
  }, 60_000);
});
