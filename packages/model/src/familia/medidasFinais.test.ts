import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria } from './caixaria.ts';
import { tentar } from './expressao.ts';
import { avisoFaixaMedida, definirMedidaFinal, faixaDaMedida, usarPreviaComoPadrao } from './medidasFinais.ts';

const ERRO = 'a medida precisa estar entre 50 e 10000 mm';

describe('medidas finais', () => {
  it('L=1200: grava o padrão e mantém a faixa 200..3000', () => {
    const f = criarFamiliaCaixaria();
    expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();
    expect(faixaDaMedida(f, 'L')).toEqual({ min: 200, max: 3000, padrao: 1200 });
  });
  it('acima da faixa alarga o máximo', () => {
    const f = criarFamiliaCaixaria();
    expect(definirMedidaFinal(f, 'L', 3400)).toBeNull();
    expect(faixaDaMedida(f, 'L')).toEqual({ min: 200, max: 3400, padrao: 3400 });
  });
  it('abaixo da faixa alarga o mínimo e nunca estreita o máximo', () => {
    const f = criarFamiliaCaixaria();
    expect(definirMedidaFinal(f, 'P', 100)).toBeNull();
    expect(faixaDaMedida(f, 'P')).toEqual({ min: 100, max: 1200, padrao: 100 });
  });
  it('recusa fora de 50..10000, NaN e id inexistente, sem mudar nada', () => {
    const f = criarFamiliaCaixaria();
    const antes = structuredClone(f);
    expect(definirMedidaFinal(f, 'L', 40)).toBe(ERRO);
    expect(definirMedidaFinal(f, 'L', 10001)).toBe(ERRO);
    expect(definirMedidaFinal(f, 'L', Number.NaN)).toBe(ERRO);
    expect(definirMedidaFinal(f, 'X' as 'L', 500)).not.toBeNull();
    expect(f).toEqual(antes);
  });
  it('aviso de faixa usa os números reais', () => {
    const f = criarFamiliaCaixaria();
    const aviso = avisoFaixaMedida(f, 'L', 3500)!;
    expect(aviso).toContain('200');
    expect(aviso).toContain('3000');
    expect(aviso).toBe('fora da faixa (200–3000 mm): o valor será limitado');
    expect(avisoFaixaMedida(f, 'L', 1000)).toBeNull();
  });
  it('usarPreviaComoPadrao aplica L/A/P e ignora o resto', () => {
    const f = criarFamiliaCaixaria();
    expect(usarPreviaComoPadrao(f, { L: 1000, A: 900, outro: 5 })).toBeNull();
    expect([faixaDaMedida(f, 'L')!.padrao, faixaDaMedida(f, 'A')!.padrao, faixaDaMedida(f, 'P')!.padrao]).toEqual([1000, 900, 560]);
    expect(usarPreviaComoPadrao(f, { L: 20 })).toBe(ERRO);
  });
  it('o tipo padrão acompanha a medida (ele vence o padrão na resolução)', () => {
    const f = criarFamiliaCaixaria();
    definirMedidaFinal(f, 'L', 1200);
    expect(f.tipos.find((t) => t.id === f.tipoPadrao)!.valores.L).toBe(1200);
    expect(f.tipos.find((t) => t.id === 'P600')!.valores.L).toBe(600);
  });
  it('as peças refletem L: base e topo (estrutura base_topo, passantes) têm 1200 mm com L=1200', () => {
    const f = criarFamiliaCaixaria();
    definirMedidaFinal(f, 'L', 1200);
    // Passantes: tamanho = L, sem descontar as laterais (1200, não 1200 - 2 x 18 = 1164).
    for (const id of ['cx_base', 'cx_topo']) {
      const r = tentar(f.pecas.find((p) => p.id === id)!.tamanho[0]!, { L: 1200 });
      expect(r.ok && Number(r.valor), id).toBe(1200);
    }
    expect(f.parametros.find((p) => p.id === 'L')!.padrao).toBe(1200);
  });
});
