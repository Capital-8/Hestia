import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import { compilarFrentesCompleto } from './caixariaFrentesCompilar.ts';
import { tentar } from './expressao.ts';
import {
  definirFrente,
  definirLinhaExtra,
  dobradicasPorFolha,
  tipoDeDobradica,
  tipoDeDobradicaDoRegistro,
  type FrenteModulo,
} from './frentesModulo.ts';
import type { Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

// Caixa padrão: L 800, A 720, P 560, espessura 18, sem rodapé e sem tampo (valores LITERAIS, calculados à mão).

const L = 800;
const A = 720;
const P = 560;
const ESP = 18;

const frente = (
  id: string,
  c0: number,
  c1: number,
  r0: number,
  r1: number,
  extra: Partial<FrenteModulo> = {},
): FrenteModulo => ({ id, area: { id: `a-${id}`, c0, c1, r0, r1 }, tipo: 'porta', ...extra });

/** Avalia uma lista de fórmulas com as medidas dadas (mm). */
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

describe('tipo de dobradiça e dobradiças por folha', () => {
  it('tipoDeDobradica: reta sem vizinha; curva com vizinha de um lado; supercurva com vizinhas dos dois', () => {
    expect(tipoDeDobradica(false, false)).toBe('reta');
    expect(tipoDeDobradica(true, false)).toBe('curva');
    expect(tipoDeDobradica(false, true)).toBe('curva');
    expect(tipoDeDobradica(true, true)).toBe('supercurva');
  });

  it('tipoDeDobradicaDoRegistro aceita outro mapa; chave ausente lança erro', () => {
    const tipo = tipoDeDobradicaDoRegistro({ 'nao-nao': 'reta', 'sim-nao': 'curva', 'nao-sim': 'curva', 'sim-sim': 'supercurva' });
    expect(tipo(true, true)).toBe('supercurva');
    expect(() => tipoDeDobradicaDoRegistro({ 'nao-nao': 'reta' })(true, false)).toThrow();
  });

  it('dobradicasPorFolha: 900 → 2; 901 → 3; 1600 → 3; 1601 → 4', () => {
    expect(dobradicasPorFolha(900)).toBe(2);
    expect(dobradicasPorFolha(901)).toBe(3);
    expect(dobradicasPorFolha(1600)).toBe(3);
    expect(dobradicasPorFolha(1601)).toBe(4);
  });
});

describe('compilarFrentesCompleto: portas', () => {
  it('giro duplo: 2 peças de 397,5 mm, x 2 e 400,5, altura 716', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('p2', 0, 0, 0, 0, { folhas: 2 }), 1, 1)).toBeNull();
    const { pecas } = compilarFrentesCompleto(cx, L, A, P, ESP);
    expect(pecas.map((p) => p.id)).toEqual(['cx_frente_p2_1', 'cx_pux_p2_1', 'cx_frente_p2_2', 'cx_pux_p2_2']);
    const primeira = peca(pecas, 'cx_frente_p2_1');
    const segunda = peca(pecas, 'cx_frente_p2_2');
    expect(valores(primeira.tamanho, L, A)).toEqual([397.5, 716]);
    expect(valores(segunda.tamanho, L, A)).toEqual([397.5, 716]);
    expect(valores(primeira.origem, L, A)[0]).toBe(2);
    expect(valores(segunda.origem, L, A)[0]).toBe(400.5);
    expect(valores(segunda.origem, L, A)[1]).toBe(-18);
  });

  it('gavetas com quantidade 5 em A 720 (folga 2): altura 141,6; z 2, 145,6, 289,2, 432,8, 576,4 (e 1 puxador repetido)', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('g5', 0, 0, 0, 0, { tipo: 'gavetas', quantidade: 5 }), 1, 1)).toBeNull();
    const { pecas } = compilarFrentesCompleto(cx, L, A, P, ESP);
    expect(pecas).toHaveLength(6);
    const frentes = pecas.filter((p) => p.id.startsWith('cx_frente_'));
    expect(frentes).toHaveLength(5);
    for (const p of frentes) expect(valores(p.tamanho, L, A)[1]).toBeCloseTo(141.6, 6);
    const zs = frentes.map((p) => valores(p.origem, L, A)[2]!);
    [2, 145.6, 289.2, 432.8, 576.4].forEach((esperado, k) => expect(zs[k]).toBeCloseTo(esperado, 6));
  });

  it('correr com 2 folhas: largura 405,5, passo 390,5, y -18 e -36, x 2 e 392,5 (a última termina em 798)', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('c2', 0, 0, 0, 0, { folhas: 2, correr: true }), 1, 1)).toBeNull();
    const { pecas, ferragens } = compilarFrentesCompleto(cx, L, A, P, ESP);
    const f1 = peca(pecas, 'cx_frente_c2_1');
    const f2 = peca(pecas, 'cx_frente_c2_2');
    expect(valores(f1.tamanho, L, A)).toEqual([405.5, 716]);
    expect(valores(f2.tamanho, L, A)).toEqual([405.5, 716]);
    expect(valores(f1.origem, L, A)).toEqual([2, -18, 2]);
    expect(valores(f2.origem, L, A)).toEqual([392.5, -36, 2]);
    expect(ferragens.map((g) => g.nome)).toEqual(['Kit porta de correr', 'Puxador']);
    expect(valores([ferragens[0]!.quantidade], L, A)).toEqual([1]);
    expect(valores([ferragens[1]!.quantidade], L, A)).toEqual([2]);
  });

  it('porta de folha única de altura 716: 2 dobradiças, ferragem "Dobradiça reta" com quantidade 2', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('p1', 0, 0, 0, 0), 1, 1)).toBeNull();
    const { ferragens } = compilarFrentesCompleto(cx, L, A, P, ESP);
    expect(ferragens.map((g) => g.nome)).toEqual(['Dobradiça reta', 'Puxador']);
    expect(valores([ferragens[0]!.quantidade], L, A)).toEqual([2]);
    expect(valores([ferragens[1]!.quantidade], L, A)).toEqual([1]);
  });

  it('vizinhança real: duas portas na mesma divisória dão dobradiça curva nas duas', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'x400', eixo: 'x', modo: 'fixo_inicio', valor: 400 }, { L, A, esp: ESP })).toBeNull();
    expect(definirFrente(cx, frente('e', 0, 0, 0, 0, { abre: 'direita' }), 2, 1)).toBeNull();
    expect(definirFrente(cx, frente('d', 1, 1, 0, 0, { abre: 'esquerda' }), 2, 1)).toBeNull();
    const nomes = compilarFrentesCompleto(cx, L, A, P, ESP).ferragens.map((g) => g.nome);
    expect(nomes).toEqual(['Dobradiça curva', 'Puxador', 'Dobradiça curva', 'Puxador']);
  });

  it('vizinhança real: porta com vizinha empilhada e vizinha do outro lado dá supercurva', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirLinhaExtra(cx, { id: 'x400', eixo: 'x', modo: 'fixo_inicio', valor: 400 }, { L, A, esp: ESP })).toBeNull();
    expect(definirLinhaExtra(cx, { id: 'z360', eixo: 'z', modo: 'fixo_inicio', valor: 360 }, { L, A, esp: ESP })).toBeNull();
    expect(definirFrente(cx, frente('esq', 0, 0, 0, 1), 2, 2)).toBeNull();
    expect(definirFrente(cx, frente('meio_a', 1, 1, 0, 0, { abre: 'esquerda' }), 2, 2)).toBeNull();
    expect(definirFrente(cx, frente('meio_b', 1, 1, 1, 1, { abre: 'esquerda' }), 2, 2)).toBeNull();
    const nomes = compilarFrentesCompleto(cx, L, A, P, ESP).ferragens.map((g) => g.nome);
    expect(nomes).toContain('Dobradiça supercurva');
    expect(nomes.filter((n) => n === 'Dobradiça supercurva')).toHaveLength(2);
  });

  it('validação: giro com 13 folhas, correr com 1 folha, gavetas com 13 e folha única que abre dos dois lados são recusados', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('a', 0, 0, 0, 0, { folhas: 13 }), 1, 1)).toBe('porta de giro tem de 1 a 12 folhas');
    expect(definirFrente(cx, frente('b', 0, 0, 0, 0, { folhas: 1, correr: true }), 1, 1)).toBe('porta de correr tem de 2 a 4 folhas');
    expect(definirFrente(cx, frente('c', 0, 0, 0, 0, { tipo: 'gavetas', quantidade: 13 }), 1, 1)).toBe('quantidade de gavetas de 1 a 12');
    expect(definirFrente(cx, frente('d', 0, 0, 0, 0, { abre: 'ambos' }), 1, 1)).toBe('folha única não abre dos dois lados');
    expect(cx.frentes?.frentes ?? []).toEqual([]);
  });

  it('família sem frentes continua sem peça nem ferragem', () => {
    const cx: Caixaria = garantirCaixaria(criarFamiliaCaixaria());
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    expect(compilarFrentesCompleto(garantirCaixaria(f), L, A, P, ESP)).toEqual({ pecas: [], ferragens: [] });
    expect(compilarFrentesCompleto(cx, L, A, P, ESP)).toEqual({ pecas: [], ferragens: [] });
  });
});
