import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import { compilarFrentesCompleto } from './caixariaFrentesCompilar.ts';
import { compilarCaixaria } from './caixariaCompilar.ts';
import { alterarEstruturaCaixaria, preencherVao } from './caixariaEstrutura.ts';
import { removerPecaCaixaria } from './caixariaRemocao.ts';
import { tentar } from './expressao.ts';
import { ajustarFerragensDaFrente } from './ferragensFrentes.ts';
import { definirFrente, type FrenteModulo } from './frentesModulo.ts';
import type { Familia, Peca } from './tipos.ts';

/*
 * Ferragens com forma e lista (E10): puxador `cx_pux_*` na porta/gaveta, corrediça `cx_cor_*` na folga da caixa,
 * `codigo` do catálogo na lista e `pux_nenhum` tirando linha e geometria. Valores LITERAIS em mm (L 800, A 720,
 * P 560, esp 18, sem rodapé e sem tampo).
 */

const L = 800;
const A = 720;
const P = 560;
const ESP = 18;

const valores = (formulas: readonly string[], largura = L, altura = A): number[] =>
  formulas.map((src) => {
    const r = tentar(src, { L: largura, A: altura, P, esp: ESP });
    if (!r.ok) throw new Error(r.erro.message);
    return Number(r.valor);
  });

const peca = (pecas: readonly Peca[], id: string): Peca => {
  const achada = pecas.find((p) => p.id === id);
  if (achada === undefined) throw new Error(`peça ${id} não existe`);
  return achada;
};

describe('porta por espaço: puxador com forma e código na lista', () => {
  it('giro_1 padrão (abre à esquerda): barra 160 vertical a 60 mm da borda direita, lista com código', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta' })).toBeNull();
    const pux = peca(f.pecas, 'cx_pux_raiz');
    // Porta da raiz sobreposta: x 2..798 (folga 2), borda livre à direita → eixo a 60 mm da borda.
    expect(valores([pux.origem[0]!])).toEqual([733]);
    expect(valores(pux.tamanho)).toEqual([10, 160]);
    expect(pux.origem[1]).toBe('-18 - 32');
    expect(pux.material).toBe('mat_aluminio');
    expect(pux.grupo).toBe('ferragens');
    const fer = f.ferragens.filter((g) => g.id.startsWith('cx_fer_puxador_'));
    expect(fer.map((g) => [g.nome, g.quantidade, g.codigo])).toEqual([['Puxador', '1', 'pux_barra_160']]);
    const dob = f.ferragens.find((g) => g.id === 'cx_fer_dobradica_raiz')!;
    expect(dob.codigo).toBe('dob_reta');
  });

  it('escolha do espaço sobrescreve o padrão: botao 30 e dobradiça com amortecedor', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', dobradicaLado: 'direita', puxador: 'pux_botao_30', dobradica: 'dob_reta_amort', puxadorDistancia: 80 })).toBeNull();
    const pux = peca(f.pecas, 'cx_pux_raiz');
    expect(valores([pux.origem[0]!])).toEqual([67]);
    expect(valores(pux.tamanho)).toEqual([30, 30]);
    expect(f.ferragens.find((g) => g.id === 'cx_fer_dobradica_raiz')!.codigo).toBe('dob_reta_amort');
    expect(f.ferragens.find((g) => g.id === 'cx_fer_puxador_raiz')!.codigo).toBe('pux_botao_30');
  });

  it('pux_nenhum: sem linha de puxador e sem peça cx_pux_', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta', puxador: 'pux_nenhum' })).toBeNull();
    expect(f.ferragens.some((g) => g.id.startsWith('cx_fer_puxador_'))).toBe(false);
    expect(f.pecas.some((p) => p.id.startsWith('cx_pux_'))).toBe(false);
  });

  it('giro_2: um puxador por folha, um na borda direita da folha esquerda e outro na esquerda da direita', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' })).toBeNull();
    const p1 = peca(f.pecas, 'cx_pux_raiz_1');
    const p2 = peca(f.pecas, 'cx_pux_raiz_2');
    // Folhas: x 0..399 e 401..800 (folga 2). Folha 1: borda livre direita → centro a 60 de 399 → 339, largura 10.
    expect(valores([p1.origem[0]!])).toEqual([334]);
    // Folha 2: borda livre esquerda → x = 401 + 60 - 5 = 456.
    expect(valores([p2.origem[0]!])).toEqual([456]);
    expect(f.ferragens.find((g) => g.id === 'cx_fer_puxador_raiz')!.quantidade).toBe('2');
  });

  it('cava/perfil: tira horizontal no topo da porta, centrada', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', puxador: 'pux_cava_perfil' })).toBeNull();
    const pux = peca(f.pecas, 'cx_pux_raiz');
    expect(valores(pux.tamanho)).toEqual([156, 22]);
    expect(valores([pux.origem[0]!])).toEqual([322]);
    expect(valores([pux.origem[2]!])).toEqual([696]);
    expect(pux.origem[1]).toBe('-18 - 26');
  });

  it('id de puxador inválido é recusado por preencherVao, sem mudar a família', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    const antes = structuredClone(f.caixaria!);
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', puxador: 'Pux Bad' })).toBe('puxador inválido');
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', puxadorDistancia: 900 })).toBe('distância do puxador de 0 a 400 mm');
    expect(f.caixaria).toEqual(antes);
  });
});

