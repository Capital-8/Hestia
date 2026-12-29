import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVao, garantirCaixaria } from './caixaria.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { tentar } from './expressao.ts';
import { desenharPortaNaFachada, moverCorteFachada } from './fachada.ts';
import {
  ajustarGavetaDaFachada,
  completarGavetasDaFachada,
  conferirGavetasDaFachada,
  desenharGavetasNaFachada,
  gavetasDaFachadaSemCaixa,
  limitarAlturaDaCaixa,
  removerPrateleiraQueColide,
} from './fachadaGaveta.ts';
import { definirFrente } from './frentesModulo.ts';
import { gavetasSemCaixaEmFrentes } from './frentesAviso.ts';
import type { Familia, Peca } from './tipos.ts';

/*
 * Gaveta completa na fachada (E4). Valores LITERAIS, calculados à mão: L 800, A 720, P 560, esp 18, folga das frentes 2 mm,
 * sobreposta. Vão da raiz: x de 18 a 782, z de 18 a 702, y de 0 a 539. Frentes sobrepostas: x de 2 a 798.
 * 3 gavetas sobre a frente inteira (0..720): cortes em z = 240 e 480; frentes (efetivas) 2..239 (237 mm), 241..479 (238) e
 * 481..718 (237). Caixa: base 20 mm acima da base da frente, 40 mm mais baixa que a frente, fundo 28 mm acima.
 */

const ENV = { L: 800, A: 720, P: 560, esp: 18 };
const M = { L: 800, A: 720, esp: 18 };
const MC = { ...M, P: 560 };
const FRENTE_INTEIRA = { x0: 0, x1: 800, z0: 0, z1: 720 };

function val(expr: string): number {
  const r = tentar(expr, ENV);
  if (!r.ok) throw new Error(`fórmula inválida: ${expr} (${r.erro.message})`);
  return Number(r.valor);
}

const peca = (f: Familia, id: string): Peca => {
  const p = f.pecas.find((x) => x.id === id);
  if (p === undefined) throw new Error(`peça ${id} não existe`);
  return p;
};
const origem = (p: Peca): number[] => p.origem.map(val);
const tamanho = (p: Peca): number[] => p.tamanho.map(val);
const caixas = (f: Familia): string[] => f.pecas.filter((p) => p.id.startsWith('cx_gav_')).map((p) => p.id);

function tresGavetas(): Familia {
  const f = criarFamiliaCaixaria();
  const r = desenharGavetasNaFachada(garantirCaixaria(f), FRENTE_INTEIRA, { quantidade: 3 }, M);
  expect(r.erro).toBeNull();
  sincronizarCaixaria(f);
  return f;
}

