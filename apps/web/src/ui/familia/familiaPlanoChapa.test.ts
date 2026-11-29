import type { LinhaLista, OrcamentoProjeto } from '@hestia/engine';
import { CATALOGO_PADRAO } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  ESCOPO_PROJETO,
  agruparPorMaterial,
  comAjuste,
  comTamanho,
  erroDoCampo,
  escopoValido,
  indiceDoMovel,
  linhasSemChapa,
  opcoesDeEscopo,
  quantidadeDoEscopo,
  rotulosDoCsv,
  rotulosDoSvg,
  semAjuste,
  temAjuste,
  valorDoMovel,
} from './familiaPlanoChapa.ts';

function linha(nome: string, quantidade: number, extra: Partial<LinhaLista> = {}): LinhaLista {
  return {
    nome, nomes: [nome], papel: 'lateral', quantidade, comprimento: 700, largura: 300, espessura: 18,
    chapa: 'mdf18', material: null, veio: null, fita: { c1: null, c2: null, l1: null, l2: null },
    furos: 0, rasgos: 0, recortes: 0, area: 0.21, ids: [nome], ...extra,
  };
}

const ORC = {
  moveis: [
    { familiaId: 'f', tipoId: null, nome: 'Balcão', quantidade: 2, ids: ['a', 'b'], pecas: 20, custo: 0 },
    { familiaId: 'g', tipoId: null, nome: 'Aéreo', quantidade: 1, ids: ['c'], pecas: 8, custo: 0 },
  ],
  linhas: [linha('X', 1)],
} as unknown as OrcamentoProjeto;

describe('escopo por móvel e por projeto', () => {
  it('valores do seletor: projeto vazio, móvel mN', () => {
    expect(valorDoMovel(3)).toBe('m3');
    expect(indiceDoMovel('m3')).toBe(3);
    expect(indiceDoMovel('')).toBeNull();
    expect(indiceDoMovel('mx')).toBeNull();
    expect(indiceDoMovel('m')).toBeNull();
  });

  it('opções: projeto inteiro e um item por móvel agrupado', () => {
    const ops = opcoesDeEscopo(ORC, 'Projeto inteiro', (nome, n) => `${nome} (×${n})`);
    expect(ops).toEqual([
      { valor: ESCOPO_PROJETO, rotulo: 'Projeto inteiro' },
      { valor: 'm0', rotulo: 'Balcão (×2)' },
      { valor: 'm1', rotulo: 'Aéreo (×1)' },
    ]);
  });

  it('escopo que não existe volta ao projeto; quantidade do móvel', () => {
    expect(escopoValido(ORC, 'm1')).toBe('m1');
    expect(escopoValido(ORC, 'm5')).toBe(ESCOPO_PROJETO);
    expect(escopoValido(ORC, 'lixo')).toBe(ESCOPO_PROJETO);
    expect(quantidadeDoEscopo(ORC, 'm0')).toBe(2);
    expect(quantidadeDoEscopo(ORC, '')).toBe(1);
    expect(quantidadeDoEscopo(ORC, 'm9')).toBe(1);
  });
});

describe('agrupamento da tabela por chapa', () => {
  it('soma peças e área por chapa, na ordem de aparição, com o nome do catálogo', () => {
    const linhas = [
      linha('A', 2),
      linha('B', 3, { area: 0.1 }),
      linha('C', 1, { chapa: 'mdp18' }),
      linha('D', 4, { chapa: null, material: 'Vidro', area: 0.5 }),
      linha('E', 1, { chapa: null, material: null }),
    ];
    const grupos = agruparPorMaterial(linhas, CATALOGO_PADRAO);
    expect(grupos.map((g) => g.nome)).toEqual(['MDF 18 mm', 'MDP 18 mm', 'Vidro', '—']);
    expect(grupos.map((g) => g.pecas)).toEqual([5, 1, 4, 1]);
    expect(grupos[0]!.areaM2).toBeCloseTo(2 * 0.21 + 3 * 0.1, 9);
    expect(grupos[2]!.areaM2).toBeCloseTo(2, 9);
    expect(grupos[0]!.linhas.map((l) => l.nome)).toEqual(['A', 'B']);
  });

  it('conta as linhas sem chapa do catálogo', () => {
    const linhas = [linha('A', 1), linha('B', 1, { chapa: null, material: 'vidro' }), linha('C', 1, { chapa: 'nao-existe' })];
    expect(linhasSemChapa(linhas, CATALOGO_PADRAO)).toBe(2);
  });
});

