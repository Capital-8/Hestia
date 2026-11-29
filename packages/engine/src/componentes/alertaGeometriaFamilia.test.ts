import {
  criarFamiliaCaixaria,
  definirTamponamentosCaixaria,
  definirTampoCaixaria,
  dividirVaoEmIguais,
  encontrarVao,
  esvaziarNicho,
  portasNoVao,
  type Familia,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { diagnosticoDeGeometria } from './alertaGeometria.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Falsos positivos do alerta nas famílias de caixaria feitas com os cliques da tela: um móvel bem montado não pode acusar
 * peça fora do móvel nem atravessamento. Medidas literais em mm.
 */

const diagnostico = (f: Familia) => {
  const r = resolverFamilia(f);
  return { erros: r.erros, ...diagnosticoDeGeometria(r.pecas, r.env) };
};

describe('alerta de geometria em móveis bem montados', () => {
  it('caixaria padrão 800 × 720 × 560 não alerta', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(diagnostico(f).problemas).toEqual([]);
  });

  it('estante com 5 prateleiras (6 partes) e divisória não alerta', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 2100, P: 350 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 6)).toBeNull();
    expect(diagnostico(f).problemas).toEqual([]);
  });

  it('2 portas num quadrante e tampo com laterais de acabamento não alertam', () => {
    const f = criarFamiliaCaixaria({ L: 1200, A: 850, P: 600 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const topo = f.caixaria!.raiz.filhos![1]!;
    expect(dividirVaoEmIguais(f, topo.id, 'x', 2)).toBeNull();
    const quadrante = encontrarVao(f.caixaria!.raiz, topo.id)!.vao.filhos![1]!;
    expect(portasNoVao(f, quadrante.id, 2)).toBeNull();
    expect(definirTampoCaixaria(f, { espessura: 20, avancoFrente: 20, avancoEsq: 0, avancoDir: 0, avancoFundo: 0 })).toBeNull();
    expect(definirTamponamentosCaixaria(f, { esquerda: true, direita: true })).toBeNull();
    const d = diagnostico(f);
    expect(d.erros).toEqual([]);
    expect(d.problemas).toEqual([]);
  });

  it('nicho (espaço esvaziado) não alerta', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const topo = f.caixaria!.raiz.filhos![1]!;
    expect(portasNoVao(f, topo.id, 2)).toBeNull();
    expect(esvaziarNicho(f, topo.id)).toBeNull();
    expect(diagnostico(f).problemas).toEqual([]);
  });
});