describe('desenhar 3 gavetas na frente', () => {
  it('cria 3 partes de gavetas, de baixo para cima, separadas por cortes em z = 240 e 480', () => {
    const f = criarFamiliaCaixaria();
    const r = desenharGavetasNaFachada(garantirCaixaria(f), FRENTE_INTEIRA, { quantidade: 3 }, M);
    expect(r).toEqual({ erro: null, id: 'gaveta-1', ids: ['gaveta-1', 'gaveta-2', 'gaveta-3'] });
    const reg = f.caixaria!.frentes!;
    expect(reg.origem).toBe('fachada');
    expect(reg.linhasExtras.map((l) => [l.eixo, l.modo, l.valor])).toEqual([['z', 'fixo_inicio', 240], ['z', 'fixo_inicio', 480]]);
    expect(reg.frentes.map((x) => [x.id, x.tipo, x.quantidade, x.area.r0, x.area.r1])).toEqual([
      ['gaveta-1', 'gavetas', 1, 0, 0],
      ['gaveta-2', 'gavetas', 1, 1, 1],
      ['gaveta-3', 'gavetas', 1, 2, 2],
    ]);
    expect(reg.frentes.every((x) => x.caixaGaveta !== undefined)).toBe(true);
  });

  it('as frentes ficam com 237, 238 e 237 mm', () => {
    const f = tresGavetas();
    const frente = (k: number): Peca => peca(f, `cx_frente_gaveta_${k}_1`);
    expect([origem(frente(1))[2], tamanho(frente(1))[1]]).toEqual([2, 237]);
    expect([origem(frente(2))[2], tamanho(frente(2))[1]]).toEqual([241, 238]);
    expect([origem(frente(3))[2], tamanho(frente(3))[1]]).toEqual([481, 237]);
  });

  it('cada gaveta ganha caixa de 5 peças atrás da frente: largura interna 764, caixa de 702, profundidade 450', () => {
    const f = tresGavetas();
    expect(caixas(f)).toHaveLength(15);
    const b = 'cx_gav_gaveta_1_1';
    expect(origem(peca(f, `${b}_latE`))).toEqual([31, 0, 22]);
    expect(tamanho(peca(f, `${b}_latE`))).toEqual([450, 197]);
    expect(origem(peca(f, `${b}_latD`))).toEqual([751, 0, 22]);
    expect(origem(peca(f, `${b}_fint`))).toEqual([49, 0, 22]);
    expect(tamanho(peca(f, `${b}_fint`))).toEqual([702, 197]);
    expect(origem(peca(f, `${b}_tras`))).toEqual([49, 432, 22]);
    expect(tamanho(peca(f, `${b}_tras`))).toEqual([702, 197]);
    expect(origem(peca(f, `${b}_fundo`))).toEqual([49, 18, 30]);
    expect(tamanho(peca(f, `${b}_fundo`))).toEqual([702, 414]);
    // Segunda (238 mm de frente): base 241 + 20, caixa de 198; terceira: base 481 + 20.
    expect(origem(peca(f, 'cx_gav_gaveta_2_1_latE'))[2]).toBe(261);
    expect(tamanho(peca(f, 'cx_gav_gaveta_2_1_latE'))[1]).toBe(198);
    expect(origem(peca(f, 'cx_gav_gaveta_2_1_fundo'))[2]).toBe(269);
    expect(origem(peca(f, 'cx_gav_gaveta_3_1_latE'))[2]).toBe(501);
    expect(tamanho(peca(f, 'cx_gav_gaveta_3_1_latE'))[1]).toBe(197);
  });

  it('corrediça e puxador por gaveta na lista de ferragens, com a corrediça de 450', () => {
    const f = tresGavetas();
    for (const k of [1, 2, 3]) {
      expect(f.ferragens.find((g) => g.id === `cx_fer_corredica_frente_gaveta_${k}`)).toMatchObject({
        nome: 'Corrediça telescópica 450',
        codigo: 'cor_telescopica_450',
        quantidade: '1',
      });
      expect(f.ferragens.find((g) => g.id === `cx_fer_puxador_frente_gaveta_${k}`)).toMatchObject({ nome: 'Puxador', quantidade: '1' });
    }
  });

  it('o arraste de um corte muda a altura das duas frentes e das caixas', () => {
    const f = tresGavetas();
    expect(moverCorteFachada(f.caixaria!, 'corte-z-1', 300, M)).toBeNull();
    sincronizarCaixaria(f);
    // Frente 1: 2..299 (297 mm), caixa de 257; frente 2: 301..479 (178 mm), caixa de 138, base em 321.
    expect(tamanho(peca(f, 'cx_frente_gaveta_1_1'))[1]).toBe(297);
    expect(tamanho(peca(f, 'cx_gav_gaveta_1_1_latE'))[1]).toBe(257);
    expect(tamanho(peca(f, 'cx_gav_gaveta_2_1_latE'))[1]).toBe(138);
    expect(origem(peca(f, 'cx_gav_gaveta_2_1_latE'))[2]).toBe(321);
  });

  it('com a caixa pedida a frente continua igual: só se somam as peças de caixa', () => {
    const f = criarFamiliaCaixaria();
    expect(desenharGavetasNaFachada(garantirCaixaria(f), FRENTE_INTEIRA, { quantidade: 3, semCaixa: true }, M).erro).toBeNull();
    sincronizarCaixaria(f);
    expect(caixas(f)).toEqual([]);
    expect(f.ferragens.filter((g) => g.id.startsWith('cx_fer_corredica'))).toEqual([]);
    expect(f.pecas.filter((p) => p.id.startsWith('cx_frente_'))).toHaveLength(3);
  });

  it('recusa quantidade fora de 1 a 12, retângulo pequeno e gaveta baixa demais', () => {
    const f = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(desenharGavetasNaFachada(cx, FRENTE_INTEIRA, { quantidade: 0 }, M).erro).toBe('quantidade de gavetas de 1 a 12');
    expect(desenharGavetasNaFachada(cx, FRENTE_INTEIRA, { quantidade: 13 }, M).erro).toBe('quantidade de gavetas de 1 a 12');
    expect(desenharGavetasNaFachada(cx, { x0: 0, x1: 20, z0: 0, z1: 300 }, {}, M).erro).toBe('o retângulo é pequeno demais: mínimo de 40 × 40 mm');
    expect(desenharGavetasNaFachada(cx, FRENTE_INTEIRA, { quantidade: 12 }, M).erro).toBe('cada gaveta precisa de pelo menos 80 mm de altura (esta ficaria com 60 mm)');
    expect(cx.frentes).toBeUndefined();
  });

  it('retângulo que cruza uma porta recusa e não muda nada', () => {
    const f = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(desenharPortaNaFachada(cx, { x0: 0, x1: 800, z0: 0, z1: 400 }, {}, M).erro).toBeNull();
    const antes = structuredClone(cx.frentes);
    const r = desenharGavetasNaFachada(cx, { x0: 0, x1: 800, z0: 300, z1: 720 }, { quantidade: 2 }, M);
    expect(r.erro).toBe('o retângulo cruza outra porta: apague-a ou desenhe de outro jeito');
    expect(cx.frentes).toEqual(antes);
  });
});

