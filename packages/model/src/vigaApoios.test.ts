import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import type { Vec2 } from '@hestia/geom';
import {
  apoiosIntermediariosDaViga,
  beamElevationSpan,
  beamLength,
  columnElevationSpan,
  columnPolygon,
  createEmptyProject,
  estatisticasApoiosViga,
  findBeamType,
  findColumnType,
  isBeam,
  isColumn,
  makeBeam,
  makeColumn,
  makeLevel,
  makeWall,
  ProjectStore,
  zerarEstatisticasApoiosViga,
  type ApoioIntermediarioViga,
  type Beam,
  type Column,
  type Element,
  type Project,
} from './index.ts';

/** Implementação de referência: a varredura linear completa que existia antes do índice e do cache por viga. */
function calcularReferencia(project: Project, beam: Beam): ApoioIntermediarioViga[] {
  const MARGEM_PONTA = 0.05;
  const TOL_NIVEL = 0.04;
  const FUSAO_APOIOS = 0.15;
  const marcaDe = (e: { marca?: string; mark?: string; id: string }): string => (typeof e.marca === 'string' && e.marca.trim() !== '' ? e.marca.trim() : e.mark || e.id);
  const sag = beam.sag ?? 0;
  if (sag !== 0) return [];
  const L = beamLength(beam);
  if (!(L > 0)) return [];
  const ux = (beam.b.x - beam.a.x) / L;
  const uy = (beam.b.y - beam.a.y) / L;
  const tipo = findBeamType(project, beam.typeId);
  const span = beamElevationSpan(project, beam, tipo);
  const achados: (ApoioIntermediarioViga & { sobreposicao: number })[] = [];
  for (const e of Object.values(project.elements)) {
    if (!e || e === beam) continue;
    if (isColumn(e)) {
      const cs = columnElevationSpan(project, e);
      const sobre = Math.min(cs.z1, span.z1) - Math.max(cs.z0, span.z0);
      if (sobre < -TOL_NIVEL) continue;
      const poly = columnPolygon(e, findColumnType(project, e.typeId));
      let lo = Infinity;
      let hi = -Infinity;
      let nMin = Infinity;
      let nMax = -Infinity;
      for (const q of poly) {
        const dx = q.x - beam.a.x;
        const dy = q.y - beam.a.y;
        const s = dx * ux + dy * uy;
        const n = -dx * uy + dy * ux;
        lo = Math.min(lo, s);
        hi = Math.max(hi, s);
        nMin = Math.min(nMin, n);
        nMax = Math.max(nMax, n);
      }
      if (nMin > 0.005 || nMax < -0.005) continue;
      achados.push({ tipo: 'pilar', id: e.id, nome: marcaDe(e), s: (lo + hi) / 2, larguraM: Math.max(0.05, hi - lo), sobreposicao: sobre });
    } else if (isBeam(e)) {
      const bt = findBeamType(project, e.typeId);
      const es = beamElevationSpan(project, e, bt);
      const sobre = Math.min(es.z1, span.z1) - Math.max(es.z0, span.z0);
      if (sobre < 0.05) continue;
      if (!(bt.depth > tipo.depth + 0.005)) continue;
      const r = { x: beam.b.x - beam.a.x, y: beam.b.y - beam.a.y };
      const s2 = { x: e.b.x - e.a.x, y: e.b.y - e.a.y };
      const den = r.x * s2.y - r.y * s2.x;
      if (Math.abs(den) < 1e-9) continue;
      const hitT = ((e.a.x - beam.a.x) * s2.y - (e.a.y - beam.a.y) * s2.x) / den;
      const hitU = ((e.a.x - beam.a.x) * r.y - (e.a.y - beam.a.y) * r.x) / den;
      const lenE = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
      const tolU = lenE > 0 ? 0.05 / lenE : 0;
      if (hitU < -tolU || hitU > 1 + tolU) continue;
      const s = hitT * L;
      const ang = Math.abs((e.b.x - e.a.x) * uy - (e.b.y - e.a.y) * ux) / (lenE || 1);
      if (ang < 0.3) continue;
      achados.push({ tipo: 'viga', id: e.id, nome: marcaDe(e), s, larguraM: Math.max(0.05, bt.width / Math.max(ang, 0.3)), sobreposicao: sobre });
    }
  }
  const dentro = achados
    .filter((a) => a.s - a.larguraM / 2 > MARGEM_PONTA && a.s + a.larguraM / 2 < L - MARGEM_PONTA)
    .sort((a, b) => a.s - b.s || (a.tipo === b.tipo ? 0 : a.tipo === 'pilar' ? -1 : 1));
  const out: (ApoioIntermediarioViga & { sobreposicao: number })[] = [];
  for (const a of dentro) {
    const ult = out[out.length - 1];
    if (ult && Math.abs(ult.s - a.s) < FUSAO_APOIOS) {
      if (a.tipo === 'pilar' && ult.tipo === 'viga') out[out.length - 1] = a;
      else if (a.tipo === ult.tipo && a.sobreposicao > ult.sobreposicao) out[out.length - 1] = a;
      continue;
    }
    out.push(a);
  }
  return out.map(({ sobreposicao: _s, ...r }) => r);
}

