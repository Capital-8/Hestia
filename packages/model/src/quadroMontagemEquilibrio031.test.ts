import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  calcularEquilibrioFases,
  createEmptyProject,
  gerarAutoMontagem,
  validarMontagemQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

/*
 * Equilíbrio de fases da auto-montagem (ficha elet-quadro-visual2, Q11): cena de 10 circuitos em quadro de 24 DIN,
 * distribuição gulosa pela maior carga primeiro, 3P repartido entre as três fases e DR sem somar o circuito de novo.
 */

function projetoCom(circuitos: Record<string, CircuitoEletrico>, values: Component['values'] = { modulosDIN: 24, montagem: 'embutir' }): Project {
  const p = createEmptyProject('quadro-equilibrio');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values,
  };
  p.circuitosEletricos = circuitos;
  return p;
}

const circ = (id: string, nome: string, tipo: CircuitoEletrico['tipo'], tensao: number, va: number): CircuitoEletrico => ({
  id, nome, tipo, quadroId: 'qd', tensao, cor: '#1c7ed6', pontos: [{ componenteId: 'p', potenciaVA: va }],
});

describe('quadro: equilíbrio de fases da auto-montagem (0.3.1)', () => {
  it('cena de 10 circuitos (24 DIN): DR de C8+C10 em 4 polos limita a 4 disjuntores e deixa o desequilíbrio literal de 79,024%', () => {
    const circuitos: Record<string, CircuitoEletrico> = {
      c1: circ('c1', 'Iluminação sala', 'iluminacao', 127, 600),
      c2: circ('c2', 'Iluminação quartos', 'iluminacao', 127, 500),
      c3: circ('c3', 'Iluminação externa', 'iluminacao', 127, 400),
      c4: circ('c4', 'Tomadas sala', 'tomadas_uso_geral', 127, 1500),
      c5: circ('c5', 'Tomadas quartos', 'tomadas_uso_geral', 127, 1500),
      c6: circ('c6', 'Tomadas cozinha', 'tomadas_uso_geral', 127, 2000),
      c7: circ('c7', 'Chuveiro banho', 'tomadas_uso_especifico', 220, 5500),
      c8: circ('c8', 'Ar condicionado', 'tomadas_uso_especifico', 220, 2200),
      c9: circ('c9', 'Alarme', 'alarme', 127, 100),
      c10: circ('c10', 'Bomba trifásica', 'tomadas_uso_especifico', 380, 4000),
    };
    const p = projetoCom(circuitos);
    const r = gerarAutoMontagem(p, 'qd');
    const eq = calcularEquilibrioFases(p, r.modulos);
    // C8 (220 V, 2 fases) + C10 (380 V, 3 fases) misturam condutores -> DR4P (ficha DR grupo). Na ocupação de 24 DIN
    // (2 trilhos de 12) cabem o geral (3P), o DPS (2P), dois DR4P e 4 disjuntores; o LPT sobre eles deixa
    // R = 5500 + 4000/3, S = 4000/3 + 2200, T = 4000/3 + 100 -> desequilíbrio (R - T) / R = 79,024%.
    expect(eq.desequilibrioPct).toBeCloseTo(79.024, 3);
    expect(eq.porFase.R).toBeCloseTo(5500 + 4000 / 3, 6);
    expect(eq.porFase.S).toBeCloseTo(4000 / 3 + 2200, 6);
    expect(eq.porFase.T).toBeCloseTo(4000 / 3 + 100, 6);
    expect(r.resumo.faseR).toBeCloseTo(eq.porFase.R, 6);
    expect(r.resumo.faseS).toBeCloseTo(eq.porFase.S, 6);
    expect(r.resumo.faseT).toBeCloseTo(eq.porFase.T, 6);
    expect(r.avisos.some((a) => a.includes('Tomadas sala'))).toBe(true);
    const q = p.elements.qd as Component;
    const mon = { ...q, modulos: r.modulos };
    const probs = validarMontagemQuadro({ ...p, elements: { ...p.elements, qd: mon } }, mon);
    const desbal = probs.find((x) => x.codigo === 'quadro-fase-desbalanceada');
    expect(desbal).toMatchObject({ severidade: 'aviso' });
    expect(desbal?.mensagem).toContain('desequilíbrio de 79% acima do limite de 30%');
  });

  it('guloso pela maior carga primeiro: circuito maior vai para a primeira fase, os menores para as seguintes', () => {
    const p = projetoCom({
      a: circ('a', 'A Pequena', 'iluminacao', 127, 1000),
      b: circ('b', 'B Média', 'iluminacao', 127, 2000),
      c: circ('c', 'C Grande', 'iluminacao', 127, 5000),
    }, { modulosDIN: 12, montagem: 'embutir' });
    const r = gerarAutoMontagem(p, 'qd');
    const faseDe = (id: string): string | undefined => r.modulos.find((m) => m.circuitoId === id)?.fase;
    expect(faseDe('c')).toBe('R');
    expect(faseDe('b')).toBe('S');
    expect(faseDe('a')).toBe('T');
    const eq = calcularEquilibrioFases(p, r.modulos);
    expect(eq.porFase.R).toBeCloseTo(5000, 6);
    expect(eq.porFase.S).toBeCloseTo(2000, 6);
    expect(eq.porFase.T).toBeCloseTo(1000, 6);
  });

  it('3P reparte a carga entre R, S e T e o DR não soma o circuito já contado no disjuntor', () => {
    const p = projetoCom({
      c1: circ('c1', 'Força', 'tomadas_uso_especifico', 380, 3000),
    });
    const sf: ModuloQuadro[] = [{ id: 'a', tipo: '3P', polos: 3, corrente: 16, fase: 'R', circuitoId: 'c1' }];
    const eq3p = calcularEquilibrioFases(p, sf);
    expect(eq3p.porFase.R).toBeCloseTo(1000, 6);
    expect(eq3p.porFase.S).toBeCloseTo(1000, 6);
    expect(eq3p.porFase.T).toBeCloseTo(1000, 6);
    expect(eq3p.desequilibrioPct).toBeCloseTo(0, 6);

    const pDr = projetoCom({ c1: circ('c1', 'Tomadas', 'tomadas_uso_geral', 127, 1000) });
    const comDr: ModuloQuadro[] = [
      { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, fase: 'R', circuitoId: 'c1', circuitosIds: ['c1'] },
      { id: 'b', tipo: '1P', polos: 1, corrente: 16, fase: 'S', circuitoId: 'c1' },
    ];
    expect(calcularEquilibrioFases(pDr, comDr).total).toBe(1000);
    expect(calcularEquilibrioFases(pDr, comDr).porFase).toEqual({ R: 0, S: 1000, T: 0 });
  });
});
