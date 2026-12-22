import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makeLevel,
  makePile,
  type ArmaduraDef,
} from '@hestia/model';
import { armaduraDetailContentMm, armaduraDetailPartsOf } from './armaduraDetail.ts';
import { scheduleTablePartsOf, scheduleTableSizeMm } from './scheduleTables.ts';
import type { SheetViewport } from '@hestia/model';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (bitolaMm = 5): ArmaduraDef => ({ papel: 'estribo', bitolaMm, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });
const malha = (dir: 'x' | 'y', bitolaMm = 10): ArmaduraDef => ({ papel: 'malha', direcao: dir, face: 'inferior', bitolaMm, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' });

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Detalhe'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [long(10, 2), estribo()] } });
  s.exec({ type: 'upsertFootingType', footingType: { ...s.project.footingTypes!['ft_iso_100x100']!, armadura: [malha('x'), malha('y')] } });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, marca: 'V1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'S1' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'e1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 6, y: 0 }, length: 4, marca: 'E1' }) });
  return s;
}

describe('detalhe de armadura na prancha (apresentação, sem cálculo)', () => {
  it('desenha todas as partes com barras, concreto e chamadas; a escala é a de convenção', () => {
    const s = projeto();
    const p = s.project;
    const casos: Array<[string, 'column' | 'beam' | 'footing' | 'pile', string, number, boolean]> = [
      ['c1', 'column', 'section', 20, true],
      ['c1', 'column', 'elevation', 35, true],
      ['b1', 'beam', 'elevation', 50, false],
      ['b1', 'beam', 'section', 25, true],
      ['f1', 'footing', 'plan', 25, false],
      ['f1', 'footing', 'section', 25, false],
      ['e1', 'pile', 'plan', 25, true],
      ['e1', 'pile', 'elevation', 25, false],
    ];
    for (const [elementId, elementKind, part, scale, temPontos] of casos) {
      const view = { kind: 'armaduraDetail' as const, elementId, part: part as 'elevation' | 'section' | 'plan' };
      const size = armaduraDetailContentMm(p, view, scale);
      expect(size.w, `${part}`).toBeGreaterThan(10);
      expect(size.h, `${part}`).toBeGreaterThan(10);
      const vp: SheetViewport = { id: `v_${part}`, view, at: { x: 10, y: 10 }, size, scale };
      const parts = armaduraDetailPartsOf(p, vp, 'pt');
      expect(parts.paths.length, `${elementId}/${part}`).toBeGreaterThan(0);
      if (temPontos) expect(parts.fills.length, `${elementId}/${part}`).toBeGreaterThan(0);
      expect(parts.texts.some((t) => /N\d/.test(t.text)), `${elementId}/${part}`).toBe(true);
      // O desenho fica dentro da caixa (o detalhe não transborda o viewport).
      for (const path of parts.paths) {
        for (const q of path.pts) {
          expect(q.x).toBeGreaterThanOrEqual(10 - 0.01);
          expect(q.x).toBeLessThanOrEqual(10 + size.w + 0.01);
          expect(q.y).toBeGreaterThanOrEqual(10 - 0.01);
          expect(q.y).toBeLessThanOrEqual(10 + size.h + 0.01);
        }
      }
      void elementKind;
    }
  });

  it('aceita marca + tipo além do id do elemento e resolve o representante', () => {
    const s = projeto();
    const p = s.project;
    const view = { kind: 'armaduraDetail' as const, marca: 'V1', elementKind: 'beam' as const, part: 'elevation' as const };
    const size = armaduraDetailContentMm(p, view, 50);
    const vp: SheetViewport = { id: 'v', view, at: { x: 10, y: 10 }, size, scale: 50 };
    const parts = armaduraDetailPartsOf(p, vp, 'pt');
    expect(parts.paths.length).toBeGreaterThan(0);
    expect(parts.texts.some((t) => t.text.includes('N1'))).toBe(true);
  });

  it('tabela de ferros e resumo de aço saem com escopo de elemento/marca e no idioma pedido', () => {
    const s = projeto();
    const p = s.project;
    const vferros = { kind: 'scheduleTable' as const, table: 'ferros' as const, marca: 'V1', elementKind: 'beam' as const };
    const tsize = scheduleTableSizeMm(p, vferros, 'pt');
    expect(tsize.w).toBe(190);
    const tvp: SheetViewport = { id: 'tv', view: vferros, at: { x: 10, y: 10 }, size: tsize, scale: 100 };
    const textos = scheduleTablePartsOf(p, tvp, vferros, 'pt').texts.map((t) => t.text);
    expect(textos).toContain('Tabela de ferros');
    expect(textos).toContain('V1');
    expect(textos).not.toContain('P1');
    expect(textos.some((t) => t.startsWith('N'))).toBe(true);

    const vres = { kind: 'scheduleTable' as const, table: 'resumoAco' as const, elementoIds: ['b1'] };
    const rsize = scheduleTableSizeMm(p, vres, 'pt');
    const rvp: SheetViewport = { id: 'rv', view: vres, at: { x: 10, y: 10 }, size: rsize, scale: 100 };
    const rt = scheduleTablePartsOf(p, rvp, vres, 'pt').texts.map((t) => t.text);
    // Quadro por peças diz de quem é a soma.
    expect(rt).toContain('Resumo de aço - Vigas, Térreo (1 peça)');
    expect(rt).toContain('COMP. TOTAL (m)');
    expect(rt).toContain('PESO (kg)');
    expect(rt.some((t) => t.startsWith('Ø'))).toBe(true);
    const en = scheduleTablePartsOf(p, rvp, vres, 'en').texts.map((t) => t.text);
    expect(en.some((t) => t.startsWith('Steel summary - '))).toBe(true);
    expect(en).toContain('WEIGHT (kg)');
  });
});

