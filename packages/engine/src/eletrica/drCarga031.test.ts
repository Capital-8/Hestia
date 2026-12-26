import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { diagnosticarEletrica } from './diagnosticoEletrico.ts';

/*
 * O diagnóstico elétrico avisa o DR montado abaixo da carga dos circuitos que ele protege, com as duas correntes,
 * sem alterar a peça escolhida à mão nem bloquear a montagem.
 */

const circ = (id: string, nome: string, va: number): CircuitoEletrico => ({
  id, nome, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 220, cor: '#d9480f', pontos: [{ componenteId: 'p', potenciaVA: va }],
});

function projetoComDr(correnteDr: number): { p: Project; modulos: ModuloQuadro[] } {
  const p = createEmptyProject('dr-diagnostico');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral' },
    { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, rotulo: 'DPS' },
    { id: 'dr', tipo: 'DR4P', polos: 4, corrente: correnteDr, curva: 'C', ligado: true, circuitoId: 'c1', circuitosIds: ['c1', 'c2', 'c3', 'c4'] },
    { id: 'm1', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c1' },
    { id: 'm2', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c2' },
    { id: 'm3', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c3' },
    { id: 'm4', tipo: '2P', polos: 2, corrente: 10, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c4' },
  ];
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QDX', modulos,
  } as Component;
  p.circuitosEletricos = {
    c1: circ('c1', 'C1', 5500),
    c2: circ('c2', 'C2', 5500),
    c3: circ('c3', 'C3', 5500),
    c4: circ('c4', 'C4', 1500),
  };
  return { p, modulos };
}

describe('diagnóstico elétrico: DR abaixo da carga', () => {
  it('acusa o DR de 25 A com a carga calculada de 56,8 A, sem trocar nem bloquear', () => {
    // 220 V: 5500/220 = 25 A; 1500/220 = 6,818 A. Fases R, S, T, T:
    // R = 25 + 25 + 6,818 = 56,818 A; S = 25 + 25 + 6,818 = 56,818 A; T = 25 + 25 = 50 A -> carga 56,8 A.
    const { p, modulos } = projetoComDr(25);
    const itens = diagnosticarEletrica(p).filter((d) => d.codigo === 'dr_abaixo_carga');
    expect(itens).toEqual([{ codigo: 'dr_abaixo_carga', elementId: 'qd', valor: 25, limite: 56.8 }]);
    expect(modulos.find((m) => m.id === 'dr')!.corrente).toBe(25);
  });

  it('DR de 63 A não gera aviso', () => {
    const { p } = projetoComDr(63);
    expect(diagnosticarEletrica(p).filter((d) => d.codigo === 'dr_abaixo_carga')).toEqual([]);
  });
});