describe('gavetas por espaço: corrediças com forma, puxador e códigos', () => {
  const gavetas = (extra: Record<string, unknown> = {}): Familia => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 3, montagem: 'sobreposta', ...extra })).toBeNull();
    return f;
  };

  it('3 gavetas: puxador repetido 3 + par de corrediças repetido, linhas com código do catálogo', () => {
    const f = gavetas();
    const pux = peca(f.pecas, 'cx_pux_raiz');
    expect(pux.repetir).toBe('3');
    expect(valores(pux.tamanho)).toEqual([160, 10]);
    expect(valores([pux.origem[0]!])).toEqual([320]);
    const corE = peca(f.pecas, 'cx_cor_raiz_e');
    const corD = peca(f.pecas, 'cx_cor_raiz_d');
    expect(corE.repetir).toBe('3');
    // Caixa da gaveta em P 560 com fundo encaixado (539 de luz) e −50: profundidade 489.
    expect(valores(corE.tamanho)).toEqual([12, 489]);
    expect(valores([corE.origem[0]!])).toEqual([19]);
    expect(valores([corD.origem[0]!])).toEqual([769]);
    const fer = f.ferragens.filter((g) => g.id.startsWith('cx_fer_')).map((g) => [g.nome, g.codigo]);
    expect(fer).toEqual([
      ['Corrediça telescópica', 'cor_telescopica_450'],
      ['Puxador', 'pux_barra_160'],
    ]);
  });

  it('corrediça oculta escolhida: linha "Corrediça" com o código novo; telescópica mantém o nome', () => {
    const f = gavetas({ corredica: 'cor_oculta_amort_450' });
    expect(f.ferragens.find((g) => g.id === 'cx_fer_corredica_raiz')).toMatchObject({ nome: 'Corrediça', codigo: 'cor_oculta_amort_450' });
  });

  it('gavetões: puxador e corrediças por gaveta (ids com o índice)', () => {
    const f = gavetas({ gavetoes: 1 });
    expect(f.pecas.some((p) => p.id === 'cx_pux_raiz_1')).toBe(true);
    expect(f.pecas.some((p) => p.id === 'cx_pux_raiz_3')).toBe(true);
    expect(f.pecas.some((p) => p.id === 'cx_cor_raiz_2_d')).toBe(true);
  });

  it('sem puxador: mantém as corrediças e tira só a linha e a peça do puxador', () => {
    const f = gavetas({ puxador: 'pux_nenhum' });
    expect(f.ferragens.some((g) => g.id === 'cx_fer_puxador_raiz')).toBe(false);
    expect(f.ferragens.some((g) => g.id === 'cx_fer_corredica_raiz')).toBe(true);
    expect(f.pecas.some((p) => p.id.startsWith('cx_pux_'))).toBe(false);
    expect(f.pecas.some((p) => p.id.startsWith('cx_cor_'))).toBe(true);
  });
});

describe('padrão do móvel (cx.ferragens) na compilação', () => {
  it('puxadorSentidoPorta horizontal e distância 40 do padrão chegam à porta sem escolha própria', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(alterarEstruturaCaixaria(f, { ferragens: { puxadorSentidoPorta: 'horizontal', puxadorDistancia: 40, puxadorPorta: 'pux_barra_320' } })).toBeNull();
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta' })).toBeNull();
    const pux = peca(f.pecas, 'cx_pux_raiz');
    expect(valores(pux.tamanho)).toEqual([320, 10]);
    // Horizontal, borda livre direita: x = 2 + 796 − 40 − 320/2 = 598.
    expect(valores([pux.origem[0]!])).toEqual([598]);
  });

  it('ferragens: null limpa o padrão do móvel', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(alterarEstruturaCaixaria(f, { ferragens: { puxadorPorta: 'pux_botao_30' } })).toBeNull();
    expect(f.caixaria!.ferragens).toEqual({ puxadorPorta: 'pux_botao_30' });
    expect(alterarEstruturaCaixaria(f, { ferragens: null })).toBeNull();
    expect(f.caixaria!.ferragens).toBeUndefined();
  });

  it('recusa id inválido no padrão do móvel, sem tocar na caixaria', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    const antes = structuredClone(f.caixaria!);
    expect(alterarEstruturaCaixaria(f, { ferragens: { corredica: 'Cor Má' } })).toBe('corrediça inválido');
    expect(alterarEstruturaCaixaria(f, { ferragens: { puxadorSentidoGaveta: 'oblíquo' as never } })).toBe('sentido do puxador inválido');
    expect(f.caixaria).toEqual(antes);
  });
});

