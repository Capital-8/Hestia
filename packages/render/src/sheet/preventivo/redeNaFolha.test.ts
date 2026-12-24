import { createEmptyProject, familiaDaBiblioteca, type CircuitoEletrico, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { planPartsOf } from '../viewports.ts';
import { eletricosForaDoPreventivo } from './redeNaFolha.ts';

/* Cena: qd -t1- cx1 -t2- cx2, com uma luminária em cx2; `solto` é um eletroduto sem circuito. */

const IDS = ['fam_quadro_distribuicao_eletrico', 'fam_eletroduto_rigido', 'fam_caixa_octogonal', 'fam_luz_plafon'];
const FAMILIAS: Familia[] = IDS.map((id) => structuredClone(familiaDaBiblioteca(id)!));

const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});
const tubo = (id: string): Component => comp(id, 'fam_eletroduto_rigido', { typeId: 'dn20', values: { L: 2000 } });

function cena(tipo: CircuitoEletrico['tipo']): Project {
  const els = [comp('qd', 'fam_quadro_distribuicao_eletrico'), tubo('t1'), comp('cx1', 'fam_caixa_octogonal'), tubo('t2'), comp('cx2', 'fam_caixa_octogonal'), comp('lamp', 'fam_luz_plafon', { caixaId: 'cx2' }), tubo('solto')];
  const por = new Map(els.map((e) => [e.id, { ...e, ligacoes: {} as NonNullable<Component['ligacoes']> }]));
  for (const [a, la, b, lb] of [['qd', 'a', 't1', 'a'], ['t1', 'b', 'cx1', 'a'], ['cx1', 'b', 't2', 'a'], ['t2', 'b', 'cx2', 'a']] as const) {
    por.get(a)!.ligacoes[la] = { componenteId: b, ligacaoId: lb };
    por.get(b)!.ligacoes[lb] = { componenteId: a, ligacaoId: la };
  }
  return {
    ...createEmptyProject('t'),
    componentFamilies: Object.fromEntries(FAMILIAS.map((f) => [f.id, f])),
    elements: Object.fromEntries([...por.values()].map((e) => [e.id, e])),
    circuitosEletricos: { C1: { id: 'C1', nome: 'C1', tipo, quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'lamp', potenciaVA: 100 }] } },
  };
}

describe('rede elétrica na folha do preventivo', () => {
  it.each(['alarme', 'emergencia'] as const)('circuito de %s: eletrodutos, caixas e ponto continuam na folha', (tipo) => {
    const fora = eletricosForaDoPreventivo(cena(tipo));
    for (const id of ['t1', 't2', 'cx2', 'lamp', 'solto']) expect(fora.has(id), id).toBe(false);
  });

  it.each(['iluminacao', 'tomadas_uso_geral'] as const)('circuito comum (%s): a rede sai; o eletroduto sem circuito fica', (tipo) => {
    const fora = eletricosForaDoPreventivo(cena(tipo));
    for (const id of ['t1', 't2', 'cx1', 'cx2', 'lamp']) expect(fora.has(id), id).toBe(true);
    expect(fora.has('solto')).toBe(false);
  });

  it('na vista de planta do preventivo o eletroduto de alarme é desenhado e o da rede comum não', () => {
    const tracos = (tipo: CircuitoEletrico['tipo']): number => {
      const p = cena(tipo);
      p.planViews = [{ id: 'pv', levelId: 'lv_0', name: 'Preventivo', discipline: 'preventivo' }];
      const view = { kind: 'plan' as const, levelId: 'lv_0', planId: 'pv' };
      return planPartsOf(p, 'lv_0', { id: 'v', view, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 50 }, 'pt', 'pv').paths.length;
    };
    expect(tracos('alarme')).toBeGreaterThan(tracos('tomadas_uso_geral'));
  });
});
