import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import { compilarFrentes, compilarFrentesCompleto } from './caixariaFrentesCompilar.ts';
import { definirFrente, type FrenteModulo } from './frentesModulo.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { tentar } from './expressao.ts';
import { definirMedidaFinal } from './medidasFinais.ts';
import type { Familia, Peca } from './tipos.ts';

// Caixa padrão: L 800, A 720, P 560, espessura 18, sem rodapé e sem tampo (valores LITERAIS, calculados à mão).
// As posições e tamanhos das peças são FÓRMULAS: `valores` avalia cada uma com as medidas informadas.

const L = 800;
const A = 720;
const P = 560;
const ESP = 18;

const frente = (id: string, tipo: FrenteModulo['tipo'], c0: number, c1: number, r0: number, r1: number): FrenteModulo => ({
  id,
  area: { id: `a-${id}`, c0, c1, r0, r1 },
  tipo,
});

/** Avalia uma lista de fórmulas da frente com as medidas dadas (mm). */
const valores = (formulas: readonly string[], largura: number, altura: number): number[] =>
  formulas.map((src) => {
    const r = tentar(src, { L: largura, A: altura, P, esp: ESP });
    if (!r.ok) throw new Error(r.erro.message);
    return Number(r.valor);
  });

const peca = (pecas: readonly Peca[], id: string): Peca => {
  const achada = pecas.find((p) => p.id === id);
  if (!achada) throw new Error(`peça ${id} não existe`);
  return achada;
};

describe('caixariaFrentesCompilar: compilarFrentes', () => {
  it('porta de área única: 1 peça, origem (2, -esp, 2), tamanho 796 × 716, espessura esp, papel porta', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('p1', 'porta', 0, 0, 0, 0), 1, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas).toHaveLength(1);
    const porta = pecas[0]!;
    expect(porta.id).toBe('cx_frente_p1');
    expect(valores(porta.origem, L, A)).toEqual([2, -18, 2]);
    expect(valores(porta.tamanho, L, A)).toEqual([796, 716]);
    expect(porta.espessura).toBe('esp');
    expect(porta.papel).toBe('porta');
    expect(porta.material).toBe('mat_porta');
    expect(porta.grupo).toBe('a-p1');
  });

  it('gavetas na mesma área: 3 peças, largura 794 com x 3, altura 236 e z 3, 242, 481', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('g1', 'gavetas', 0, 0, 0, 0), 1, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas.map((p) => p.id)).toEqual(['cx_frente_g1_1', 'cx_frente_g1_2', 'cx_frente_g1_3']);
    for (const p of pecas) {
      expect(valores(p.tamanho, L, A)).toEqual([794, 236]);
      expect(valores(p.origem, L, A)[0]).toBe(3);
      expect(valores(p.origem, L, A)[1]).toBe(-18);
    }
    expect(pecas.map((p) => valores(p.origem, L, A)[2])).toEqual([3, 242, 481]);
    expect(pecas.every((p) => p.papel === 'frente_gaveta' && p.espessura === 'esp')).toBe(true);
  });

  it('área da coluna direita com divisória no meio: faces 391 e 409, largura 387, origem x 411', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    // Grade xs [0, 391, 409, 800]: células 0 (0..391), 1 (faixa da divisória, 391..409) e 2 (409..800).
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('d1', 'porta', 2, 2, 0, 0), 3, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas).toHaveLength(1);
    expect(valores(pecas[0]!.tamanho, L, A)[0]).toBe(387);
    expect(valores(pecas[0]!.origem, L, A)[0]).toBe(411);
  });

  it('a mesma área acompanha outra medida: com L 1200, a divisória vai a 591 e a coluna direita dá 587 e x 611', () => {
    // L 1200: interior 18..1182 (luz 1146), meio em 18 + 573 = 591; faces 591 e 609. Coluna direita: 609..1200.
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('d1', 'porta', 2, 2, 0, 0), 3, 1)).toBeNull();
    const pecas = compilarFrentes(cx, 1200, A, P, ESP);
    expect(pecas).toHaveLength(1);
    expect(valores(pecas[0]!.tamanho, 1200, A)[0]).toBe(587);
    expect(valores(pecas[0]!.origem, 1200, A)[0]).toBe(611);
  });

  it('tipo nenhuma: nenhuma peça', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('n1', 'nenhuma', 0, 0, 0, 0), 1, 1)).toBeNull();
    expect(compilarFrentes(cx, L, A, P, ESP)).toEqual([]);
  });

  it('família sem frentes: lista vazia, sem campo frentes e sem peça cx_frente', () => {
    const f = criarFamiliaCaixaria();
    sincronizarCaixaria(f);
    expect(f.caixaria?.frentes).toBeUndefined();
    expect(compilarFrentes(f.caixaria!, L, A, P, ESP)).toEqual([]);
    expect(f.pecas.map((p) => p.id)).toEqual(['cx_latE', 'cx_latD', 'cx_base', 'cx_topo', 'cx_fundo']);
    expect(f.pecas.some((p) => p.id.startsWith('cx_frente'))).toBe(false);
  });
});