describe('prateleira que atravessa a caixa', () => {
  // Prateleira com a face de baixo em 418 (fixo_inicio 400 a partir de z = 18), chapa de 418 a 436.
  function comPrateleira(): { f: Familia; itemId: string } {
    const f = criarFamiliaCaixaria();
    expect(dividirVao(f, 'raiz', 'z', 'fixo_inicio', 400)).toBeNull();
    const itemId = f.caixaria!.raiz.divisao!.itens[0]!.id;
    expect(desenharGavetasNaFachada(f.caixaria!, FRENTE_INTEIRA, { quantidade: 3 }, M).erro).toBeNull();
    sincronizarCaixaria(f);
    return { f, itemId };
  }

  it('a conferência acusa a gaveta do meio e sugere reduzir a caixa a 155 mm', () => {
    const { f, itemId } = comPrateleira();
    // Frente do meio: 241..479. Caixa: 261..459, e a chapa 418..436 entra 18 mm. Até a prateleira: 418 - 2 - 261 = 155.
    expect(conferirGavetasDaFachada(f.caixaria!, MC)).toEqual([
      { tipo: 'prateleira', vaoId: 'raiz', itemId, mm: 18, frenteId: 'gaveta-2', gaveta: 1, alturaSugeridaMm: 155 },
    ]);
  });

  it('reduzir a altura da caixa resolve: caixa de 155 mm e nenhum aviso', () => {
    const { f } = comPrateleira();
    expect(limitarAlturaDaCaixa(f.caixaria!, 'gaveta-2', 155)).toBeNull();
    sincronizarCaixaria(f);
    expect(conferirGavetasDaFachada(f.caixaria!, MC)).toEqual([]);
    expect(tamanho(peca(f, 'cx_gav_gaveta_2_1_latE'))[1]).toBe(155);
    expect(tamanho(peca(f, 'cx_gav_gaveta_2_1_fint'))[1]).toBe(155);
    // As outras gavetas não mudam.
    expect(tamanho(peca(f, 'cx_gav_gaveta_1_1_latE'))[1]).toBe(197);
  });

  it('remover a prateleira resolve e a fachada continua nos mesmos retângulos', () => {
    const { f, itemId } = comPrateleira();
    expect(removerPrateleiraQueColide(f, 'raiz', itemId, MC)).toBeNull();
    expect(f.caixaria!.raiz.divisao).toBeUndefined();
    expect(conferirGavetasDaFachada(f.caixaria!, MC)).toEqual([]);
    expect(f.pecas.some((p) => p.id.startsWith('cx_prat_'))).toBe(false);
    expect([origem(peca(f, 'cx_frente_gaveta_1_1'))[2], tamanho(peca(f, 'cx_frente_gaveta_1_1'))[1]]).toEqual([2, 237]);
    expect([origem(peca(f, 'cx_frente_gaveta_2_1'))[2], tamanho(peca(f, 'cx_frente_gaveta_2_1'))[1]]).toEqual([241, 238]);
    expect([origem(peca(f, 'cx_frente_gaveta_3_1'))[2], tamanho(peca(f, 'cx_frente_gaveta_3_1'))[1]]).toEqual([481, 237]);
  });

  it('prateleira que não atravessa nenhuma caixa não gera aviso', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVao(f, 'raiz', 'z', 'fixo_inicio', 460)).toBeNull();
    // Chapa em 478..496. As frentes do meio e de cima se apoiam nas faces da chapa: 241..486 e 488..718. As caixas ficam em
    // 22..219, 261..466 (abaixo da chapa) e 508..698 (acima dela).
    expect(desenharGavetasNaFachada(f.caixaria!, FRENTE_INTEIRA, { quantidade: 3 }, M).erro).toBeNull();
    sincronizarCaixaria(f);
    expect(conferirGavetasDaFachada(f.caixaria!, MC)).toEqual([]);
  });

  it('prateleira que sobe pela caixa da gaveta de baixo não tem como reduzir', () => {
    const f = criarFamiliaCaixaria();
    // Chapa de 38 a 56: dentro da caixa da gaveta de baixo (base em 22) desde a base: reduzir não adianta.
    expect(dividirVao(f, 'raiz', 'z', 'fixo_inicio', 20)).toBeNull();
    expect(desenharGavetasNaFachada(f.caixaria!, FRENTE_INTEIRA, { quantidade: 3 }, M).erro).toBeNull();
    sincronizarCaixaria(f);
    const p = conferirGavetasDaFachada(f.caixaria!, MC).find((x) => x.tipo === 'prateleira' && x.frenteId === 'gaveta-1');
    expect(p).toMatchObject({ gaveta: 1, alturaSugeridaMm: null });
  });
});