describe('fluidez: prancha com 12 vistas de armadura em projeto grande (10 pavimentos, 400 elementos)', () => {
  function cenario(): { s: ProjectStore; sheetId: string } {
    const s = new ProjectStore(createEmptyProject('Grande'));
    s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
    for (let pav = 1; pav <= 9; pav++) s.exec({ type: 'upsertLevel', level: makeLevel({ id: `lv_${pav}`, name: `Pavimento ${pav + 1}`, elevation: pav * 3 }) });
    for (let lv = 0; lv <= 9; lv++) {
      for (let i = 0; i < 40; i++) {
        s.exec({ type: 'addColumn', column: makeColumn({ id: `c_${lv}_${i}`, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x: (i % 10) * 2, y: Math.floor(i / 10) * 2 }, height: 3, marca: `P${lv}_${i + 1}` }) });
      }
    }
    const p = s.project;
    const viewports = [] as SheetViewport[];
    for (let i = 0; i < 6; i++) {
      for (const [j, part] of (['section', 'elevation'] as const).entries()) {
        const view = { kind: 'armaduraDetail' as const, elementId: `c_0_${i}`, part };
        const scale = part === 'section' ? 20 : 35;
        const size = armaduraDetailContentMm(p, view, scale);
        viewports.push({ id: `vp_${i}_${j}`, view, at: { x: 10 + (i % 3) * 380, y: 10 + (i / 3 | 0) * 300 + j * 180 }, size, scale });
      }
    }
    const sheet = {
      id: 'sh_arm', number: 'E-101', name: 'Armaduras', size: 'A0' as const, orientation: 'landscape' as const, margin: 10,
      titleBlock: { project: 'Grande', client: '', author: '', date: '', revision: '0' }, viewports,
      paperMm: { w: 1200, h: 1500 },
    };
    s.exec({ type: 'addSheet', sheet }, 'Criar prancha');
    return { s, sheetId: sheet.id };
  }

  it('desenha uma vez, mover não recalcula, editar um elemento refaz só as vistas dele', async () => {
    const { buildSheetLayers } = await import('./build.ts');
    const { sheetCacheStats } = await import('./partsCache.ts');
    const { estatisticasCacheArmadura, limparEstatisticasCacheArmadura } = await import('@hestia/model');
    const { s, sheetId } = cenario();
    sheetCacheStats.clear();
    limparEstatisticasCacheArmadura();
    const t0 = performance.now();
    const l1 = buildSheetLayers(s.project, sheetId, 'pt')!;
    const frio = performance.now() - t0;
    expect(l1.layers).toHaveLength(12);
    expect(sheetCacheStats.parts()).toMatchObject({ misses: 12, hits: 0 });
    // O desenho de cada vista tem barras, pontos e chamadas; o cache por elemento é compartilhado entre as duas vistas.
    expect(l1.layers.every((l) => l.parts.paths.length > 0 && l.parts.fills.length > 0)).toBe(true);

    const antes = sheetCacheStats.parts();
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(antes.misses);
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(antes.hits + 12);

    // Mover todas as vistas não recalcula nenhuma (o cache translada).
    const sh = s.project.sheets![0]!;
    const pMov = { ...s.project, sheets: [{ ...sh, viewports: sh.viewports.map((v) => ({ ...v, at: { x: v.at.x + 13, y: v.at.y - 7 } })) }] };
    const antesMover = sheetCacheStats.parts();
    buildSheetLayers(pMov, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(antesMover.misses);

    // Editar outro elemento (fora da prancha) não refaz nenhuma vista de armadura.
    const store = new ProjectStore(s.project);
    store.exec({ type: 'transform', ids: ['c_5_0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    const antesOutro = sheetCacheStats.parts();
    buildSheetLayers(store.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(antesOutro.misses);

    // Mover um elemento desenhado refaz só as duas vistas dele (as demais 10 ficam em cache).
    const antesAlvo = sheetCacheStats.parts();
    store.exec({ type: 'transform', ids: ['c_0_0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    const gerAntes = estatisticasCacheArmadura().calculos;
    const t1 = performance.now();
    buildSheetLayers(store.project, sheetId, 'pt');
    const quente = performance.now() - t1;
    expect(sheetCacheStats.parts().misses - antesAlvo.misses).toBe(2);
    expect(estatisticasCacheArmadura().calculos - gerAntes).toBeLessThanOrEqual(2);

    // Ferramentas do Modificar nos elementos estruturais: só o alvo muda de referência; o desenho em cache segue.
    const alvos = ['c_0_1', 'c_0_2', 'c_0_3'];
    const pa = store.project;
    for (const cmd of [
      { type: 'transform' as const, ids: [alvos[0]!], transform: { kind: 'rotate' as const, about: { x: 0, y: 0 }, angle: Math.PI / 2 } },
      { type: 'transform' as const, ids: [alvos[1]!], transform: { kind: 'mirror' as const, a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } },
      { type: 'transform' as const, ids: [alvos[2]!], transform: { kind: 'translate' as const, d: { x: 0.2, y: 0 } }, copy: { idMap: { [alvos[2]!]: 'c_copia' } } },
    ]) {
      const antes = store.project;
      const tb = performance.now();
      store.exec(cmd);
      expect(performance.now() - tb).toBeLessThan(1000);
      const ids = new Set<string>(cmd.ids);
      if ('copy' in cmd && cmd.copy) ids.add('c_copia');
      const alterados = [...new Set([...Object.keys(antes.elements), ...Object.keys(store.project.elements)])].filter((id) => antes.elements[id] !== store.project.elements[id]);
      expect(alterados.every((id) => ids.has(id))).toBe(true);
    }
    void pa;
    void alvos;

    // Teto de tempo folgado para montar frio e quente.
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] prancha 12 vistas de armadura (400 elementos): frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(15000);
    expect(quente).toBeLessThan(300);
  }, 120_000);
});