describe('caixariaFrentesCompilar: família sincronizada e medida final', () => {
  it('com porta de área única, sincronizarCaixaria põe cx_frente_p1 em f.pecas (796 × 716 em L 800, A 720)', () => {
    const f = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('p1', 'porta', 0, 0, 0, 0), 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    const porta = peca(f.pecas, 'cx_frente_p1');
    expect(valores(porta.origem, L, A)).toEqual([2, -18, 2]);
    expect(valores(porta.tamanho, L, A)).toEqual([796, 716]);
  });

  it('padrao de L 1200 (definirMedidaFinal) recompila a porta: largura 1196 e x 2', () => {
    const f: Familia = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('p1', 'porta', 0, 0, 0, 0), 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();
    const porta = peca(f.pecas, 'cx_frente_p1');
    expect(valores(porta.tamanho, 1200, A)).toEqual([1196, 716]);
    expect(valores(porta.origem, 1200, A)[0]).toBe(2);
  });

  it('padrao de A 900 (definirMedidaFinal) recompila a porta: altura 896', () => {
    const f: Familia = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('p1', 'porta', 0, 0, 0, 0), 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    expect(definirMedidaFinal(f, 'A', 900)).toBeNull();
    const porta = peca(f.pecas, 'cx_frente_p1');
    expect(valores(porta.tamanho, L, 900)).toEqual([796, 896]);
  });

  it('gavetas com A 900: altura 296 cada e z 3, 302, 601', () => {
    const f: Familia = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('g1', 'gavetas', 0, 0, 0, 0), 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    expect(definirMedidaFinal(f, 'A', 900)).toBeNull();
    const gavetas = ['cx_frente_g1_1', 'cx_frente_g1_2', 'cx_frente_g1_3'].map((id) => peca(f.pecas, id));
    for (const g of gavetas) expect(valores(g.tamanho, L, 900)).toEqual([794, 296]);
    expect(gavetas.map((g) => valores(g.origem, L, 900)[2])).toEqual([3, 302, 601]);
  });
});

describe('caixariaFrentesCompilar: porta de correr dentro da luz útil', () => {
  // Área 0..800, folga 2 → U = 796. Folha F = (U + (N − 1) × 15) / N; passo F − 15; a última termina em 798.
  const correr = (folhas: number): FrenteModulo => ({ ...frente('c', 'porta', 0, 0, 0, 0), folhas, correr: true });

  const pecasDeCorrer = (folhas: number): Peca[] => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, correr(folhas), 1, 1)).toBeNull();
    return compilarFrentes(cx, L, A, P, ESP);
  };

  it('N = 2: folha 405,5, passo 390,5, origens x 2 e 392,5; a última termina em 798', () => {
    const pecas = pecasDeCorrer(2);
    const [f1, f2] = [peca(pecas, 'cx_frente_c_1'), peca(pecas, 'cx_frente_c_2')];
    expect(valores(f1.tamanho, L, A)).toEqual([405.5, 716]);
    expect(valores(f2.tamanho, L, A)).toEqual([405.5, 716]);
    expect(valores(f1.origem, L, A)[0]).toBe(2);
    expect(valores(f2.origem, L, A)[0]).toBe(392.5);
    expect(valores(f2.origem, L, A)[0]! + valores(f2.tamanho, L, A)[0]!).toBe(798);
  });

  it('N = 3: folha 275,333, passo 260,333, origens 2, 262,333 e 522,667; a última termina em 798', () => {
    const pecas = pecasDeCorrer(3);
    const folhas = [1, 2, 3].map((k) => peca(pecas, `cx_frente_c_${k}`));
    expect(valores(folhas[0]!.tamanho, L, A)[0]).toBeCloseTo(275.333, 3);
    const xs = folhas.map((p) => valores(p.origem, L, A)[0]!);
    [2, 262.333, 522.667].forEach((esperado, k) => expect(xs[k]).toBeCloseTo(esperado, 3));
    expect(xs[2]! + valores(folhas[2]!.tamanho, L, A)[0]!).toBeCloseTo(798, 3);
  });

  it('regressão: para N de 2 a 4 nenhuma folha começa abaixo de x 0 nem passa de x 800', () => {
    for (const n of [2, 3, 4]) {
      const pecas = pecasDeCorrer(n);
      for (let k = 1; k <= n; k++) {
        const p = peca(pecas, `cx_frente_c_${k}`);
        const x = valores(p.origem, L, A)[0]!;
        const w = valores(p.tamanho, L, A)[0]!;
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(800 + 1e-6);
      }
      const ultima = peca(pecas, `cx_frente_c_${n}`);
      expect(valores(ultima.origem, L, A)[0]! + valores(ultima.tamanho, L, A)[0]!).toBeCloseTo(798, 3);
    }
  });

  it('com L 1200 (definirMedidaFinal): U = 1196, N = 2 → folha 605,5 e a última termina em 1198', () => {
    const f: Familia = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, correr(2), 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();
    const f1 = peca(f.pecas, 'cx_frente_c_1');
    const f2 = peca(f.pecas, 'cx_frente_c_2');
    expect(valores(f2.tamanho, 1200, A)[0]).toBe(605.5);
    expect(valores(f2.origem, 1200, A)[0]! + valores(f2.tamanho, 1200, A)[0]!).toBe(1198);
    expect(valores(f1.origem, 1200, A)[0]).toBe(2);
  });

  it('puxador = N e kit de correr = 1 para N = 3', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, correr(3), 1, 1)).toBeNull();
    const { ferragens } = compilarFrentesCompleto(cx, L, A, P, ESP);
    expect(ferragens.map((g) => [g.nome, valores([g.quantidade], L, A)[0]])).toEqual([
      ['Kit porta de correr', 1],
      ['Puxador', 3],
    ]);
  });
});
