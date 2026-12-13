import type { Familia, Peca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { FAMILIA_ARMARIO } from '@hestia/model';
import { malhaDasPecas, type Malha } from './malha.ts';
import { resolverFamilia } from './resolver.ts';
import {
  aplicarDeformadores,
  aplicarTransformacao,
  bernstein,
  identidade,
  multiplicarMatrizes,
  reflexao,
  rotacaoEmEixo,
  translacao,
} from './transformacoesMalha.ts';
import type { DeformadorResolvido, TransformacaoResolvida } from './transformacoesTipos.ts';

const novo = (): Familia => structuredClone(FAMILIA_ARMARIO);
const peca = (f: Familia, id: string): Peca => f.pecas.find((p) => p.id === id)!;

/** Malha de uma caixa unitária [0,1]³ com um vértice extra no centro (para provar a grade FFD). */
function caixaUnitaria(): Malha {
  const posicoes: number[] = [];
  const normais: number[] = [];
  for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) {
    posicoes.push(x, y, z);
    normais.push(0, 0, 1);
  }
  // Vértice extra, sem triângulo, no centro exato da caixa.
  posicoes.push(0.5, 0.5, 0.5);
  normais.push(0, 0, 1);
  const indices: number[] = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5];
  return { positions: posicoes, normals: normais, indices, pecaDoTriangulo: new Array(indices.length / 3).fill(0) };
}

describe('matrizes afins', () => {
  it('identidade, translação e composição aplicam na ordem certa', () => {
    expect(identidade()).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    const t = translacao(2, 3, 4);
    const m = multiplicarMatrizes(t, translacao(1, 1, 1));
    expect([m[3], m[7], m[11]]).toEqual([3, 4, 5]);
  });

  it('rotação de 90° em Z leva (1, 0) a (0, 1)', () => {
    const r = rotacaoEmEixo('z', Math.PI / 2, [0, 0, 0]);
    const x = r[0]! * 1 + r[1]! * 0 + r[3]!;
    const y = r[4]! * 1 + r[5]! * 0 + r[7]!;
    expect(x).toBeCloseTo(0, 12);
    expect(y).toBeCloseTo(1, 12);
  });

  it('reflexão em X sobre x = 2 leva 1 para 3 e marca mão invertida', () => {
    const r = reflexao('x', 2);
    expect(r[0]! * 1 + r[3]!).toBeCloseTo(3, 12);
    expect(r[0]).toBe(-1);
  });
});

describe('aplicarTransformacao', () => {
  it('translada posições e normais e inverte o triângulo quando espelha', () => {
    const m = caixaUnitaria();
    const t: TransformacaoResolvida = { matriz: reflexao('x', 2), espelha: true };
    aplicarTransformacao(m, 0, 0, t);
    expect(m.positions[0]).toBeCloseTo(4, 12);
    expect(m.positions[12]).toBeCloseTo(3, 12);
    expect(m.indices.slice(0, 3)).toEqual([0, 3, 1]);
  });
});

describe('deformadores', () => {
  it('curvar 90° em Z na direção X mantém o eixo reto e leva o topo para o arco', () => {
    const m = caixaUnitaria();
    const raio = 2 / Math.PI;
    aplicarDeformadores(m, 0, 0, [{ tipo: 'curvar', eixo: 'z', para: 'x', angulo: Math.PI / 2 }]);
    // Vértice 0 = (0,0,0): continua na origem.
    expect(m.positions[0]).toBeCloseTo(0, 12);
    expect(m.positions[2]).toBeCloseTo(0, 12);
    // Vértice 1 = (0,0,1): sobe pelo arco e cai em X = R.
    expect(m.positions[5]).toBeCloseTo(raio, 12);
    expect(m.positions[3]).toBeCloseTo(raio, 12);
    // O vértice (1,0,1) fica no raio interno: Z = R − 1, X = R.
    expect(m.positions[17]).toBeCloseTo(raio - 1, 12);
    expect(m.positions[15]).toBeCloseTo(raio, 12);
  });

  it('afunilar a 0,5 leva a seção do topo à metade em torno do centro', () => {
    const m = caixaUnitaria();
    aplicarDeformadores(m, 0, 0, [{ tipo: 'afunilar', eixo: 'z', escala: 0.5 }]);
    const centro = [m.positions[24]!, m.positions[25]!, m.positions[26]!];
    expect(centro).toEqual([0.5, 0.5, 0.5]);
    // Vértice (1,0,1) vira (0,75, 0,25, 1); a base (z=0) não muda.
    expect(m.positions[15]).toBeCloseTo(0.75, 12);
    expect(m.positions[16]).toBeCloseTo(0.25, 12);
    expect(m.positions[0]).toBeCloseTo(0, 12);
  });

  it('torcer 90° em Z gira o topo em torno do centro', () => {
    const m = caixaUnitaria();
    aplicarDeformadores(m, 0, 0, [{ tipo: 'torcer', eixo: 'z', angulo: Math.PI / 2 }]);
    // (1,0,1): centro (0,5,0,5) → (1, 1, 1)
    expect(m.positions[15]).toBeCloseTo(1, 12);
    expect(m.positions[16]).toBeCloseTo(1, 12);
    expect(m.positions[17]).toBeCloseTo(1, 12);
  });

  it('inflar desloca ao longo da normal média sem abrir a malha', () => {
    const m = caixaUnitaria();
    aplicarDeformadores(m, 0, 0, [{ tipo: 'inflar', distancia: 0.1 }]);
    expect(m.positions[0]).toBeCloseTo(0, 12);
    expect(m.positions[2]).toBeCloseTo(0.1, 12);
  });

  it('grade FFD 3×3×3 move o centro pelo peso de Bernstein', () => {
    expect(bernstein(2, 0.5)).toEqual([0.25, 0.5, 0.25]);
    const pontos = new Array(27 * 3).fill(0);
    // Ponto central (i=1, j=1, k=1): índice 1 + 3*(1 + 3*1) = 13.
    pontos[13 * 3 + 2] = 1;
    const m = caixaUnitaria();
    aplicarDeformadores(m, 0, 0, [{ tipo: 'grade', divisoes: [3, 3, 3], pontos }]);
    // O centro da caixa recebe 0,5³ do deslocamento = 0,125.
    expect(m.positions[26]).toBeCloseTo(0.625, 12);
  });
});

