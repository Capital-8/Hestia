import { describe, expect, it } from 'vitest';
import {
  alternarCadeadoDaDivisao,
  alternarCadeadoDaPeca,
  criarFamiliaCaixaria,
  dividirVaoEmIguais,
  encontrarVao,
  estadoCadeadoDaDivisao,
  estadoCadeadoDaPeca,
  posicoesDaDivisao,
  sincronizarCaixaria,
  type Familia,
} from './index.ts';

/*
 * Cadeado "acompanhar o tamanho" (E8): um clique trava a cota na medida fixa; outro clique devolve a cota ao móvel.
 * Medidas literais em mm. A prateleira de uma caixa de 800 mm tem 800 − 2 × 18 = 764 mm de largura.
 */

const larguraPadrao = 800;
const espessura = 18;
const larguraDaPrateleira = larguraPadrao - 2 * espessura;

function comPrateleira(L = larguraPadrao, A = 720): { f: Familia; pecaId: string; itemId: string } {
  const f = criarFamiliaCaixaria({ L, A, P: 560 });
  expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
  const itemId = f.caixaria!.raiz.divisao!.itens[0]!.id;
  const pecaId = f.pecas.find((p) => p.papel === 'prateleira')!.id;
  return { f, pecaId, itemId };
}

function formulaDaPeca(f: Familia, pecaId: string): { largura: string; origemZ: string } {
  const p = f.pecas.find((x) => x.id === pecaId)!;
  return { largura: p.tamanho[0], origemZ: p.origem[2] };
}

function trocarPadrao(f: Familia, id: 'L' | 'A' | 'P', mm: number): void {
  const p = f.parametros.find((x) => x.id === id)!;
  p.padrao = mm;
  sincronizarCaixaria(f);
}

describe('cadeado da peça (acompanha × medida fixa)', () => {
  it('trava a largura da prateleira e ela deixa de acompanhar o móvel', () => {
    const { f, pecaId } = comPrateleira();
    expect(estadoCadeadoDaPeca(f, pecaId, 0)).toBe('acompanha');
    expect(formulaDaPeca(f, pecaId).largura).toContain('L');

    expect(alternarCadeadoDaPeca(f, pecaId, 0, [18, 0, 333], [larguraDaPrateleira, 542, espessura])).toBeNull();
    expect(estadoCadeadoDaPeca(f, pecaId, 0)).toBe('fixa');
    expect(formulaDaPeca(f, pecaId).largura).toBe(String(larguraDaPrateleira));

    trocarPadrao(f, 'L', 1200);
    expect(formulaDaPeca(f, pecaId).largura).toBe(String(larguraDaPrateleira));

    expect(alternarCadeadoDaPeca(f, pecaId, 0, [18, 0, 333], [larguraDaPrateleira, 542, espessura])).toBeNull();
    expect(estadoCadeadoDaPeca(f, pecaId, 0)).toBe('acompanha');
    expect(formulaDaPeca(f, pecaId).largura).toContain('L');
  });

  it('trava só o eixo pedido: a altura da mesma peça continua acompanhando', () => {
    const { f, pecaId } = comPrateleira();
    expect(alternarCadeadoDaPeca(f, pecaId, 0, [18, 0, 333], [larguraDaPrateleira, 542, espessura])).toBeNull();
    expect(estadoCadeadoDaPeca(f, pecaId, 0)).toBe('fixa');
    expect(estadoCadeadoDaPeca(f, pecaId, 1)).toBe('acompanha');
    expect(estadoCadeadoDaPeca(f, pecaId, 2)).toBe('acompanha');
  });

  it('recusa peça que não é da caixaria', () => {
    const { f } = comPrateleira();
    f.pecas.push({ id: 'livre', nome: 'Peça livre', papel: 'generica', eixo: 'z', origem: ['0', '0', '0'], tamanho: ['100', '100'], espessura: '18' });
    expect(alternarCadeadoDaPeca(f, 'livre', 0, [0, 0, 0], [100, 100, 18])).toContain('não é da caixaria');
    expect(estadoCadeadoDaPeca(f, 'livre', 0)).toBe('acompanha');
  });
});

describe('cadeado da divisão (acompanha o espaço × cota fixa)', () => {
  it('trava a prateleira na cota atual e depois solta mantendo a posição', () => {
    const { f, itemId } = comPrateleira(800, 720);
    expect(estadoCadeadoDaDivisao(f, 'raiz', itemId)).toBe('acompanha');
    expect(posicoesDaDivisao(f, 'raiz', 684, espessura)).toEqual([333]);

    expect(alternarCadeadoDaDivisao(f, 'raiz', itemId, 333, 684, espessura)).toBeNull();
    expect(estadoCadeadoDaDivisao(f, 'raiz', itemId)).toBe('fixa');
    expect(encontrarVao(f.caixaria!.raiz, 'raiz')!.vao.divisao!.itens[0]).toMatchObject({ modo: 'fixo_inicio', valor: 333 });

    trocarPadrao(f, 'A', 900);
    expect(posicoesDaDivisao(f, 'raiz', 864, espessura)).toEqual([333]);

    expect(alternarCadeadoDaDivisao(f, 'raiz', itemId, 333, 864, espessura)).toBeNull();
    expect(estadoCadeadoDaDivisao(f, 'raiz', itemId)).toBe('acompanha');
    const fracao = f.caixaria!.raiz.divisao!.itens[0]!.valor;
    expect(fracao).toBeCloseTo(333 / (864 - espessura), 2);

    trocarPadrao(f, 'A', 1000);
    expect(posicoesDaDivisao(f, 'raiz', 964, espessura)![0]!).toBeCloseTo(fracao * (964 - espessura), 1);
  });

  it('recusa item inexistente sem mexer na família', () => {
    const { f, itemId } = comPrateleira();
    const antes = JSON.stringify(f.caixaria);
    expect(alternarCadeadoDaDivisao(f, 'raiz', 'nao_existe', 333, 684, espessura)).toContain('não existe');
    expect(JSON.stringify(f.caixaria)).toBe(antes);
    expect(itemId.length).toBeGreaterThan(0);
  });
});
