import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVao, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import { compilarFrentes, compilarFrentesCompleto } from './caixariaFrentesCompilar.ts';
import { definirFolgaFrentes, definirFrente, type FrenteModulo } from './frentesModulo.ts';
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
const valores = (formulas: readonly string[], largura: number, altura: number, i = 1): number[] =>
  formulas.map((src) => {
    const r = tentar(src, { L: largura, A: altura, P, esp: ESP, i });
    if (!r.ok) throw new Error(r.erro.message);
    return Number(r.valor);
  });

const peca = (pecas: readonly Peca[], id: string): Peca => {
  const achada = pecas.find((p) => p.id === id);
  if (!achada) throw new Error(`peça ${id} não existe`);
  return achada;
};

describe('caixariaFrentesCompilar: compilarFrentes', () => {
  it('porta de área única: peça de frente + puxador com forma (E10); origem (2, -esp, 2), tamanho 796 × 716', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('p1', 'porta', 0, 0, 0, 0), 1, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas.map((p) => p.id)).toEqual(['cx_frente_p1', 'cx_pux_p1']);
    const porta = pecas[0]!;
    expect(porta.id).toBe('cx_frente_p1');
    expect(valores(porta.origem, L, A)).toEqual([2, -18, 2]);
    expect(valores(porta.tamanho, L, A)).toEqual([796, 716]);
    expect(porta.espessura).toBe('esp');
    expect(porta.papel).toBe('porta');
    expect(porta.material).toBe('mat_porta');
    expect(porta.grupo).toBe('a-p1');
    // Puxador barra 160 na vertical, borda livre à direita (abre pela esquerda): a 60 mm da borda, centrado na altura.
    const pux = pecas[1]!;
    expect(valores(pux.origem, L, A)).toEqual([733, -50, 280]);
    expect(valores(pux.tamanho, L, A)).toEqual([10, 160]);
    expect(pux.espessura).toBe('32');
    expect(pux.grupo).toBe('ferragens');
  });

  it('gavetas na mesma área (folga 2): 3 peças + 1 puxador repetido, largura 796 com x 2, altura 237,333 e z 2, 241,333, 480,667', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('g1', 'gavetas', 0, 0, 0, 0), 1, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas.map((p) => p.id)).toEqual(['cx_frente_g1_1', 'cx_frente_g1_2', 'cx_frente_g1_3', 'cx_pux_g1']);
    const frentes = pecas.slice(0, 3);
    for (const p of frentes) {
      expect(valores(p.tamanho, L, A)[0]).toBe(796);
      expect(valores(p.tamanho, L, A)[1]).toBeCloseTo(237.333, 3);
      expect(valores(p.origem, L, A)[0]).toBe(2);
      expect(valores(p.origem, L, A)[1]).toBe(-18);
    }
    const zs = frentes.map((p) => valores(p.origem, L, A)[2]!);
    [2, 241.333, 480.667].forEach((esperado, k) => expect(zs[k]).toBeCloseTo(esperado, 3));
    expect(frentes.every((p) => p.papel === 'frente_gaveta' && p.espessura === 'esp')).toBe(true);
    // Puxador de gaveta: horizontal centrado, repetido 3 (mesma fórmula de altura das frentes).
    const pux = pecas[3]!;
    expect(pux.repetir).toBe('3');
    expect(valores([pux.tamanho[0]!], L, A)[0]).toBe(160);
    expect(valores(pux.origem, L, A)[0]).toBe(320);
  });

  it('área da coluna direita com divisória no meio: faixa 391..409, largura 397, origem x 401', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    // Grade xs [0, 391, 409, 800]: células 0 (0..391), 1 (faixa da divisória, 391..409) e 2 (409..800).
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('d1', 'porta', 2, 2, 0, 0), 3, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas).toHaveLength(2);
    expect(valores(pecas[0]!.tamanho, L, A)[0]).toBe(397);
    expect(valores(pecas[0]!.origem, L, A)[0]).toBe(401);
  });

  it('a mesma área acompanha outra medida: com L 1200, a divisória vai a 591 e a coluna direita dá 597 e x 601', () => {
    // L 1200: interior 18..1182 (luz 1146), meio em 18 + 573 = 591; faces 591 e 609. Coluna direita: 609..1200.
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('d1', 'porta', 2, 2, 0, 0), 3, 1)).toBeNull();
    const pecas = compilarFrentes(cx, 1200, A, P, ESP);
    expect(pecas).toHaveLength(2);
    expect(valores(pecas[0]!.tamanho, 1200, A)[0]).toBe(597);
    expect(valores(pecas[0]!.origem, 1200, A)[0]).toBe(601);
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

  it('gavetas com A 900: altura 297,333 cada e z 2, 301,333, 600,667', () => {
    const f: Familia = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('g1', 'gavetas', 0, 0, 0, 0), 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    expect(definirMedidaFinal(f, 'A', 900)).toBeNull();
    const gavetas = ['cx_frente_g1_1', 'cx_frente_g1_2', 'cx_frente_g1_3'].map((id) => peca(f.pecas, id));
    for (const g of gavetas) {
      expect(valores(g.tamanho, L, 900)[0]).toBe(796);
      expect(valores(g.tamanho, L, 900)[1]).toBeCloseTo(297.333, 3);
    }
    const zs = gavetas.map((g) => valores(g.origem, L, 900)[2]!);
    [2, 301.333, 600.667].forEach((esperado, k) => expect(zs[k]).toBeCloseTo(esperado, 3));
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

describe('caixariaFrentesCompilar: folga configurável e largura mínima (F1)', () => {
  // Divisória no meio (faixa 391..409; colunas 0, 1 = faixa, 2). Borda na face da caixa recua a folga; borda na
  // divisória cobre metade da faixa (9 mm) e recua folga / 2 (1 mm com folga 2).
  const duasPortas = (): Familia => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('pe', 'porta', 0, 0, 0, 0), 3, 1)).toBeNull();
    expect(definirFrente(cx, frente('pd', 'porta', 2, 2, 0, 0), 3, 1)).toBeNull();
    return f;
  };

  it('duas portas com folga padrão 2: esquerda x 2 até 399 (397 mm); direita x 401 até 798 (397 mm)', () => {
    const f = duasPortas();
    const pecas = compilarFrentes(f.caixaria!, L, A, P, ESP);
    const pe = peca(pecas, 'cx_frente_pe');
    const pd = peca(pecas, 'cx_frente_pd');
    expect(valores(pe.origem, L, A)[0]).toBe(2);
    expect(valores(pe.tamanho, L, A)[0]).toBe(397);
    expect(valores(pd.origem, L, A)[0]).toBe(401);
    expect(valores(pd.tamanho, L, A)[0]).toBe(397);
    expect(valores(pd.origem, L, A)[0]! - (valores(pe.origem, L, A)[0]! + valores(pe.tamanho, L, A)[0]!)).toBe(2);
  });

  it('folga 4 no registro: borda 398 e início 402 (4 mm entre as portas); bordas da caixa também a 4 mm', () => {
    const f = duasPortas();
    const cx = f.caixaria!;
    expect(definirFolgaFrentes(cx, 4)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    const pe = peca(pecas, 'cx_frente_pe');
    const pd = peca(pecas, 'cx_frente_pd');
    expect(valores(pe.origem, L, A)[0]).toBe(4);
    expect(valores(pe.tamanho, L, A)[0]).toBe(394);
    expect(valores(pd.origem, L, A)[0]).toBe(402);
    expect(valores(pd.tamanho, L, A)[0]).toBe(394);
  });

  it("folga fora de 0 a 10 mm é recusada com 'folga inválida', sem mudar o registro", () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFolgaFrentes(cx, -1)).toBe('folga inválida');
    expect(definirFolgaFrentes(cx, 11)).toBe('folga inválida');
    expect(definirFolgaFrentes(cx, 0)).toBeNull();
    expect(definirFolgaFrentes(cx, 10)).toBeNull();
    expect(cx.frentes?.folga).toBe(10);
  });

  it("folga inválida no registro recusa a medida final com 'folga inválida' e não grava nada", () => {
    const f = duasPortas();
    f.caixaria!.frentes!.folga = -1;
    sincronizarCaixaria(f);
    const antes = structuredClone(f);
    expect(definirMedidaFinal(f, 'L', 1200)).toBe('folga inválida');
    expect(f).toEqual(antes);
  });

  it('largura mínima 150: divisória fixa com a face em 118 deixa a coluna esquerda com 124 mm; L 500 é recusado', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVao(f, 'raiz', 'x', 'fixo_inicio', 100)).toBeNull();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('pe', 'porta', 0, 0, 0, 0), 3, 1)).toBeNull();
    expect(definirFrente(cx, frente('pd', 'porta', 2, 2, 0, 0), 3, 1)).toBeNull();
    sincronizarCaixaria(f);
    const antes = structuredClone(f);
    // Esquerda: x 2 até 118 + 9 − 1 = 126 → 124 mm (abaixo de 150).
    expect(definirMedidaFinal(f, 'L', 500)).toBe('frente pe ficaria com 124 mm (mínimo 150 mm)');
    expect(f).toEqual(antes);
  });
});