function compararTodas(p: Project): void {
  const vigas = Object.values(p.elements).filter(isBeam);
  expect(vigas.length).toBeGreaterThan(0);
  for (const viga of vigas) {
    expect(apoiosIntermediariosDaViga(p, viga), `viga ${viga.id}`).toEqual(calcularReferencia(p, viga));
  }
}

/** Cenário manual com pilares retos, redondos, rotacionados, tangentes ao eixo, vigas de apoio mais altas, arco e níveis diferentes. */
function cenarioVariado(): Project {
  const p = createEmptyProject('Apoios variados');
  p.levels = [
    makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }),
    makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3.5 }),
    makeLevel({ id: 'lv_2', name: 'Pavimento 2', elevation: 7.5 }),
  ];
  const elements: Record<string, Element> = {};
  let order = 1;
  const add = (e: object): void => {
    const el = e as { id: string };
    elements[el.id] = { ...(e as Element), order: order++ } as Element;
  };
  add(makeColumn({ id: 'c0', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }));
  add(makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 5, y: 0 }, height: 3 }));
  add(makeColumn({ id: 'c1b', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 5, y: 0 }, height: 2, baseOffset: -0.1, marca: 'P-1B' }));
  add(makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 10, y: 0 }, height: 3 }));
  add(makeColumn({ id: 'c_round', typeId: 'ct_round_30', levelId: 'lv_0', at: { x: 6, y: 0.2 }, height: 3 }));
  add(makeColumn({ id: 'c_tangente', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 7.5, y: 0.204 }, height: 3 }));
  add(makeColumn({ id: 'c_tall', typeId: 'ct_steel_w250', levelId: 'lv_0', at: { x: 3, y: 0 }, height: 5, rotation: Math.PI / 6 }));
  add(makeColumn({ id: 'c_diag', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 5, y: 5 }, height: 3, rotation: Math.PI / 4 }));
  add(makeColumn({ id: 'c_tail', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: -15, y: -5 }, height: 3 }));
  add(makeColumn({ id: 'c_lv2', typeId: 'ct_round_30', levelId: 'lv_2', at: { x: 3, y: 0 }, height: 2 }));
  add(makeBeam({ id: 'v_main', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }));
  add(makeBeam({ id: 'v_support', typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: 3, y: -2 }, b: { x: 3, y: 2 }, zOffset: 0.3, marca: 'V-APOIO' }));
  add(makeBeam({ id: 'v_same_depth', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 4, y: -2 }, b: { x: 4, y: 2 }, zOffset: 0.3 }));
  add(makeBeam({ id: 'v_diag', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 10, y: 10 } }));
  add(makeBeam({ id: 'v_lv1', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }));
  add(makeBeam({ id: 'v_neg', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: -20, y: -5 }, b: { x: -10, y: -5 } }));
  add(makeBeam({ id: 'v_arco', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, sag: 0.5 }));
  add(makeBeam({ id: 'v_zero', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 2, y: 2 }, b: { x: 2, y: 2 } }));
  p.elements = elements;
  p.nextOrder = order;
  return p;
}

