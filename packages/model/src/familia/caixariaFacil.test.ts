import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVao, dividirVaoEmIguais, encontrarVao } from './caixaria.ts';
import {
  ajustarPecaCaixaria,
  ajusteDaPeca,
  definirMedidaDaPeca,
  eixosAjustados,
  eixosFixados,
  fixarMedidaDaPeca,
  soltarAjusteDaPeca,
} from './caixariaAjustes.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { definirMedidaFinal } from './medidasFinais.ts';
import {
  definirEspacoDaDivisao,
  dividirVaoNaCota,
  espacosAntesDasDivisoes,
  faixaDaDivisao,
  limitarEspacoDaDivisao,
  moverDivisao,
} from './caixariaDivisaoMover.ts';
import { portasNoVao } from './caixariaPortasN.ts';
import { tentar } from './expressao.ts';
import { ativarFrentesPorArea } from './frentesModulo.ts';
import type { Familia, Peca } from './tipos.ts';
import { validarFamilia } from './validar.ts';

const ESP = 18;

/** Avalia a fórmula (mm) com as medidas do módulo. */
const av = (src: string, L: number, A: number, P: number): number => {
  const r = tentar(src, { L, A, P, esp: ESP });
  if (!r.ok) throw new Error(`${src}: ${r.erro.message}`);
  return Number(r.valor);
};

const peca = (f: Familia, id: string): Peca => {
  const p = f.pecas.find((x) => x.id === id);
  if (p === undefined) throw new Error(`peça ${id} não existe`);
  return p;
};

/** Caixa [x0, x1, z0, z1] (mm) de uma peça de eixo y (frente). */
const caixaFrente = (p: Peca, L: number, A: number, P: number): [number, number, number, number] => {
  const x0 = av(p.origem[0], L, A, P);
  const z0 = av(p.origem[2], L, A, P);
  return [x0, x0 + av(p.tamanho[0], L, A, P), z0, z0 + av(p.tamanho[1], L, A, P)];
};

