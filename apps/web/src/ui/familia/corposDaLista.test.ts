import { custoEstimado, listaDePecas, listaProducao, malhaDosCorpos, resolverFamilia, resumirLista, type CorpoResolvido, type PecaResolvida } from '@hestia/engine';
import { BIBLIOTECA_BASE, CATALOGO_PADRAO, GERADORES_MOVEIS, familiaDaBiblioteca, type Familia, type Valor } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FamiliaLista } from './FamiliaLista.tsx';
import { corposDaLista } from './corposDaLista.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Cada parte do móvel entra uma vez na lista. As famílias com `corposSubstituemPecas3d` têm as peças (lista de corte) e
 * os corpos que as desenham no 3D; somar os dois dobrava a lista. Os laços passam pela biblioteca inteira: família nova
 * com corpo repetido, ou corpo de gerador que sumiria da lista, quebra aqui.
 */

const resolver = (f: Familia, valores: Record<string, Valor> = {}) => {
  const r = resolverFamilia(f, { biblioteca: familiaDaBiblioteca, valores });
  const corpos = r.corpos ?? [];
  return { ...r, corpos, daLista: corposDaLista(f, r.pecas, corpos), temPecas: r.pecas.some((p) => !p.vazio) };
};
const contar = (pecas: readonly PecaResolvida[], corpos: readonly CorpoResolvido[] = []): number => resumirLista(listaDePecas(pecas, corpos)).totalPecas;
const semNumero = (nome: string): string => nome.replace(/( \d+)+$/, '').toLowerCase();
const substitui = (f: Familia): boolean => f.corposSubstituemPecas3d === true;
const gerador = (id: string): Familia => GERADORES_MOVEIS.find((f) => f.id === id)!;

describe('corposDaLista: biblioteca', () => {
  /** Únicos corpos da biblioteca sem peça que não são estofado: as almofadas decorativas do sofá. */
  const SOLTOS = new Set(['almofadaE', 'almofadaD']);

  it('cada parte entra uma vez: com peças, só se somam o estofado e as almofadas soltas', () => {
    const familias = BIBLIOTECA_BASE.filter(substitui);
    expect(familias.length).toBeGreaterThan(0);
    for (const f of familias) {
      const r = resolver(f);
      if (!r.temPecas) continue;
      const intrusos = r.daLista.filter((c) => c.papel !== 'estofado' && !SOLTOS.has(c.id)).map((c) => c.id);
      expect(intrusos, f.id).toEqual([]);
      expect(contar(r.pecas, r.daLista), f.id).toBe(contar(r.pecas) + r.daLista.filter((c) => !c.vazio).length);
      // O estofado que entra não pode ter uma peça com o mesmo nome (o colchão, por exemplo, é peça).
      const nomes = new Set(r.pecas.map((p) => semNumero(p.nome)));
      expect(r.daLista.filter((c) => nomes.has(semNumero(c.nome))).map((c) => c.nome), f.id).toEqual([]);
    }
  });

  it('a espuma, o tecido, a fita e o custo não mudam', () => {
    for (const f of [...BIBLIOTECA_BASE, ...GERADORES_MOVEIS].filter(substitui)) {
      const r = resolver(f);
      const antes = listaProducao(r.pecas, r.corpos, r.ferragens);
      const depois = listaProducao(r.pecas, r.daLista, r.ferragens);
      expect(depois.estofados, f.id).toEqual(antes.estofados);
      expect(depois.fita, f.id).toEqual(antes.fita);
      const custo = (corpos: readonly CorpoResolvido[]) => custoEstimado(resumirLista(listaDePecas(r.pecas, corpos)), CATALOGO_PADRAO, r.ferragens);
      expect(custo(r.daLista), f.id).toEqual(custo(r.corpos));
    }
  });

  it('sem a marca, ou sem peça, entram todos os corpos', () => {
    for (const f of BIBLIOTECA_BASE) {
      const r = resolver(f);
      if (!substitui(f) || !r.temPecas) expect(r.daLista, f.id).toBe(r.corpos);
    }
    const sofa = gerador('fam_gerador_sofa');
    const r = resolver(sofa);
    expect(corposDaLista(sofa, [], r.corpos)).toBe(r.corpos);
    expect(corposDaLista({ ...sofa, corposSubstituemPecas3d: undefined }, r.pecas, r.corpos)).toBe(r.corpos);
  });
});