function projetoAleatorio(semente: number): Project {
  let estado = semente >>> 0;
  const rnd = (): number => {
    estado = (estado * 1664525 + 1013904223) >>> 0;
    return estado / 0x100000000;
  };
  const escolha = <T>(lista: readonly T[]): T => lista[Math.floor(rnd() * lista.length)]!;
  const p = createEmptyProject('Apoios aleatórios');
  const nNiveis = 1 + Math.floor(rnd() * 3);
  p.levels = Array.from({ length: nNiveis }, (_, i) => makeLevel({ id: `lv_${i}`, name: `Nível ${i}`, elevation: Math.round((rnd() * 14 - 3) * 100) / 100 })).sort((a, b) => a.elevation - b.elevation);
  const elements: Record<string, Element> = {};
  let order = 1;
  const nColunas = 4 + Math.floor(rnd() * 18);
  for (let i = 0; i < nColunas; i++) {
    const topo = rnd() < 0.25 ? escolha(p.levels).id : null;
    const col = makeColumn({
      id: `c_${i}`,
      typeId: escolha(['ct_conc_20x40', 'ct_conc_30x30', 'ct_round_30', 'ct_steel_w250']),
      levelId: escolha(p.levels).id,
      at: { x: Math.round((rnd() * 26 - 13) * 100) / 100, y: Math.round((rnd() * 26 - 13) * 100) / 100 },
      rotation: rnd() < 0.5 ? 0 : rnd() * Math.PI,
      height: Math.round((0.6 + rnd() * 7) * 100) / 100,
      baseOffset: Math.round((rnd() * 3 - 1) * 100) / 100,
      topLevelId: topo,
      topOffset: Math.round((rnd() * 2 - 0.5) * 100) / 100,
      ...(rnd() < 0.4 ? { marca: `P${i}` } : { mark: `M${i}` }),
    });
    elements[col.id] = { ...col, order: order++ } as Element;
  }
  const nVigas = 3 + Math.floor(rnd() * 10);
  for (let i = 0; i < nVigas; i++) {
    const a: Vec2 = { x: Math.round((rnd() * 24 - 12) * 100) / 100, y: Math.round((rnd() * 24 - 12) * 100) / 100 };
    const ang = rnd() * Math.PI * 2;
    const len = rnd() < 0.08 ? 0 : 0.5 + rnd() * 14;
    const b: Vec2 = { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
    const viga = makeBeam({
      id: `v_${i}`,
      typeId: escolha(['bt_conc_15x40', 'bt_conc_20x50', 'bt_steel_w310']),
      levelId: escolha(p.levels).id,
      a,
      b,
      zOffset: Math.round((rnd() * 5 - 1) * 100) / 100,
      ...(rnd() < 0.12 ? { sag: Math.round((rnd() - 0.5) * 1.5 * 100) / 100 } : {}),
      ...(rnd() < 0.4 ? { marca: `V${i}` } : { mark: `N${i}` }),
    });
    elements[viga.id] = { ...viga, order: order++ } as Element;
  }
  p.elements = elements;
  p.nextOrder = order;
  return p;
}

describe('apoios intermediários da viga: resultado idêntico à varredura linear', () => {
  it('cenário manual variado bate em todas as vigas, com pilares, vigas de apoio, arco e tangência', () => {
    const p = cenarioVariado();
    compararTodas(p);
    const main = apoiosIntermediariosDaViga(p, p.elements.v_main as Beam);
    // Apoios literais esperados do cenário: pilar em s=3 vence a viga do mesmo ponto; pilar em 5 (mais sobreposto),
    // pilar tangente em 7,5; a viga de apoio mais alta cruza em 3 e o pilar fica.
    expect(main.map((a) => [a.tipo, a.id, a.s])).toEqual([
      ['pilar', 'c_tall', 3],
      ['pilar', 'c1b', 5],
      ['pilar', 'c_tangente', 7.5],
    ]);
    expect(apoiosIntermediariosDaViga(p, p.elements.v_arco as Beam)).toEqual([]);
    expect(apoiosIntermediariosDaViga(p, p.elements.v_zero as Beam)).toEqual([]);
    expect(apoiosIntermediariosDaViga(p, p.elements.v_lv1 as Beam).map((a) => a.id)).toContain('c_tall');
    expect(apoiosIntermediariosDaViga(p, p.elements.v_neg as Beam).map((a) => a.id)).toEqual(['c_tail']);
  });

  it('40 cenários aleatórios determinísticos comparam com a varredura direta em todas as vigas', () => {
    for (let semente = 1; semente <= 40; semente++) {
      const p = projetoAleatorio(semente * 7919);
      compararTodas(p);
    }
  });

  it('rascunho do immer é calculado sobre o estado plano e devolve o resultado atualizado', () => {
    const base = cenarioVariado();
    const esperado = produce(base, (draft) => {
      const c = draft.elements.c1b as Column;
      c.at.x = 8;
    });
    const resultados: ApoioIntermediarioViga[][] = [];
    produce(base, (draft) => {
      const c = draft.elements.c1b as Column;
      c.at.x = 8;
      const viga = draft.elements.v_main as Beam;
      resultados.push(apoiosIntermediariosDaViga(draft as Project, viga));
    });
    const vigaPlana = esperado.elements.v_main as Beam;
    expect(resultados).toHaveLength(1);
    expect(resultados[0]).toEqual(calcularReferencia(esperado, vigaPlana));
    expect(resultados[0]!.map((a) => a.id)).toEqual(['c_tall', 'c1', 'c_tangente', 'c1b']);
  });
});

describe('cache por viga: move, desfaz e não recalcula as outras', () => {
  it('repetir a consulta reaproveita; mover elemento não estrutural não recalcula nenhuma viga', () => {
    const p = cenarioVariado();
    const store = new ProjectStore(p);
    const vigas = Object.values(store.project.elements).filter(isBeam);
    zerarEstatisticasApoiosViga();
    const primeiras = vigas.map((v) => apoiosIntermediariosDaViga(store.project, v));
    const depoisPrimeira = estatisticasApoiosViga();
    expect(depoisPrimeira.calculos).toBe(vigas.length);
    expect(depoisPrimeira.indices).toBe(1);

    const repetidas = vigas.map((v) => apoiosIntermediariosDaViga(store.project, v));
    repetidas.forEach((r, i) => expect(r).toBe(primeiras[i]));
    expect(estatisticasApoiosViga()).toEqual({ calculos: vigas.length, reaproveitamentos: vigas.length, indices: 1 });

    // Inserir/alterar uma parede (não estrutural) muda o projeto, mas nenhuma viga muda de apoios.
    const parede = makeWall({ id: 'w_nova', typeId: store.project.defaults.wallTypeId, levelId: 'lv_0', a: { x: 20, y: 20 }, b: { x: 21, y: 20 } });
    store.exec({ type: 'addWall', wall: parede });
    zerarEstatisticasApoiosViga();
    const depoisParede = vigas.map((v) => apoiosIntermediariosDaViga(store.project, v));
    depoisParede.forEach((r, i) => expect(r).toBe(primeiras[i]));
    expect(estatisticasApoiosViga()).toEqual({ calculos: 0, reaproveitamentos: vigas.length, indices: 1 });
  });

  it('mover um pilar e desfazer recalcula só as vigas vizinhas (poucas de 264) e mantém as demais', () => {
    const p = cenarioVariado();
    const store = new ProjectStore(p);
    const vigas = Object.values(store.project.elements).filter(isBeam);
    const primeiras = vigas.map((v) => apoiosIntermediariosDaViga(store.project, v));
    zerarEstatisticasApoiosViga();
    store.exec({ type: 'updateElements', ids: ['c_tangente'], patch: { at: { x: 7.5, y: 0.9 } } });
    const depois = vigas.map((v) => apoiosIntermediariosDaViga(store.project, v));
    const est = estatisticasApoiosViga();
    expect(est.calculos).toBeGreaterThanOrEqual(1);
    expect(est.calculos).toBeLessThan(vigas.length);
    expect(est.reaproveitamentos).toBe(vigas.length - est.calculos);
    // Só as vigas com o pilar no caminho podem mudar de resultado; as demais mantêm o mesmo objeto em cache.
    const outras = vigas.filter((v) => v.id !== 'v_main');
    for (const v of outras) {
      const i = vigas.indexOf(v);
      expect(depois[i], v.id).toBe(primeiras[i]);
    }
    const pMovido = produce(p, (d) => {
      (d.elements.c_tangente as Column).at = { x: 7.5, y: 0.9 };
    });
    expect(depois[vigas.indexOf(vigas.find((v) => v.id === 'v_main')!)]).toEqual(calcularReferencia(pMovido, pMovido.elements.v_main as Beam));

    zerarEstatisticasApoiosViga();
    store.undo();
    const desfeitas = vigas.map((v) => apoiosIntermediariosDaViga(store.project, v));
    const estUndo = estatisticasApoiosViga();
    expect(estUndo.calculos).toBeGreaterThanOrEqual(1);
    expect(estUndo.calculos).toBeLessThan(vigas.length);
    expect(desfeitas).toEqual(primeiras);
  });
});