describe('N portas neste vão', () => {
  it('3 portas ocupam só o quadrante superior direito (meia altura e meia largura)', () => {
    const f = criarFamiliaCaixaria({ L: 1000, A: 800, P: 500 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const topo = f.caixaria!.raiz.filhos![1]!;
    expect(dividirVaoEmIguais(f, topo.id, 'x', 2)).toBeNull();
    const quadrante = encontrarVao(f.caixaria!.raiz, topo.id)!.vao.filhos![1]!;
    expect(portasNoVao(f, quadrante.id, 3)).toBeNull();
    const portas = f.pecas.filter((p) => p.papel === 'porta');
    expect(portas).toHaveLength(3);
    const caixas = portas.map((p) => caixaFrente(p, 1000, 800, 500));
    // Metade direita (x ≥ ~500) e metade de cima (z ≥ ~400), sem sair do quadrante.
    for (const [x0, x1, z0, z1] of caixas) {
      expect(x0).toBeGreaterThan(480);
      expect(x1).toBeLessThanOrEqual(1000);
      expect(z0).toBeGreaterThan(380);
      expect(z1).toBeLessThanOrEqual(800);
    }
    // Larguras iguais e folgas iguais entre folhas.
    const larguras = caixas.map(([x0, x1]) => x1 - x0);
    expect(larguras[0]).toBeCloseTo(larguras[1]!, 2);
    expect(larguras[1]).toBeCloseTo(larguras[2]!, 2);
    expect(caixas[1]![0] - caixas[0]![1]).toBeCloseTo(2, 2);
    expect(caixas[2]![0] - caixas[1]![1]).toBeCloseTo(2, 2);
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    const fer = f.ferragens.filter((g) => g.nome === 'Puxador');
    expect(fer.map((g) => g.quantidade)).toContain('3');
  });

  it('2 portas num quadrante viram giro duplo; 1 vira porta simples; N de 4 a 12 geram N folhas', () => {
    const f = criarFamiliaCaixaria({ L: 1000, A: 800, P: 500 });
    dividirVaoEmIguais(f, 'raiz', 'z', 2);
    dividirVaoEmIguais(f, 'v2', 'x', 2);
    expect(portasNoVao(f, 'v4', 2)).toBeNull();
    expect(f.pecas.filter((p) => p.papel === 'porta')).toHaveLength(2);
    expect(portasNoVao(f, 'v4', 1)).toBeNull();
    expect(f.pecas.filter((p) => p.papel === 'porta')).toHaveLength(1);
    expect(portasNoVao(f, 'v4', 12)).toBeNull();
    expect(f.pecas.filter((p) => p.papel === 'porta')).toHaveLength(12);
  });

  it('recusa 0, 13 e fração; vão inexistente', () => {
    const f = criarFamiliaCaixaria();
    expect(portasNoVao(f, 'raiz', 0)).not.toBeNull();
    expect(portasNoVao(f, 'raiz', 13)).not.toBeNull();
    expect(portasNoVao(f, 'raiz', 2.5)).not.toBeNull();
    expect(portasNoVao(f, 'nao_existe', 3)).not.toBeNull();
  });

  it('com o sistema de frentes ligado, a frente da área ganha N folhas de giro', () => {
    const f = criarFamiliaCaixaria({ L: 1200, A: 800, P: 500 });
    dividirVaoEmIguais(f, 'raiz', 'z', 2);
    dividirVaoEmIguais(f, 'v2', 'x', 2);
    expect(ativarFrentesPorArea(f.caixaria!, { L: 1200, A: 800 })).toBeNull();
    expect(portasNoVao(f, 'v4', 3)).toBeNull();
    const portas = f.pecas.filter((p) => p.papel === 'porta');
    expect(portas).toHaveLength(3);
    for (const p of portas) {
      const [x0, , z0] = caixaFrente(p, 1200, 800, 500);
      expect(x0).toBeGreaterThan(590);
      expect(z0).toBeGreaterThan(390);
    }
  });
});

describe('N partes sem o teto de 4', () => {
  it('divide em 5, 12 e 32 partes iguais e recusa 1 e 33', () => {
    for (const n of [5, 12, 32]) {
      const f = criarFamiliaCaixaria({ L: 1800, A: 720, P: 560 });
      expect(dividirVaoEmIguais(f, 'raiz', 'x', n)).toBeNull();
      expect(f.caixaria!.raiz.divisao!.itens).toHaveLength(n - 1);
      expect(f.caixaria!.raiz.filhos).toHaveLength(n);
      expect(f.pecas.filter((p) => p.id.startsWith('cx_div_'))).toHaveLength(n - 1);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    }
    const g = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(g, 'raiz', 'x', 1)).not.toBeNull();
    expect(dividirVaoEmIguais(g, 'raiz', 'x', 33)).not.toBeNull();
  });
});

describe('mover divisória ou prateleira já criada', () => {
  const montar = (): Familia => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
    return f;
  };
  // A caixa interna tem 720 - 2*18 = 684 mm; com 1 chapa a luz útil é 666 mm.
  const SPAN = 684;

  it('espaços antes: proporcional, fixo no início e fixo no fim', () => {
    expect(espacosAntesDasDivisoes([{ id: 'a', modo: 'proporcional', valor: 0.5 }], SPAN, ESP)[0]).toBeCloseTo(333, 6);
    expect(espacosAntesDasDivisoes([{ id: 'a', modo: 'fixo_inicio', valor: 200 }], SPAN, ESP)[0]).toBe(200);
    expect(espacosAntesDasDivisoes([{ id: 'a', modo: 'fixo_fim', valor: 200 }], SPAN, ESP)[0]).toBe(SPAN - ESP - 200);
  });

  it('setas: +10 mm sobe a prateleira 10 mm; a cota editável grava o valor pedido', () => {
    const f = montar();
    const item = f.caixaria!.raiz.divisao!.itens[0]!;
    expect(moverDivisao(f, 'raiz', item.id, 10, SPAN, ESP)).toBeNull();
    const antes = espacosAntesDasDivisoes([{ ...item, valor: 0.5 }], SPAN, ESP)[0]!;
    expect(espacosAntesDasDivisoes(f.caixaria!.raiz.divisao!.itens, SPAN, ESP)[0]).toBeCloseTo(antes + 10, 6);
    expect(definirEspacoDaDivisao(f, 'raiz', item.id, 250, SPAN, ESP)).toBeNull();
    expect(espacosAntesDasDivisoes(f.caixaria!.raiz.divisao!.itens, SPAN, ESP)[0]).toBeCloseTo(250, 6);
    // A prateleira gerada acompanha: z = base (18) + 250 = 268.
    const prat = f.pecas.find((p) => p.papel === 'prateleira')!;
    expect(av(prat.origem[2], 800, 720, 560)).toBeCloseTo(268, 2);
  });

  it('o modo do item é mantido (fixo no início segue fixo)', () => {
    const f = criarFamiliaCaixaria();
    dividirVao(f, 'raiz', 'z', 'fixo_inicio', 300);
    const item = f.caixaria!.raiz.divisao!.itens[0]!;
    moverDivisao(f, 'raiz', item.id, 50, 684, ESP);
    const novo = f.caixaria!.raiz.divisao!.itens[0]!;
    expect(novo.modo).toBe('fixo_inicio');
    expect(novo.valor).toBe(350);
  });

  it('não passa dos vizinhos nem das bordas', () => {
    const f = criarFamiliaCaixaria();
    dividirVao(f, 'raiz', 'z', 'fixo_inicio', 200);
    dividirVao(f, 'raiz', 'z', 'fixo_inicio', 400);
    const itens = f.caixaria!.raiz.divisao!.itens;
    const [min, max] = faixaDaDivisao(itens, 0, SPAN, ESP);
    expect(min).toBe(20);
    expect(max).toBe(400 - ESP - 20);
    expect(limitarEspacoDaDivisao(itens, 0, 999, SPAN, ESP)).toBe(max);
    expect(limitarEspacoDaDivisao(itens, 1, 0, SPAN, ESP)).toBe(200 + ESP + 20);
    expect(moverDivisao(f, 'raiz', itens[0]!.id, 5000, SPAN, ESP)).toBeNull();
    expect(f.caixaria!.raiz.divisao!.itens[0]!.valor).toBe(max);
  });

  it('dividirVaoNaCota cria a prateleira com a cota exata (multiplo de 10) e mantém acompanhando o módulo', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(dividirVaoNaCota(f, 'raiz', 'z', 240, SPAN, ESP)).toBeNull();
    const itens = f.caixaria!.raiz.divisao!.itens;
    expect(itens).toHaveLength(1);
    expect(itens[0]!.modo).toBe('proporcional');
    expect(espacosAntesDasDivisoes(itens, SPAN, ESP)[0]).toBeCloseTo(240, 6);
    const prat = f.pecas.find((p) => p.papel === 'prateleira')!;
    expect(av(prat.origem[2], 800, 720, 560)).toBeCloseTo(18 + 240, 2);
    // Em módulo mais alto a prateleira sobe proporcionalmente (continua paramétrica).
    expect(av(prat.origem[2], 800, 1440, 560)).toBeGreaterThan(18 + 240);
  });

  it('dividirVaoNaCota numa segunda divisão do mesmo vão acerta o item novo', () => {
    const f = criarFamiliaCaixaria();
    dividirVaoNaCota(f, 'raiz', 'z', 200, SPAN, ESP);
    expect(dividirVaoNaCota(f, 'raiz', 'z', 450, SPAN, ESP)).toBeNull();
    const pos = espacosAntesDasDivisoes(f.caixaria!.raiz.divisao!.itens, SPAN, ESP);
    expect(pos[0]).toBeCloseTo(200, 6);
    expect(pos[1]).toBeCloseTo(450, 6);
  });

  it('item ou vão inexistente recusa sem alterar', () => {
    const f = montar();
    expect(moverDivisao(f, 'raiz', 'zz', 10, SPAN, ESP)).not.toBeNull();
    expect(definirEspacoDaDivisao(f, 'v1', 'zz', 10, SPAN, ESP)).not.toBeNull();
  });
});

