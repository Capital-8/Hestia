import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeBeam, makeColumn, conferirNegativas, apoiosIntermediariosDaViga, negativasComoRegras, isBeam, type Beam } from '@hestia/model';
import { dadosVaosApoios, editarEstriboDoVao, editarNegativaDoApoio, editarPositivaDoVao, reconciliarNegativasDaViga } from './vaosApoios.ts';

/** Viga de 10 m com pilares nas pontas e um pilar no meio (5 m): dois vãos. */
function viga(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Vãos'));
  for (const [id, x] of [['c0', 0], ['c1', 5], ['c2', 10]] as const) {
    s.exec({ type: 'addColumn', column: makeColumn({ id, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, height: 3, marca: id.toUpperCase() }) });
  }
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, marca: 'V1' }) });
  return s;
}
const beamDe = (s: ProjectStore): Beam => {
  const b = s.project.elements['v1'];
  if (!b || !isBeam(b)) throw new Error('sem viga');
  return b;
};

describe('painel Vãos e apoios: edição por vão e por apoio', () => {
  it('um pilar no meio divide a viga em dois vãos e vira apoio intermediário com negativa sugerida', () => {
    const s = viga();
    const d = dadosVaosApoios(s.project, 'v1')!;
    expect(d.apoios).toHaveLength(1);
    expect(d.vaos).toHaveLength(2);
    expect(d.apoios[0]!.negativa).toBeNull();
    expect(d.apoios[0]!.sugerida.esquerdaM).toBeGreaterThan(0.5);
  });

  it('lançar a negativa gera regra derivada; editar e remover são um passo de desfazer cada', () => {
    const s = viga();
    const ap = dadosVaosApoios(s.project, 'v1')!.apoios[0]!.apoio;
    expect(editarNegativaDoApoio(s, 'v1', ap, 'sugerida')).toBe(true);
    expect(beamDe(s).negativasApoio).toHaveLength(1);
    expect(negativasComoRegras(beamDe(s)).length).toBeGreaterThan(0);
    editarNegativaDoApoio(s, 'v1', ap, { quantidade: 4, bitolaMm: 16, esquerdaM: 1.234, direitaM: 1.5 });
    const n = beamDe(s).negativasApoio![0]!;
    expect([n.quantidade, n.bitolaMm, n.esquerdaM]).toEqual([4, 16, 1.25]);
    editarNegativaDoApoio(s, 'v1', ap, null);
    expect(beamDe(s).negativasApoio).toBeUndefined();
    s.undo();
    expect(beamDe(s).negativasApoio).toHaveLength(1);
  });

  it('mover o pilar do apoio marca a negativa como desatualizada e reconciliar a leva ao novo ponto', () => {
    const s = viga();
    const ap = dadosVaosApoios(s.project, 'v1')!.apoios[0]!.apoio;
    editarNegativaDoApoio(s, 'v1', ap, 'sugerida');
    s.exec({ type: 'updateElements', ids: ['c1'], patch: { at: { x: 6.5, y: 0 } } });
    const conf = conferirNegativas(beamDe(s), apoiosIntermediariosDaViga(s.project, beamDe(s)));
    expect(conf[0]!.situacao).toBe('apoio-movido');
    reconciliarNegativasDaViga(s, 'v1');
    expect(conferirNegativas(beamDe(s), apoiosIntermediariosDaViga(s.project, beamDe(s)))[0]!.situacao).toBe('ok');
  });

  it('estribo e reforço positivo por vão ficam só no vão pedido', () => {
    const s = viga();
    s.exec({ type: 'updateElements', ids: ['v1'], patch: { armadura: [{ papel: 'estribo', bitolaMm: 5, espacamentoCm: 20 }] } });
    const vao = dadosVaosApoios(s.project, 'v1')!.vaos[1]!.vao;
    expect(editarEstriboDoVao(s, 'v1', vao, 10)).toBe(true);
    expect(editarPositivaDoVao(s, 'v1', vao, 2, 12.5)).toBe(true);
    const d = dadosVaosApoios(s.project, 'v1')!;
    expect(d.vaos[1]!.estriboCm).toBe(10);
    expect(d.vaos[0]!.estriboCm).not.toBe(10);
    expect(d.vaos[1]!.positiva).toEqual({ quantidade: 2, bitolaMm: 12.5 });
    expect(d.vaos[0]!.positiva).toBeNull();
    editarPositivaDoVao(s, 'v1', vao, 0, 12.5);
    expect(dadosVaosApoios(s.project, 'v1')!.vaos[1]!.positiva).toBeNull();
  });
});