describe('ajustes por chapa', () => {
  it('troca um campo sem alterar o original e apaga a entrada vazia', () => {
    const vazio = {};
    const um = comAjuste(vazio, 'mdf18', 'kerf', 3);
    expect(um).toEqual({ mdf18: { kerf: 3 } });
    expect(vazio).toEqual({});
    const dois = comAjuste(um, 'mdf18', 'veio', false);
    expect(dois).toEqual({ mdf18: { kerf: 3, veio: false } });
    expect(comAjuste(comAjuste(dois, 'mdf18', 'kerf', undefined), 'mdf18', 'veio', undefined)).toEqual({});
  });

  it('atalho de tamanho põe largura e altura; semAjuste e temAjuste', () => {
    const a = comTamanho({}, 'mdf18', 2440, 1220);
    expect(a).toEqual({ mdf18: { largura: 2440, altura: 1220 } });
    expect(temAjuste(a, 'mdf18')).toBe(true);
    expect(temAjuste(a, 'mdp18')).toBe(false);
    expect(semAjuste(a, 'mdf18')).toEqual({});
    expect(a).toEqual({ mdf18: { largura: 2440, altura: 1220 } });
  });

  it('valida os campos numéricos', () => {
    expect(erroDoCampo('largura', 0)).toBe('famcorte_erro_tamanho');
    expect(erroDoCampo('altura', -5)).toBe('famcorte_erro_tamanho');
    expect(erroDoCampo('largura', 2750)).toBeNull();
    expect(erroDoCampo('refilo', -1)).toBe('famcorte_erro_refilo');
    expect(erroDoCampo('refilo', 0)).toBeNull();
    expect(erroDoCampo('kerf', -1)).toBe('famcorte_erro_serra');
    expect(erroDoCampo('kerf', 0)).toBeNull();
    expect(erroDoCampo('kerf', Number.NaN)).toBe('famcorte_erro_serra');
  });
});

describe('textos de exportação', () => {
  const texto = (mapa: Record<string, string>) => (chave: string): string => mapa[chave] ?? chave;

  it('cabeçalhos do CSV vêm do dicionário; tamanho errado cai no português', () => {
    const ok = rotulosDoCsv(texto({
      famcorte_csv_cab_lista: 'a|b|c|d|e|f|g|h|i|j|k|l',
      famcorte_csv_cab_plano: '1|2|3|4|5|6|7|8',
      famcorte_csv_veio: 'len|wid|free',
    }));
    expect(ok.lista.cabecalho).toHaveLength(12);
    expect(ok.lista.veio).toEqual({ comprimento: 'len', largura: 'wid', livre: 'free' });
    expect(ok.plano).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    const ruim = rotulosDoCsv(texto({ famcorte_csv_cab_lista: 'a|b', famcorte_csv_cab_plano: 'x', famcorte_csv_veio: 'q' }));
    expect(ruim.lista.cabecalho[0]).toBe('Chapa');
    expect(ruim.lista.veio.comprimento).toBe('comprimento');
    expect(ruim.plano).toHaveLength(8);
  });

  it('rótulos do SVG', () => {
    expect(rotulosDoSvg(texto({ famcorte_svg_titulo: 'T {n}', famcorte_svg_rodape: 'R {aprov}' }))).toEqual({ titulo: 'T {n}', rodape: 'R {aprov}' });
  });
});
