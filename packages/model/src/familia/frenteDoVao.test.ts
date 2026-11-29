import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVaoEmIguais, garantirCaixaria } from './caixaria.ts';
import {
  definirTipoNoVao,
  folhaDoVaoClicado,
  frenteDoVao,
  tipoDeFrenteDoModo,
} from './frenteDoVao.ts';
import { ativarFrentesPorArea, definirFrente, type FrenteModulo } from './frentesModulo.ts';

// Caixa L 800, A 720, espessura 18. Duas folhas com divisória no meio: grade xs [0, 391, 409, 800] (3 células em x,
// a do meio é a faixa da divisória) e zs [0, 720] (uma linha em z). Folha esquerda = coluna 0; direita = coluna 2.
const MED = { L: 800, A: 720, esp: 18 };
const NUM_COL = 3;
const NUM_LIN = 1;

/** Caixa com duas folhas (divisória vertical no meio), frentes ainda não ativadas. */
function caixaDuasColunas() {
  const f = criarFamiliaCaixaria();
  expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
  const cx = garantirCaixaria(f);
  const [esq, dir] = cx.raiz.filhos!.map((v) => v.id);
  return { cx, esq: esq!, dir: dir! };
}

describe('frenteDoVao: vão → frente', () => {
  it('a) duas colunas com frentes por folha: o vão esquerdo devolve a frente da coluna 0 e o direito, a da coluna 2', () => {
    const { cx, esq, dir } = caixaDuasColunas();
    expect(ativarFrentesPorArea(cx, MED)).toBeNull();
    const frenteEsq = cx.frentes!.frentes.find((fr) => fr.id === `folha-${esq}`)!;
    const frenteDir = cx.frentes!.frentes.find((fr) => fr.id === `folha-${dir}`)!;
    expect(frenteDoVao(cx, esq, MED)).toEqual(frenteEsq);
    expect(frenteDoVao(cx, esq, MED)?.area).toMatchObject({ c0: 0, c1: 0 });
    expect(frenteDoVao(cx, dir, MED)).toEqual(frenteDir);
    expect(frenteDoVao(cx, dir, MED)?.area).toMatchObject({ c0: 2, c1: 2 });
  });

  it('b) uma frente cobrindo as duas colunas (c0 0, c1 2): qualquer dos dois vãos devolve essa mesma frente', () => {
    const { cx, esq, dir } = caixaDuasColunas();
    cx.frentes = { linhasExtras: [], frentes: [] };
    const tudo: FrenteModulo = { id: 'tudo', area: { id: 'tudo', c0: 0, c1: 2, r0: 0, r1: 0 }, tipo: 'porta' };
    expect(definirFrente(cx, tudo, NUM_COL, NUM_LIN)).toBeNull();
    expect(frenteDoVao(cx, esq, MED)?.id).toBe('tudo');
    expect(frenteDoVao(cx, dir, MED)?.id).toBe('tudo');
  });

  it('sem o registro de frentes, devolve null', () => {
    const { cx, esq } = caixaDuasColunas();
    expect(frenteDoVao(cx, esq, MED)).toBeNull();
  });
});

describe('tipoDeFrenteDoModo', () => {
  it('c) porta de 2 folhas de giro: tipo porta, 2 folhas, sem correr', () => {
    expect(tipoDeFrenteDoModo('porta', { folhas: 2, correr: false, lado: 'direita' })).toStrictEqual({
      tipo: 'porta',
      folhas: 2,
      correr: false,
    });
  });

  it('c) porta de 1 folha: leva o lado de abertura do clique', () => {
    expect(tipoDeFrenteDoModo('porta', { folhas: 1, lado: 'direita' })).toStrictEqual({
      tipo: 'porta',
      folhas: 1,
      abre: 'direita',
    });
  });

  it('c) gavetas: tipo gavetas com a quantidade', () => {
    expect(tipoDeFrenteDoModo('gavetas', { quantidade: 4 })).toStrictEqual({ tipo: 'gavetas', quantidade: 4 });
  });

  it('porta de correr: 3 folhas, sem lado de abertura', () => {
    expect(tipoDeFrenteDoModo('porta', { folhas: 3, correr: true, lado: 'direita' })).toStrictEqual({
      tipo: 'porta',
      folhas: 3,
      correr: true,
    });
  });
});

describe('folhaDoVaoClicado', () => {
  it('vão folha devolve ele mesmo', () => {
    const { cx, esq } = caixaDuasColunas();
    expect(folhaDoVaoClicado(cx, esq, 'direita')).toBe(esq);
  });

  it('vão com divisão devolve a folha da borda do lado clicado', () => {
    const { cx, esq, dir } = caixaDuasColunas();
    expect(folhaDoVaoClicado(cx, cx.raiz.id, 'esquerda')).toBe(esq);
    expect(folhaDoVaoClicado(cx, cx.raiz.id, 'direita')).toBe(dir);
  });

  it('id inexistente devolve null', () => {
    const { cx } = caixaDuasColunas();
    expect(folhaDoVaoClicado(cx, 'nao-existe', 'esquerda')).toBeNull();
  });
});

describe('definirTipoNoVao', () => {
  it('define o tipo da frente que cobre a folha e não cria frente nova', () => {
    const { cx, esq } = caixaDuasColunas();
    expect(ativarFrentesPorArea(cx, MED)).toBeNull();
    const dados = tipoDeFrenteDoModo('porta', { folhas: 1, lado: 'direita' });
    expect(definirTipoNoVao(cx, esq, 'direita', MED, dados)).toBeNull();
    expect(cx.frentes!.frentes).toHaveLength(2);
    expect(frenteDoVao(cx, esq, MED)).toMatchObject({ tipo: 'porta', folhas: 1, abre: 'direita' });
  });

  it('f) vão sem frente nenhuma: cria a frente com a área do vão e o tipo', () => {
    const { cx, dir } = caixaDuasColunas();
    cx.frentes = { linhasExtras: [], frentes: [] };
    const dados = tipoDeFrenteDoModo('gavetas', { quantidade: 4 });
    expect(definirTipoNoVao(cx, dir, 'esquerda', MED, dados)).toBeNull();
    expect(cx.frentes.frentes).toEqual([
      { id: 'area-c2-r0', area: { id: 'area-c2-r0', c0: 2, c1: 2, r0: 0, r1: 0 }, tipo: 'gavetas', quantidade: 4 },
    ]);
  });

  it('vão inexistente: recusa e não muda a caixa', () => {
    const { cx } = caixaDuasColunas();
    cx.frentes = { linhasExtras: [], frentes: [] };
    const antes = JSON.stringify(cx);
    expect(definirTipoNoVao(cx, 'nao-existe', 'esquerda', MED, tipoDeFrenteDoModo('gavetas', {}))).toBe('vão não existe');
    expect(JSON.stringify(cx)).toBe(antes);
  });
});