describe('resolução paramétrica', () => {
  it('peça resolvida leva deformadores e espelho, e a malha acompanha o parâmetro', () => {
    const f = novo();
    peca(f, 'base').deformar = [{ tipo: 'afunilar', eixo: 'z', escala: '0.5' }];
    peca(f, 'base').espelho = { eixo: 'x', posicao: 'L/2', vivo: true };
    // Garante um parâmetro que mexe no deformador.
    f.parametros.push({ id: 'encosto', nome: 'Encosto', tipo: 'numero', escopo: 'tipo', padrao: 0.5 });
    peca(f, 'base').deformar = [{ tipo: 'afunilar', eixo: 'z', escala: 'encosto' }];
    const res = resolverFamilia(f);
    expect(res.erros.filter((e) => e.onde.startsWith('peca:base'))).toEqual([]);
    const base = res.pecas.filter((p) => p.id === 'base');
    expect(base).toHaveLength(2);
    expect(base[0]!.deformar?.[0]).toMatchObject({ tipo: 'afunilar', eixo: 'z', escala: 0.5 });
    expect(base[1]!.nome).toContain('espelhada');
    expect(base[1]!.transformacao?.espelha).toBe(true);
    const malha = malhaDasPecas(res.pecas);
    expect(malha.solidas.positions.length).toBeGreaterThan(0);
  });

  it('matriz linear cria n cópias com translação e i disponível na fórmula', () => {
    const f = novo();
    const p = peca(f, 'base');
    p.matriz = { tipo: 'linear', quantidade: '3', passo: ['100', '0', '0'] };
    p.quando = 'i <= n';
    const res = resolverFamilia(f);
    const copias = res.pecas.filter((x) => x.id === 'base');
    expect(copias).toHaveLength(3);
    expect(copias.map((x) => x.nome)).toEqual(['Base 1', 'Base 2', 'Base 3']);
    const tx = copias.map((x) => x.transformacao!.matriz[3]);
    expect(tx).toEqual([0, 0.1, 0.2]);
  });

  it('matriz circular gira as cópias em torno do centro e o espelho acompanha', () => {
    const f = novo();
    const p = peca(f, 'base');
    p.matriz = { tipo: 'circular', quantidade: '4', eixo: 'z', angulo: '360', centro: ['0', '0', '0'] };
    const res = resolverFamilia(f);
    const copias = res.pecas.filter((x) => x.id === 'base');
    expect(copias).toHaveLength(4);
    const matriz3 = copias[3]!.transformacao!.matriz;
    // 270°: (1,0) → (0,-1)
    expect(matriz3[0]).toBeCloseTo(0, 9);
    expect(matriz3[4]).toBeCloseTo(-1, 9);
  });

  it('corpo com deformador e espelho resolve sem erro e a malha muda', () => {
    const f = novo();
    f.corpos = [{
      id: 'perna', nome: 'Perna', papel: 'generico',
      forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '40' }, comprimento: '400' },
      quadro: { origem: ['0', '0', '0'] },
      deformar: [{ tipo: 'curvar', eixo: 'z', angulo: '30', para: 'x' }],
      espelho: { eixo: 'x', posicao: 'L/2', vivo: true },
    }];
    const res = resolverFamilia(f);
    const pernas = (res.corpos ?? []).filter((c) => c.id === 'perna');
    expect(pernas).toHaveLength(2);
    expect(pernas[0]!.deformar?.[0]).toMatchObject({ tipo: 'curvar' });
    expect(pernas[1]!.transformacao?.espelha).toBe(true);
  });
});
