import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { diagnosticarEletrica } from './diagnosticoEletrico.ts';
import { fiacaoDoProjeto } from './fiacao.ts';

/* Rede desligada do quadro: cx1 -t2- cx2 -t3- cxs, com luminárias em cx1 e cx2 e o paralelo em cxs e cx1. `t1` chega (ou não) ao quadro. */

const IDS = ['fam_quadro_distribuicao_eletrico', 'fam_eletroduto_rigido', 'fam_caixa_octogonal', 'fam_caixa_4x2', 'fam_interruptor_paralelo', 'fam_luz_plafon'];
const FAMILIAS = IDS.map((id): Familia => structuredClone(familiaDaBiblioteca(id)!));

const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});
const tubo = (id: string, L: number): Component => comp(id, 'fam_eletroduto_rigido', { typeId: 'dn20', values: { L } });

function cena(comQuadro: boolean): Project {
  const els = [
    comp('qd', 'fam_quadro_distribuicao_eletrico'), tubo('t1', 3000), comp('cx1', 'fam_caixa_octogonal'), tubo('t2', 2000), comp('cx2', 'fam_caixa_octogonal'), tubo('t3', 1000), comp('cxs', 'fam_caixa_4x2'),
    comp('lamp1', 'fam_luz_plafon', { caixaId: 'cx1' }), comp('lamp2', 'fam_luz_plafon', { caixaId: 'cx2' }),
    comp('int1', 'fam_interruptor_paralelo', { caixaId: 'cxs' }), comp('int2', 'fam_interruptor_paralelo', { caixaId: 'cx1' }),
  ];
  const por = new Map(els.map((e) => [e.id, e]));
  const pares: [string, string, string, string][] = [['cx1', 'b', 't2', 'a'], ['t2', 'b', 'cx2', 'a'], ['cx2', 'b', 't3', 'a'], ['t3', 'b', 'cxs', 'a']];
  if (comQuadro) pares.push(['qd', 'a', 't1', 'a'], ['t1', 'b', 'cx1', 'a']);
  for (const [a, la, b, lb] of pares) {
    por.get(a)!.ligacoes = { ...por.get(a)!.ligacoes, [la]: { componenteId: b, ligacaoId: lb } };
    por.get(b)!.ligacoes = { ...por.get(b)!.ligacoes, [lb]: { componenteId: a, ligacaoId: la } };
  }
  return {
    ...createEmptyProject('t'),
    componentFamilies: Object.fromEntries(FAMILIAS.map((f) => [f.id, f])),
    elements: Object.fromEntries(els.map((e) => [e.id, e])),
    circuitosEletricos: { C1: { id: 'C1', nome: 'C1', tipo: 'iluminacao', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: ['lamp1', 'lamp2', 'int1', 'int2'].map((componenteId) => ({ componenteId, potenciaVA: 100 })) } },
    comandosEletricos: { cmd1: { id: 'cmd1', interruptorId: 'int1', interruptoresExtras: ['int2'], luminariaIds: ['lamp1', 'lamp2'], tipo: 'paralelo' } },
  };
}

describe('fiação sem caminho até o quadro', () => {
  it('não leva retorno nem viajante em trecho nenhum, e o diagnóstico avisa cada ponto', () => {
    const p = cena(false);
    const f = fiacaoDoProjeto(p);
    expect(f.condutores).toEqual([]);
    expect(f.trechos).toEqual({});
    expect(f.semCaminho.map((s) => s.componenteId).sort()).toContain('lamp1');
    const avisos = diagnosticarEletrica(p).filter((d) => d.codigo === 'ponto_sem_eletroduto').map((d) => d.elementId).sort();
    expect(avisos).toEqual(['int1', 'int2', 'lamp1', 'lamp2']);
  });

  it('com o caminho, a mesma rede leva todos os papéis', () => {
    const papeis = new Set(fiacaoDoProjeto(cena(true)).condutores.map((c) => c.papel));
    expect([...papeis].sort()).toEqual(['fase', 'neutro', 'retorno', 'terra', 'viajante']);
  });
});
