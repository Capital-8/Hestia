import {
  CATALOGO_PADRAO,
  alterarEstruturaCaixaria,
  chapaPorId,
  criarFamiliaCaixaria,
  definirFrente,
  definirMaterialDaFuncao,
  definirTampoCaixaria,
  modelosDePartida,
  preencherVao,
  sincronizarCaixaria,
  type Familia,
  type FrenteModulo,
  type PreenchimentoVao,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { custoEstimado, listaDePecas, resumirLista } from './listaPecas.ts';
import { planoDeChapas } from './planoChapas.ts';
import { resolverFamilia } from './resolver.ts';

const PAPEIS = new Set(['porta', 'frente_gaveta', 'fundo', 'tampo']);

/** Toda porta, frente, fundo e tampo tem uma chapa do catálogo com a espessura resolvida. Devolve quantas conferiu. */
function conferir(f: Familia): number {
  const r = resolverFamilia(f);
  expect(r.erros, f.nome).toEqual([]);
  let conferidas = 0;
  for (const p of r.pecas) {
    if (!PAPEIS.has(p.papel)) continue;
    const chapa = p.chapa === null ? undefined : chapaPorId(CATALOGO_PADRAO, p.chapa);
    expect(chapa?.espessura, `${f.nome}: ${p.nome}`).toBeCloseTo(p.espessura * 1000, 6);
    conferidas += 1;
  }
  return conferidas;
}

function numeros(f: Familia): { chapas: number; porChapa: [string, number][]; semChapa: string[]; fora: number } {
  const r = resolverFamilia(f);
  const linhas = listaDePecas(r.pecas);
  const plano = planoDeChapas(linhas, CATALOGO_PADRAO);
  return {
    chapas: custoEstimado(resumirLista(linhas), CATALOGO_PADRAO, r.ferragens).chapas,
    porChapa: plano.porChapa.map((c) => [c.chapaId, c.pecas.length]),
    semChapa: plano.semChapa.map((l) => l.nome),
    fora: plano.pecasForaDoPlano,
  };
}

const porta = (estilo: string, extra: object = {}): PreenchimentoVao => ({ tipo: 'porta', estilo, montagem: 'sobreposta', ...extra }) as PreenchimentoVao;
const PREENCHIMENTOS: [string, PreenchimentoVao, number][] = [
  ['porta de giro', porta('giro_1'), 2],
  ['porta embutida', porta('giro_1', { montagem: 'embutida' }), 2],
  ['duas portas', porta('giro_2'), 3],
  ['quatro portas', porta('giro_n', { folhas: 4 }), 5],
  ['basculante', porta('basculante'), 2],
  ['três portas de correr', porta('correr', { folhasCorrer: 3 }), 4],
  ['três gavetas', { tipo: 'gavetas', quantidade: 3, montagem: 'sobreposta' }, 7],
  ['gavetas com gavetão', { tipo: 'gavetas', quantidade: 3, gavetoes: 1, montagem: 'sobreposta' }, 7],
  ['gavetas internas', { tipo: 'gavetas', quantidade: 2, montagem: 'embutida', interna: { recuo: 50 } }, 3],
];
const FRENTES: [string, Partial<FrenteModulo> & Pick<FrenteModulo, 'tipo'>, number][] = [
  ['porta da fachada', { tipo: 'porta' }, 2],
  ['três folhas da fachada', { tipo: 'porta', folhas: 3 }, 4],
  ['correr da fachada', { tipo: 'porta', correr: true, folhas: 2 }, 3],
  ['gavetas da fachada com caixa', { tipo: 'gavetas', quantidade: 2, caixaGaveta: {} }, 5],
];

describe('chapa de produção dos móveis do criador', () => {
  it('todos os modelos de partida: cada peça de chapa com a chapa da sua espessura, sem sobra fora do plano', () => {
    for (const f of modelosDePartida()) {
      expect(conferir(f), f.nome).toBeGreaterThan(0);
      expect(numeros(f), f.nome).toMatchObject({ semChapa: [], fora: 0 });
    }
  });

  it.each(PREENCHIMENTOS)('espaço com %s', (_nome, preenchimento, quantas) => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(preencherVao(f, 'raiz', preenchimento)).toBeNull();
    expect(conferir(f)).toBe(quantas);
    expect(numeros(f).semChapa).toEqual([]);
  });

  it.each(FRENTES)('%s, no corpo de 18 e de 15 mm', (_nome, frente, quantas) => {
    for (const corpo of ['mdf18', 'mdf15']) {
      const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
      f.parametros.find((p) => p.id === 'corpo')!.padrao = corpo;
      expect(definirFrente(f.caixaria!, { id: 'f1', area: { id: 'a1', c0: 0, c1: 0, r0: 0, r1: 0 }, ...frente }, 1, 1)).toBeNull();
      sincronizarCaixaria(f);
      expect(conferir(f)).toBe(quantas);
      expect(numeros(f).semChapa).toEqual([]);
    }
  });

  it('fundo e tampo de todas as espessuras do catálogo', () => {
    for (const espessura of [6, 15, 18, 25]) {
      const f = criarFamiliaCaixaria();
      expect(alterarEstruturaCaixaria(f, { fundo: { tipo: 'espesso', espessura, recuo: 0 } })).toBeNull();
      expect(definirTampoCaixaria(f, { espessura, avancoFrente: 20, avancoFundo: 0, avancoEsq: 0, avancoDir: 0 })).toBeNull();
      expect(conferir(f)).toBe(2);
    }
  });

  it('balcão 800 × 720 × 560 de duas portas: R$ 172,03 de chapas antes, R$ 253,70 agora', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(preencherVao(f, 'raiz', porta('giro_2'))).toBeNull();
    const antigo = structuredClone(f);
    for (const p of antigo.pecas) delete p.chapa;
    expect(numeros(antigo)).toEqual({ chapas: 172.03, porChapa: [['mdf18', 4]], semChapa: ['Porta esquerda', 'Fundo'], fora: 0 });
    expect(numeros(f)).toEqual({ chapas: 253.7, porChapa: [['mdf6', 1], ['mdf18', 6]], semChapa: [], fora: 0 });
    // Cor nova: o mesmo plano e o mesmo custo de chapa.
    expect(definirMaterialDaFuncao(f, 'frente', 'comp_freijo')).toBeNull();
    expect(numeros(f).chapas).toBe(253.7);
    // Porta de vidro: sai do plano e do custo; o fundo continua.
    expect(definirMaterialDaFuncao(f, 'frente', 'mat_vidro')).toBeNull();
    expect(numeros(f)).toMatchObject({ porChapa: [['mdf6', 1], ['mdf18', 4]], semChapa: ['Porta esquerda'] });
  });
});
