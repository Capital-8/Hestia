import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import { compilarFrentes } from './caixariaFrentesCompilar.ts';
import { tentar } from './expressao.ts';
import {
  definirFrente,
  definirSobreposicaoFrentes,
  folgaDaFrente,
  sobreposicaoDaFrente,
  type FrenteModulo,
} from './frentesModulo.ts';
import type { Peca } from './tipos.ts';

// Caixa padrão: L 800, A 720, P 560, esp 18, sem rodapé. Valores LITERAIS, conferidos à mão.
const L = 800;
const A = 720;
const P = 560;
const ESP = 18;

const porta = (c0: number, c1: number, extra: Partial<FrenteModulo> = {}): FrenteModulo => ({
  id: `p${c0}${c1}`,
  area: { id: `a${c0}${c1}`, c0, c1, r0: 0, r1: 0 },
  tipo: 'porta',
  folhas: 1,
  ...extra,
});

const valores = (formulas: readonly string[]): number[] =>
  formulas.map((src) => {
    const r = tentar(src, { L, A, P, esp: ESP });
    if (!r.ok) throw new Error(r.erro.message);
    return Number(r.valor);
  });

const primeira = (pecas: readonly Peca[]): Peca => pecas[0]!;

describe('sobreposição e folga por frente', () => {
  it('sobreposta (padrão): x 2, y -18, 796 × 716', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, porta(0, 0), 1, 1)).toBeNull();
    const p = primeira(compilarFrentes(cx, L, A, P, ESP));
    expect(valores(p.origem)).toEqual([2, -18, 2]);
    expect(valores(p.tamanho)).toEqual([796, 716]);
  });

  it('meia sobreposição: cobre metade da lateral (x 9, z 9), 782 × 702', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, porta(0, 0, { sobreposicao: 'meia' }), 1, 1)).toBeNull();
    const p = primeira(compilarFrentes(cx, L, A, P, ESP));
    expect(valores(p.origem)).toEqual([9, -18, 9]);
    expect(valores(p.tamanho)).toEqual([782, 702]);
  });

  it('embutida: dentro do vão (x 20, z 20, y 0) com 2 mm de folga, 760 × 680', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, porta(0, 0, { sobreposicao: 'embutida' }), 1, 1)).toBeNull();
    const p = primeira(compilarFrentes(cx, L, A, P, ESP));
    expect(valores(p.origem)).toEqual([20, 0, 20]);
    expect(valores(p.tamanho)).toEqual([760, 680]);
  });

  it('folga própria da porta: 3 mm dá x 3 e largura 794; fora do intervalo é recusada', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirFrente(cx, porta(0, 0, { folga: 3 }), 1, 1)).toBeNull();
    const p = primeira(compilarFrentes(cx, L, A, P, ESP));
    expect(valores(p.origem)[0]).toBe(3);
    expect(valores(p.tamanho)[0]).toBe(794);
    expect(definirFrente(cx, porta(0, 0, { folga: 11 }), 1, 1)).toBe('folga inválida');
    expect(definirFrente(cx, porta(0, 0, { sobreposicao: 'x' as never }), 1, 1)).toBe('sobreposição inválida');
  });

  it('padrão do móvel (registro) vale para quem não escolhe; a escolha da porta vence', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    expect(definirSobreposicaoFrentes(cx, 'embutida')).toBeNull();
    expect(definirFrente(cx, porta(0, 0), 1, 1)).toBeNull();
    const f = cx.frentes!.frentes[0]!;
    expect(sobreposicaoDaFrente(f, cx.frentes)).toBe('embutida');
    expect(folgaDaFrente(f, cx.frentes)).toBe(2);
    expect(valores(primeira(compilarFrentes(cx, L, A, P, ESP)).origem)).toEqual([20, 0, 20]);
    expect(definirFrente(cx, porta(0, 0, { sobreposicao: 'sobreposta' }), 1, 1)).toBeNull();
    expect(valores(primeira(compilarFrentes(cx, L, A, P, ESP)).origem)).toEqual([2, -18, 2]);
  });

  it('com divisória: a porta embutida da direita para na face (x 411 a 780, 369 de largura); a sobreposta vai ao meio (x 401)', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, porta(2, 2, { sobreposicao: 'embutida' }), 3, 1)).toBeNull();
    const emb = primeira(compilarFrentes(cx, L, A, P, ESP));
    expect(valores(emb.origem)[0]).toBe(411);
    expect(valores(emb.tamanho)[0]).toBe(369);
    expect(definirFrente(cx, porta(2, 2), 3, 1)).toBeNull();
    const sob = primeira(compilarFrentes(cx, L, A, P, ESP));
    expect(valores(sob.origem)[0]).toBe(401);
    expect(valores(sob.tamanho)[0]).toBe(397);
  });

  it('porta de correr é sempre sobreposta, mesmo com o padrão embutido', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria());
    definirSobreposicaoFrentes(cx, 'embutida');
    expect(definirFrente(cx, porta(0, 0, { folhas: 2, correr: true }), 1, 1)).toBeNull();
    const p = primeira(compilarFrentes(cx, L, A, P, ESP));
    expect(valores(p.origem)).toEqual([2, -18, 2]);
  });
});