describe('corposDaLista: geradores do criador', () => {
  /** Detalhe de uma peça ou de um corpo que já entrou: costura, junta, lâmina, furo e solda; dobradiça e pino são ferragem. */
  const DETALHE = /^(vivo|colchaoCaixa|colchaoVivo|tabuaMacica|travessaTopo|fitaBorda|espiga|grampo\w+[HF]$|corredicaPerfil|[a-z]Solda|dobradicaAba|pinoAsa)|Bisel/;

  function caixa(corpo: CorpoResolvido): { min: number[]; max: number[] } {
    const { positions } = malhaDosCorpos([corpo], { semCortes: true }).solidas;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    positions.forEach((v, i) => {
      min[i % 3] = Math.min(min[i % 3]!, v);
      max[i % 3] = Math.max(max[i % 3]!, v);
    });
    return { min, max };
  }

  /** O corpo ocupa o lugar de uma peça (mais de 5% da caixa dele) ou tem o nome dela. */
  function temPeca(corpo: CorpoResolvido, pecas: readonly PecaResolvida[]): boolean {
    if (pecas.some((p) => semNumero(p.nome) === semNumero(corpo.nome))) return true;
    const { min, max } = caixa(corpo);
    return pecas.some((p) => [0, 1, 2].reduce((parte, k) => {
      const comum = Math.min(max[k]!, p.origem[k]! + p.extensao[k]!) - Math.max(min[k]!, p.origem[k]!);
      return parte * (Math.max(0, comum) / (max[k]! - min[k]!));
    }, 1) > 0.05);
  }

  it.each(GERADORES_MOVEIS.filter(substitui).map((f) => [f.id, f] as const))('%s: em cada tipo e opção, o corpo que sai da lista tem peça', (_, f) => {
    const opcoes = f.parametros.flatMap((p): Array<Record<string, Valor>> => (p.opcoes !== undefined && !/^acab|^veio/.test(p.id)
      ? p.opcoes.map((o) => ({ [p.id]: o.valor }))
      : p.tipo === 'booleano' ? [{ [p.id]: true }, { [p.id]: false }] : []));
    const vistos = new Set<string>();
    const perdidos = new Set<string>();
    for (const valores of [{}, ...f.tipos.map((t) => t.valores), ...opcoes]) {
      const r = resolver(f, valores);
      const ficam = new Set(r.daLista);
      const pecas = r.pecas.filter((p) => !p.vazio);
      for (const c of r.corpos) {
        // O mesmo corpo volta em quase toda opção; basta conferir de novo quando muda o conjunto de peças.
        const chave = `${c.id}|${pecas.map((p) => p.id).join()}`;
        if (ficam.has(c) || c.vazio || DETALHE.test(c.id) || vistos.has(chave)) continue;
        vistos.add(chave);
        if (!temPeca(c, pecas)) perdidos.add(`${c.id} (${c.nome})`);
      }
    }
    expect([...perdidos]).toEqual([]);
  });

  it('a mesa soma os tacos de canto e um grampo por ponto às 9 peças', () => {
    const r = resolver(gerador('fam_gerador_mesa'));
    expect(contar(r.pecas)).toBe(9);
    expect(r.daLista.map((c) => c.id)).toEqual([
      'tacoCanto1', 'tacoCanto2', 'tacoCanto3', 'tacoCanto4', 'grampoF1V', 'grampoF2V', 'grampoT1V', 'grampoT2V', 'grampoEV', 'grampoDV',
    ]);
  });

  it('a mesa de cavalete não perde os pés e a de borda chanfrada não perde o tampo', () => {
    const cavalete = resolver(gerador('fam_gerador_mesa'), { base: 'cavalete' });
    expect(cavalete.daLista.map((c) => c.id)).toEqual(expect.arrayContaining(['cabecaCav1', 'cabecaCav2', 'travessaLong']));
    const chanfrada = resolver(gerador('fam_gerador_mesa'), { borda: 'chanfrada' });
    expect(chanfrada.pecas.some((p) => p.papel === 'tampo')).toBe(false);
    expect(chanfrada.daLista.filter((c) => c.id.startsWith('tampo')).map((c) => c.id)).toEqual(['tampoRetCorpoChanfro']);
  });

  it('corpo criado à mão num móvel que já tem peças continua na lista', () => {
    const f = structuredClone(gerador('fam_gerador_cadeira'));
    f.corpos!.push({ ...structuredClone(f.corpos![0]!), id: 'corpo_1', nome: 'Apoio de pés' });
    expect(resolver(f).daLista.map((c) => c.nome)).toEqual(['Apoio de pés']);
  });
});

describe('Lista de peças na tela', () => {
  it('a cadeira do criador mostra 16 peças, não 32', () => {
    useFamilia.getState().novaFamilia(structuredClone(gerador('fam_gerador_cadeira')));
    useFamilia.getState().set({ dialogo: null, cavilhas: false });
    // No render de servidor o zustand lê `getInitialState`: põe lá a família aberta e devolve a original no fim.
    const inicial = useFamilia.getInitialState();
    const original = inicial.historico;
    inicial.historico = useFamilia.getState().historico;
    const html = renderToStaticMarkup(createElement(FamiliaLista));
    inicial.historico = original;
    expect(html).toMatch(/>16 peças em \d+ linhas</);
    // Antes cada parte aparecia duas vezes: a peça e o corpo que a desenha.
    expect(html.match(/<td title="[^"]*Assento de madeira[^"]*">/g)).toHaveLength(1);
  });
});