describe('ajuste relativo de peça arrastada', () => {
  const montar = (): Familia => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    dividirVao(f, 'raiz', 'z', 'proporcional', 0.5);
    return f;
  };
  const prateleira = (f: Familia): Peca => f.pecas.find((p) => p.papel === 'prateleira')!;
  const largura = (f: Familia, L: number, A = 720, P = 560): number => av(prateleira(f).tamanho[0], L, A, P);

  it('esticar a face direita da prateleira em +50 mm soma 50 e acompanha L ao mudar o módulo', () => {
    const f = montar();
    expect(largura(f, 800)).toBe(764);
    // Eixo X, face max (direita), +50 mm.
    expect(ajustarPecaCaixaria(f, prateleira(f).id, 0, 'max', 50)).toBeNull();
    expect(largura(f, 800)).toBe(814);
    // Muda a largura do móvel: o ajuste relativo continua somando 50 sobre a nova largura paramétrica.
    expect(definirMedidaFinal(f, 'L', 1000)).toBeNull();
    expect(largura(f, 1000)).toBe(1000 - 2 * ESP + 50);
    expect(ajusteDaPeca(f, prateleira(f).id)).toEqual({ extensao: [50, 0, 0] });
  });

  it('puxar a face esquerda (min) para -30 mm move a origem e alarga, com a face direita fixa', () => {
    const f = montar();
    const id = prateleira(f).id;
    const origem0 = av(prateleira(f).origem[0], 800, 720, 560);
    expect(ajustarPecaCaixaria(f, id, 0, 'min', -30)).toBeNull();
    expect(av(prateleira(f).origem[0], 800, 720, 560)).toBe(origem0 - 30);
    expect(largura(f, 800)).toBe(764 + 30);
    expect(origem0 + 764).toBe(av(prateleira(f).origem[0], 800, 720, 560) + largura(f, 800));
  });

  it('empurrar a face min para dentro (+) encolhe', () => {
    const f = montar();
    const id = prateleira(f).id;
    ajustarPecaCaixaria(f, id, 0, 'min', 40);
    expect(largura(f, 800)).toBe(764 - 40);
  });

  it('arrastes sucessivos somam; voltar ao automático limpa', () => {
    const f = montar();
    const id = prateleira(f).id;
    ajustarPecaCaixaria(f, id, 0, 'max', 20);
    ajustarPecaCaixaria(f, id, 0, 'max', 30);
    expect(largura(f, 800)).toBe(814);
    ajustarPecaCaixaria(f, id, 0, 'max', -50);
    expect(f.caixaria!.ajustes).toBeUndefined();
    ajustarPecaCaixaria(f, id, 0, 'max', 10);
    expect(soltarAjusteDaPeca(f, id)).toBeNull();
    expect(f.caixaria!.ajustes).toBeUndefined();
    expect(largura(f, 800)).toBe(764);
  });

  it('medida total digitada: definirMedidaDaPeca leva a extensão ao valor pedido', () => {
    const f = montar();
    const id = prateleira(f).id;
    expect(definirMedidaDaPeca(f, id, 0, 'max', 700, 764)).toBeNull();
    expect(largura(f, 800)).toBe(700);
  });

  it('espessura (eixo da chapa) também ajusta', () => {
    const f = montar();
    const id = prateleira(f).id;
    ajustarPecaCaixaria(f, id, 2, 'max', 7);
    expect(av(prateleira(f).espessura, 800, 720, 560)).toBe(ESP + 7);
  });

  it('fixar medida grava o valor absoluto: a peça deixa de acompanhar o módulo', () => {
    const f = montar();
    const id = prateleira(f).id;
    ajustarPecaCaixaria(f, id, 0, 'max', 50);
    expect(eixosAjustados(ajusteDaPeca(f, id))).toEqual([0]);
    const origem = av(prateleira(f).origem[0], 800, 720, 560);
    expect(fixarMedidaDaPeca(f, id, [origem, 0, 0], [814, 0, 0])).toBeNull();
    expect(eixosFixados(ajusteDaPeca(f, id))).toEqual([0]);
    expect(definirMedidaFinal(f, 'L', 1000)).toBeNull();
    expect(largura(f, 1000)).toBe(814);
    // Arrastar de novo depois de fixar altera o valor absoluto.
    ajustarPecaCaixaria(f, id, 0, 'max', 6);
    expect(largura(f, 1000)).toBe(820);
  });

  it('recusa peça que não é da caixaria, desvinculada ou que ficaria com menos de 1 mm', () => {
    const f = montar();
    expect(ajustarPecaCaixaria(f, 'inexistente', 0, 'max', 5)).not.toBeNull();
    const id = prateleira(f).id;
    expect(ajustarPecaCaixaria(f, id, 0, 'max', -764, 764)).not.toBeNull();
    f.caixaria!.pecasDesvinculadas = [id];
    sincronizarCaixaria(f);
    expect(ajustarPecaCaixaria(f, id, 0, 'max', 5)).not.toBeNull();
  });

  it('a família continua válida e o ajuste não vira fórmula visível: o campo é só soma em mm', () => {
    const f = montar();
    ajustarPecaCaixaria(f, prateleira(f).id, 0, 'max', 50);
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(f.caixaria!.ajustes![prateleira(f).id]!.extensao).toEqual([50, 0, 0]);
  });
});