describe('divisória atrás da frente', () => {
  it('uma gaveta larga sobre duas divisões avisa que a caixa fica só num espaço', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVao(f, 'raiz', 'x', 'proporcional', 0.5)).toBeNull();
    const itemId = f.caixaria!.raiz.divisao!.itens[0]!.id;
    expect(desenharGavetasNaFachada(f.caixaria!, FRENTE_INTEIRA, { quantidade: 1 }, M).erro).toBeNull();
    sincronizarCaixaria(f);
    const problemas = conferirGavetasDaFachada(f.caixaria!, MC);
    expect(problemas).toHaveLength(1);
    expect(problemas[0]).toMatchObject({ tipo: 'divisoria', vaoId: 'raiz', itemId, frenteId: 'gaveta-1' });
  });

  it('uma gaveta em cada espaço (arrastadas separadas) não avisa e cada caixa tem a largura do seu espaço', () => {
    const f = criarFamiliaCaixaria();
    // Divisória central: espaços de 18..391 e 409..782 (373 mm cada). Frentes: 0..391 e 409..800.
    expect(dividirVao(f, 'raiz', 'x', 'proporcional', 0.5)).toBeNull();
    expect(desenharGavetasNaFachada(f.caixaria!, { x0: 0, x1: 391, z0: 0, z1: 720 }, { quantidade: 1 }, M).erro).toBeNull();
    expect(desenharGavetasNaFachada(f.caixaria!, { x0: 409, x1: 800, z0: 0, z1: 720 }, { quantidade: 1 }, M).erro).toBeNull();
    sincronizarCaixaria(f);
    expect(conferirGavetasDaFachada(f.caixaria!, MC)).toEqual([]);
    // Caixa = 373 - 26 - 36 = 311 mm de traseira, nas duas.
    expect(tamanho(peca(f, 'cx_gav_gaveta_1_1_tras'))[0]).toBe(311);
    expect(tamanho(peca(f, 'cx_gav_gaveta_2_1_tras'))[0]).toBe(311);
    // A da direita começa depois da divisória: lateral em 409 + 13 = 422.
    expect(origem(peca(f, 'cx_gav_gaveta_2_1_latE'))[0]).toBe(422);
  });
});

