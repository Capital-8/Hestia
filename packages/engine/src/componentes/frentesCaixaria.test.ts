import { criarFamiliaCaixaria, definirFrente, definirMedidaFinal, garantirCaixaria, sincronizarCaixaria } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverFamilia } from './resolver.ts';

/*
 * Frente de porta na resolução (ficha B2). Valores LITERAIS, calculados à mão: caixa L 800, A 720, P 560, MDF 18 (esp 0,018 m),
 * área única cobrindo a grade inteira, folga 2 mm. Posições e tamanhos em metros.
 */

describe('frente de porta na resolução', () => {
  it('porta de área única: 1 sólido em y -0,018, largura 0,796 m', () => {
    const f = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, { id: 'p1', area: { id: 'a-p1', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'porta' }, 1, 1)).toBeNull();
    sincronizarCaixaria(f);

    const resolvida = resolverFamilia(f);
    expect(resolvida.erros).toEqual([]);
    const porta = resolvida.pecas.filter((p) => p.id === 'cx_frente_p1');
    expect(porta).toHaveLength(1);
    expect(porta[0]!.origem[1]).toBeCloseTo(-0.018, 6);
    expect(porta[0]!.tamanho[0]).toBeCloseTo(0.796, 6);
  });

  it('medida final L 1200 (padrão): a porta acompanha e fica com largura 1,196 m', () => {
    const f = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, { id: 'p1', area: { id: 'a-p1', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'porta' }, 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();

    const resolvida = resolverFamilia(f);
    expect(resolvida.erros).toEqual([]);
    const porta = resolvida.pecas.filter((p) => p.id === 'cx_frente_p1');
    expect(porta).toHaveLength(1);
    expect(porta[0]!.tamanho[0]).toBeCloseTo(1.196, 6);
    expect(porta[0]!.origem[0]).toBeCloseTo(0.002, 6);
  });
});