describe('fachada: escolha por região e código na lista', () => {
  const frente = (id: string, extra: Partial<FrenteModulo> = {}): FrenteModulo => ({
    id,
    area: { id: `a-${id}`, c0: 0, c1: 0, r0: 0, r1: 0 },
    tipo: 'porta',
    ...extra,
  });

  it('ajustarFerragensDaFrente grava a escolha e limpar devolve ao padrão do móvel', () => {
    const cx = garantirCaixaria(criarFamiliaCaixaria({ L, A, P }));
    expect(definirFrente(cx, frente('p1'), 1, 1)).toBeNull();
    expect(ajustarFerragensDaFrente(cx, 'p1', { puxador: 'pux_embutido_120', puxadorDistancia: 50 }, { L, A })).toBeNull();
    expect(cx.frentes!.frentes[0]!.puxador).toBe('pux_embutido_120');
    expect(cx.frentes!.frentes[0]!.puxadorDistancia).toBe(50);
    expect(ajustarFerragensDaFrente(cx, 'p1', {}, { L, A }, ['puxador', 'puxadorDistancia'])).toBeNull();
    expect(cx.frentes!.frentes[0]!.puxador).toBeUndefined();
    expect(cx.frentes!.frentes[0]!.puxadorDistancia).toBeUndefined();
    expect(ajustarFerragensDaFrente(cx, 'nao_existe', {}, { L, A })).toBe('frente não existe');
    expect(ajustarFerragensDaFrente(cx, 'p1', { puxador: 'SEM' }, { L, A })).toBe('puxador inválido');
  });

  it('porta de giro duplo da fachada: Dobradiça com amortecedor no nome e código coerente por folha', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    const cx = garantirCaixaria(f);
    expect(alterarEstruturaCaixaria(f, { ferragens: { dobradica: 'dob_reta_amort' } })).toBeNull();
    expect(definirFrente(cx, frente('p2', { folhas: 2 }), 1, 1)).toBeNull();
    const { ferragens } = compilarFrentesCompleto(cx, L, A, P, ESP);
    expect(ferragens.map((g) => [g.nome, g.codigo])).toEqual([
      ['Dobradiça reta com amortecedor', 'dob_reta_amort'],
      ['Dobradiça reta com amortecedor', 'dob_reta_amort'],
      ['Puxador', 'pux_barra_160'],
    ]);
  });

  it('gavetas da fachada: puxador com forma + linha; frente lisa só tira a linha', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    const cx = garantirCaixaria(f);
    expect(definirFrente(cx, { id: 'g1', area: { id: 'a-g1', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'gavetas', quantidade: 2 }, 1, 1)).toBeNull();
    const { pecas, ferragens } = compilarFrentesCompleto(cx, L, A, P, ESP);
    expect(ferragens.map((g) => [g.nome, g.quantidade, g.codigo])).toEqual([['Puxador', '2', 'pux_barra_160']]);
    expect(peca(pecas, 'cx_pux_g1').repetir).toBe('2');
    expect(definirFrente(cx, { id: 'g1', area: { id: 'a-g1', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'gavetas', quantidade: 2, puxador: 'pux_nenhum' }, 1, 1)).toBeNull();
    const deNovo = compilarFrentesCompleto(cx, L, A, P, ESP);
    expect(deNovo.ferragens).toEqual([]);
    expect(deNovo.pecas.some((p) => p.id.startsWith('cx_pux_'))).toBe(false);
  });

  it('a família sincronizada leva os códigos para a lista de ferragens', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    const cx = garantirCaixaria(f);
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const [esq] = cx.raiz.filhos!;
    expect(preencherVao(f, esq!.id, { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', puxador: 'pux_botao_30' })).toBeNull();
    const out = compilarCaixaria(f);
    expect(out.ferragens.find((g) => g.id === `cx_fer_puxador_${esq!.id}`)!.codigo).toBe('pux_botao_30');
  });

  it('apagar a peça do puxador recusa com aviso honesto (ferragem é atributo da porta)', () => {
    const f = criarFamiliaCaixaria({ L, A, P });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta' })).toBeNull();
    expect(removerPecaCaixaria(f, 'cx_pux_raiz')).toBe('é ferragem da porta ou gaveta: apague a porta/gaveta ou escolha outro modelo');
    expect(f.pecas.some((p) => p.id === 'cx_pux_raiz')).toBe(true);
  });
});
