import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import { compilarFrentes } from './caixariaFrentesCompilar.ts';
import { definirFrente, type FrenteModulo } from './frentesModulo.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';

// Caixa padrão: L 800, A 720, P 560, espessura 18, sem rodapé e sem tampo (valores LITERAIS, calculados à mão).

const L = 800;
const A = 720;
const P = 560;
const ESP = 18;

const frente = (id: string, tipo: FrenteModulo['tipo'], c0: number, c1: number, r0: number, r1: number): FrenteModulo => ({
  id,
  area: { id: `a-${id}`, c0, c1, r0, r1 },
  tipo,
});

describe('caixariaFrentesCompilar: compilarFrentes', () => {
  it('porta de área única: 1 peça, origem (2, -18, 2), tamanho 796 × 716, espessura 18, papel porta', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('p1', 'porta', 0, 0, 0, 0), 1, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas).toHaveLength(1);
    const porta = pecas[0]!;
    expect(porta.id).toBe('cx_frente_p1');
    expect(porta.origem).toEqual(['2', '-18', '2']);
    expect(porta.tamanho).toEqual(['796', '716']);
    expect(porta.espessura).toBe('18');
    expect(porta.papel).toBe('porta');
    expect(porta.material).toBe('mat_porta');
    expect(porta.grupo).toBe('a-p1');
  });

  it('gavetas na mesma área: 3 peças, largura 794 com x 3, altura 236 e z 3, 242, 481', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, frente('g1', 'gavetas', 0, 0, 0, 0), 1, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas.map((p) => p.id)).toEqual(['cx_frente_g1_1', 'cx_frente_g1_2', 'cx_frente_g1_3']);
    expect(pecas.every((p) => p.tamanho[0] === '794' && p.tamanho[1] === '236')).toBe(true);
    expect(pecas.every((p) => p.origem[0] === '3' && p.origem[1] === '-18')).toBe(true);
    expect(pecas.map((p) => p.origem[2])).toEqual(['3', '242', '481']);
    expect(pecas.every((p) => p.papel === 'frente_gaveta' && p.espessura === '18')).toBe(true);
  });

  it('área da coluna direita com divisória no meio: faces 391 e 409, largura 387, origem x 411', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const cx = garantirCaixaria(f);
    // Grade xs [0, 391, 409, 800]: células 0 (0..391), 1 (faixa da divisória, 391..409) e 2 (409..800).
    expect(definirFrente(cx, frente('d1', 'porta', 2, 2, 0, 0), 3, 1)).toBeNull();
    const pecas = compilarFrentes(cx, L, A, P, ESP);
    expect(pecas).toHaveLength(1);
    expect(pecas[0]!.tamanho[0]).toBe('387');
    expect(pecas[0]!.origem[0]).toBe('411');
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

describe('caixariaFrentesCompilar: família sincronizada', () => {
  it('com porta de área única, sincronizarCaixaria põe cx_frente_p1 em f.pecas', () => {
    const f = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, frente('p1', 'porta', 0, 0, 0, 0), 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    const porta = f.pecas.find((p) => p.id === 'cx_frente_p1');
    expect(porta?.origem).toEqual(['2', '-18', '2']);
    expect(porta?.tamanho).toEqual(['796', '716']);
  });
});