describe('projetos antigos e migração sob pedido', () => {
  function antiga(): Familia {
    const f = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, { id: 'g1', area: { id: 'a-g1', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'gavetas', quantidade: 3 }, 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    return f;
  }

  it('frente de gaveta antiga abre igual: só as 3 frentes, sem caixa nem corrediça', () => {
    const f = antiga();
    expect(f.pecas.filter((p) => p.id.startsWith('cx_frente_')).map((p) => p.id)).toEqual(['cx_frente_g1_1', 'cx_frente_g1_2', 'cx_frente_g1_3']);
    expect(caixas(f)).toEqual([]);
    expect(f.ferragens.filter((g) => g.id.startsWith('cx_fer_corredica'))).toEqual([]);
    expect(gavetasSemCaixaEmFrentes(f.caixaria)).toBe(3);
    expect(gavetasDaFachadaSemCaixa(f.caixaria!).map((x) => x.id)).toEqual(['g1']);
  });

  it('o botão "Gerar caixa e corrediça" dá caixa às 3 gavetas, uma vez e só se pedido', () => {
    const f = antiga();
    expect(completarGavetasDaFachada(f.caixaria!)).toBe(1);
    expect(completarGavetasDaFachada(f.caixaria!)).toBe(0);
    sincronizarCaixaria(f);
    expect(caixas(f)).toHaveLength(15);
    expect(gavetasSemCaixaEmFrentes(f.caixaria)).toBe(0);
    expect(f.ferragens.find((g) => g.id === 'cx_fer_corredica_frente_g1')).toMatchObject({ nome: 'Corrediça telescópica 450', quantidade: '3' });
    expect(f.ferragens.find((g) => g.id === 'cx_fer_puxador_frente_g1')).toMatchObject({ quantidade: '3' });
    // Frente inteira de 716 mm, 3 gavetas com 2 mm entre elas: (716 - 4) / 3 = 237,33 mm; caixa de 197,33 mm; a segunda começa em 241,33.
    expect(tamanho(peca(f, 'cx_gav_g1_1_latE'))[1]).toBeCloseTo(197.33, 1);
    expect(origem(peca(f, 'cx_gav_g1_2_latE'))[2]).toBeCloseTo(261.33, 1);
    expect(origem(peca(f, 'cx_gav_g1_1_latE'))[2]).toBe(22);
  });

  it('completar só uma frente deixa as outras como estão', () => {
    const f = antiga();
    expect(completarGavetasDaFachada(f.caixaria!, ['outra'])).toBe(0);
    sincronizarCaixaria(f);
    expect(caixas(f)).toEqual([]);
  });

  it('pedir a caixa ou tirá-la pelo ajuste da parte', () => {
    const f = antiga();
    expect(ajustarGavetaDaFachada(f.caixaria!, 'g1', { caixa: true }, M)).toBeNull();
    expect(f.caixaria!.frentes!.frentes[0]!.caixaGaveta).toEqual({});
    expect(ajustarGavetaDaFachada(f.caixaria!, 'g1', { caixa: false }, M)).toBeNull();
    expect(f.caixaria!.frentes!.frentes[0]!.caixaGaveta).toBeUndefined();
    expect(ajustarGavetaDaFachada(f.caixaria!, 'g1', { quantidade: 2 }, M)).toBeNull();
    expect(f.caixaria!.frentes!.frentes[0]!.quantidade).toBe(2);
    expect(ajustarGavetaDaFachada(f.caixaria!, 'g1', { quantidade: 13 }, M)).toBe('quantidade de gavetas de 1 a 12');
    expect(ajustarGavetaDaFachada(f.caixaria!, 'nao-existe', {}, M)).toBe('frente não existe');
  });

  it('a caixa de gaveta só vale em frente de gavetas', () => {
    const f = criarFamiliaCaixaria();
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, { id: 'p1', area: { id: 'a-p1', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'porta', caixaGaveta: {} }, 1, 1)).toBe('caixa de gaveta só vale para gavetas');
    expect(definirFrente(cx, { id: 'g1', area: { id: 'a-g1', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'gavetas', caixaGaveta: { alturaMax: 10 } }, 1, 1)).toBe('altura da caixa de gaveta inválida');
  });
});
