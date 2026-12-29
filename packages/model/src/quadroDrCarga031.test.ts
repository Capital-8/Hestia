import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  avaliarCargaDoDr,
  conferirQuadro,
  createEmptyProject,
  gerarAutoMontagem,
  type CircuitoEletrico,
  type Component,
  type FaseModulo,
  type ModuloQuadro,
  type Project,
} from './index.ts';

/*
 * DR dimensionado pela carga dos circuitos nas fases realmente atribuídas: 127 V soma na fase e no neutro;
 * 220 V soma nas duas fases; sem fator de demanda; nunca menor que o maior disjuntor do grupo.
 */

function projeto(circuitos: Record<string, CircuitoEletrico>, modulos: ModuloQuadro[] = [], values: Component['values'] = { modulosDIN: 24 }): Project {
  const p = createEmptyProject('dr-carga');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values, modulos,
  };
  p.circuitosEletricos = circuitos;
  return p;
}

const circ = (id: string, nome: string, tensao: number, va: number): CircuitoEletrico => ({
  id, nome, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao, cor: '#d9480f', pontos: [{ componenteId: 'p', potenciaVA: va }],
});

describe('DR do quadro: carga somada pelos condutores reais', () => {
  it('C15 a C18: três de 5500 VA e um de 1500 VA em 220 V pedem DR de 63 A (fase mais carregada 56,82 A)', () => {
    // Fases da montagem: C15 R, C16 S, C17 T, C18 R (empate de 5500 VA resolve em R).
    // Somando 220 V nas duas fases de cada um:
    // R = 25 + 25 + 6,818 = 56,818 A; S = 25 + 25 = 50 A; T = 25 + 25 + 6,818 = 56,818 A.
    // Maior disjuntor = 25 A; 56,818 A -> próximo comercial de DR = 63 A.
    const p = projeto({
      c15: circ('c15', 'C15', 220, 5500),
      c16: circ('c16', 'C16', 220, 5500),
      c17: circ('c17', 'C17', 220, 5500),
      c18: circ('c18', 'C18', 220, 1500),
    });
    const r = gerarAutoMontagem(p, 'qd');
    const drs = r.modulos.filter((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P');
    expect(drs).toHaveLength(1);
    expect(drs[0]).toMatchObject({ tipo: 'DR4P', polos: 4, corrente: 63 });
    expect(drs[0]!.circuitosIds).toEqual(['c15', 'c16', 'c17', 'c18']);
    expect(drs[0]!.corrente).toBeGreaterThan(56.818 - 1e-3);
  });

  it('dois circuitos de 127 V na mesma fase somam a corrente na fase e no neutro', () => {
    const cs = [circ('c1', 'C1', 127, 1000), circ('c2', 'C2', 127, 1000)];
    const mesma = new Map<string, FaseModulo>([['c1', 'R'], ['c2', 'R']]);
    const a = avaliarCargaDoDr(cs, mesma, () => 10);
    // 1000 / 127 = 7,874 A cada; mesma fase: R = 15,748 A e N = 15,748 A -> DR de 2 polos, 16 A (maior que 10 A).
    expect(a.porCondutor.R).toBeCloseTo(15.748, 3);
    expect(a.porCondutor.N).toBeCloseTo(15.748, 3);
    expect(a.polos).toBe(2);
    expect(a.correnteA).toBeCloseTo(15.748, 3);
    expect(a.necessariaA).toBeGreaterThan(10);
  });

  it('em fases diferentes o DR é de 4 polos (R+N e S+N não são os mesmos dois condutores)', () => {
    const p = projeto({
      c1: circ('c1', 'C1', 127, 1000),
      c2: circ('c2', 'C2', 127, 1000),
    });
    const r = gerarAutoMontagem(p, 'qd');
    const dr = r.modulos.find((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P')!;
    // Fases reais: C1 R e C2 S -> {R, S, N} -> 4 polos.
    // N = 1000/127 + 1000/127 = 15,748 A -> próximo comercial = 16 A.
    expect(dr).toMatchObject({ tipo: 'DR4P', polos: 4, corrente: 16 });
  });

  it('grupo acima do maior DR comercial (125 A) é dividido em mais de um DR', () => {
    // 4 × 5000 VA em 127 V: 39,37 A cada, disjuntores de 40 A; fases R, S, T, R.
    // Três circuitos: N = 3 × 39,37 = 118,11 A -> cabe em 125 A; quarto levaria N a 157,48 A > 125 A.
    const p = projeto({
      c1: circ('c1', 'C1', 127, 5000),
      c2: circ('c2', 'C2', 127, 5000),
      c3: circ('c3', 'C3', 127, 5000),
      c4: circ('c4', 'C4', 127, 5000),
    });
    const r = gerarAutoMontagem(p, 'qd');
    const drs = r.modulos.filter((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P');
    expect(drs).toHaveLength(2);
    expect(drs.map((d) => d.circuitosIds)).toEqual([['c1', 'c2', 'c3'], ['c4']]);
    // Primeiro: 118,11 A -> próximo comercial 125 A, 4 polos (fases diferentes + neutro).
    expect(drs[0]).toMatchObject({ tipo: 'DR4P', polos: 4, corrente: 125 });
    // Segundo: 39,37 A -> próximo comercial 40 A (também >= disjuntor de 40 A), 127 V em R+N -> 2 polos.
    expect(drs[1]).toMatchObject({ tipo: 'DR2P', polos: 2, corrente: 40 });
    expect(r.avisos.some((a) => a.includes('ficou de fora'))).toBe(false);
  });

  it('DR escolhido à mão não é trocado pelo diagnóstico nem pela prévia da auto-montagem', () => {
    const circuitos = {
      c15: circ('c15', 'C15', 220, 5500),
      c16: circ('c16', 'C16', 220, 5500),
      c17: circ('c17', 'C17', 220, 5500),
      c18: circ('c18', 'C18', 220, 1500),
    };
    const modulos: ModuloQuadro[] = [
      { id: 'dr', tipo: 'DR4P', polos: 4, corrente: 25, curva: 'C', ligado: true, circuitoId: 'c15', circuitosIds: ['c15', 'c16', 'c17', 'c18'] },
      { id: 'm15', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c15' },
      { id: 'm16', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c16' },
      { id: 'm17', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c17' },
      { id: 'm18', tipo: '2P', polos: 2, corrente: 10, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c18' },
    ];
    const p = projeto(circuitos, structuredClone(modulos));
    const qd = p.elements.qd as Component;
    const itens = conferirQuadro(p, qd, {});
    expect(itens.some((i) => i.codigo === 'dr_abaixo_carga' && i.severidade === 'aviso')).toBe(true);
    // O diagnóstico apenas avisa, sem alterar a peça escolhida à mão.
    expect((p.elements.qd as Component).modulos!.find((m) => m.id === 'dr')!.corrente).toBe(25);
    const auto = gerarAutoMontagem(p, 'qd');
    expect(auto.modulos.some((m) => m.id === 'dr')).toBe(false);
    expect((p.elements.qd as Component).modulos!.find((m) => m.id === 'dr')!.corrente).toBe(25);
  });

  it('quadro antigo com DR de 25 A recebe o aviso com as duas correntes, sem bloquear', () => {
    const circuitos = {
      c15: circ('c15', 'C15', 220, 5500),
      c16: circ('c16', 'C16', 220, 5500),
      c17: circ('c17', 'C17', 220, 5500),
      c18: circ('c18', 'C18', 220, 1500),
    };
    const modulos: ModuloQuadro[] = [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral' },
      { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, rotulo: 'DPS' },
      { id: 'dr', tipo: 'DR4P', polos: 4, corrente: 25, curva: 'C', ligado: true, circuitoId: 'c15', circuitosIds: ['c15', 'c16', 'c17', 'c18'] },
      { id: 'm15', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c15' },
      { id: 'm16', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c16' },
      { id: 'm17', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c17' },
      { id: 'm18', tipo: '2P', polos: 2, corrente: 10, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c18' },
    ];
    const p = projeto(circuitos, modulos);
    const itens = conferirQuadro(p, p.elements.qd as Component, {});
    const aviso = itens.find((i) => i.codigo === 'dr_abaixo_carga')!;
    expect(aviso).toBeDefined();
    expect(aviso.severidade).toBe('aviso');
    expect(aviso.moduloId).toBe('dr');
    expect(aviso.dados).toEqual({ nome: 'C15', corrente: 25, carga: 56.8 });
    expect((p.elements.qd as Component).modulos!.find((m) => m.id === 'dr')!.corrente).toBe(25);
  });
});
