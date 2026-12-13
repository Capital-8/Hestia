import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVao } from './caixaria.ts';
import {
  aplicarAcabamentosDePecas,
  aparenciaDaPeca,
  chapaDaPeca,
  definirChapaDaPeca,
  definirGiroDaFace,
  definirMaterialDaFace,
  definirMaterialDaFuncao,
  definirMaterialDaPeca,
  definirMaterialDoCorpo,
  funcaoDaPeca,
} from './caixariaAcabamento.ts';
import { compilarCaixaria } from './caixariaCompilar.ts';
import type { Parametro, Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * 0.2.9: a CHAPA de produção e a APARÊNCIA visual são campos separados; escolher a aparência não apaga a chapa nem o
 * plano de corte. Materiais por função e aparência por face são opcionais.
 */

const peca = (extra: Partial<Peca> = {}): Peca => ({
  id: 'p',
  nome: 'P',
  papel: 'lateral',
  eixo: 'z',
  origem: ['0', '0', '0'],
  tamanho: ['L', 'P'],
  espessura: '18',
  ...extra,
});

const cx = (extra: Partial<Caixaria> = {}): Caixaria => ({
  versao: 1,
  estrutura: 'base_topo',
  rodape: { tipo: 'nenhum', altura: 0, recuo: 0 },
  fundo: { tipo: 'nenhum', espessura: 6, recuo: 0 },
  raiz: { id: 'raiz' },
  ...extra,
});

const parametros: Parametro[] = [
  { id: 'corpo', nome: 'Chapa do corpo', tipo: 'chapa', escopo: 'tipo', padrao: 'mdf18' },
  { id: 'mat_porta', nome: 'Material da porta', tipo: 'material', escopo: 'tipo', padrao: 'mdf18' },
];

describe('chapa de produção x aparência (0.2.9)', () => {
  it('o material do corpo vira aparência e preserva a chapa `corpo` na compilação', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(definirMaterialDoCorpo(f, 'comp_carvalho')).toBeNull();
    const lat = compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')!;
    expect(lat.material).toBe('comp_carvalho');
    expect(lat.chapa).toBe('corpo');
    expect(chapaDaPeca(lat, f.parametros)).toBe('corpo');
    expect(aparenciaDaPeca(lat)).toBe('comp_carvalho');
  });

  it('a aparência por peça preserva a chapa do corpo', () => {
    const f = criarFamiliaCaixaria();
    expect(definirMaterialDoCorpo(f, 'comp_carvalho')).toBeNull();
    expect(definirMaterialDaPeca(f, 'cx_latD', 'comp_freijo')).toBeNull();
    const lat = compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latD')!;
    expect(lat.material).toBe('comp_freijo');
    expect(lat.chapa).toBe('corpo');
    expect(compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')!.material).toBe('comp_carvalho');
  });

  it('a chapa de produção muda sem tocar na aparência', () => {
    const f = criarFamiliaCaixaria();
    expect(definirMaterialDoCorpo(f, 'comp_carvalho')).toBeNull();
    expect(definirChapaDaPeca(f, 'cx_latE', 'mdf25')).toBeNull();
    const lat = compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')!;
    expect(lat.chapa).toBe('mdf25');
    expect(lat.material).toBe('comp_carvalho');
  });
});

describe('materiais por função e por face (0.2.9)', () => {
  it('função da peça: frente, tampo, fundo, interno e externo', () => {
    expect(funcaoDaPeca({ id: 'cx_porta_1', papel: 'porta' })).toBe('frente');
    expect(funcaoDaPeca({ id: 'cx_frente_gaveta', papel: 'frente_gaveta' })).toBe('frente');
    expect(funcaoDaPeca({ id: 'cx_tampo', papel: 'tampo' })).toBe('tampo');
    expect(funcaoDaPeca({ id: 'cx_fundo', papel: 'fundo' })).toBe('fundo');
    expect(funcaoDaPeca({ id: 'cx_prat_a', papel: 'prateleira' })).toBe('interno');
    expect(funcaoDaPeca({ id: 'cx_gav_latE_a', papel: 'lateral' })).toBe('interno');
    expect(funcaoDaPeca({ id: 'cx_latE', papel: 'lateral' })).toBe('externo');
  });

  it('a função aplica no móvel inteiro e a peça individual vence; a chapa continua preservada', () => {
    const pecas = [
      peca({ id: 'cx_latE', material: 'corpo' }),
      peca({ id: 'cx_prat_a', papel: 'prateleira', material: 'corpo' }),
      peca({ id: 'cx_gav_latE_a', material: 'corpo' }),
      peca({ id: 'cx_porta_1', papel: 'porta', material: 'mat_porta' }),
      peca({ id: 'cx_fundo', papel: 'fundo', material: 'mat_fundo' }),
      peca({ id: 'cx_tampo', papel: 'tampo', material: 'mat_tampo' }),
    ];
    const mapa = cx({ materiaisPorFuncao: { interno: 'comp_branco', frente: 'comp_nogueira' } });
    const saida = aplicarAcabamentosDePecas(pecas, mapa, parametros);
    const porId = (id: string): Peca => saida.find((p) => p.id === id)!;
    expect(porId('cx_latE').material).toBe('corpo');
    expect(porId('cx_prat_a').material).toBe('comp_branco');
    expect(porId('cx_prat_a').chapa).toBe('corpo');
    expect(porId('cx_gav_latE_a').material).toBe('comp_branco');
    expect(porId('cx_gav_latE_a').chapa).toBe('corpo');
    expect(porId('cx_porta_1').material).toBe('comp_nogueira');
    expect(porId('cx_fundo').material).toBe('mat_fundo');
    expect(porId('cx_tampo').material).toBe('mat_tampo');

    const comPeca = cx({
      materiaisPorFuncao: { interno: 'comp_branco' },
      acabamentos: { cx_prat_a: { material: 'comp_freijo' } },
    });
    expect(aplicarAcabamentosDePecas(pecas, comPeca, parametros).find((p) => p.id === 'cx_prat_a')!.material).toBe('comp_freijo');
  });

  it('com material do corpo, a caixa da gaveta (inclusive o fundo) e a prateleira seguem o corpo', () => {
    const pecas = [
      peca({ id: 'cx_gav_latE_a', material: 'corpo' }),
      peca({ id: 'cx_gav_fundo_a', papel: 'fundo', material: 'mat_fundo' }),
      peca({ id: 'cx_prat_a', papel: 'prateleira', material: 'corpo' }),
      peca({ id: 'cx_latE', material: 'corpo' }),
    ];
    const saida = aplicarAcabamentosDePecas(pecas, cx({ materialCorpo: 'comp_branco' }), parametros);
    expect(saida.map((p) => p.material)).toEqual(['comp_branco', 'comp_branco', 'comp_branco', 'comp_branco']);
    expect(saida.find((p) => p.id === 'cx_gav_latE_a')!.chapa).toBe('corpo');
    expect(saida.find((p) => p.id === 'cx_gav_fundo_a')!.chapa).toBeUndefined();
  });

  it('define a função numa família e sobrevive à sincronização', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVao(f, f.caixaria!.raiz.id, 'z', 'proporcional', 0.5)).toBeNull();
    expect(definirMaterialDaFuncao(f, 'interno', 'comp_branco')).toBeNull();
    expect(f.caixaria?.materiaisPorFuncao?.interno).toBe('comp_branco');
    const prat = compilarCaixaria(f).pecas.find((p) => p.papel === 'prateleira')!;
    expect(prat.material).toBe('comp_branco');
    expect(prat.chapa).toBe('corpo');
    expect(definirMaterialDaFuncao(f, 'interno', undefined)).toBeNull();
    expect(f.caixaria?.materiaisPorFuncao).toBeUndefined();
  });

  it('define a face e o giro do veio por peça, sobrevivendo à sincronização', () => {
    const f = criarFamiliaCaixaria();
    expect(definirMaterialDaFace(f, 'cx_latE', 'frente', 'comp_freijo')).toBeNull();
    expect(definirGiroDaFace(f, 'cx_latE', 'frente', 90)).toBeNull();
    const lat = compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')!;
    expect(lat.faces?.frente).toEqual({ material: 'comp_freijo', giro: 90 });
    expect(definirMaterialDaFace(f, 'cx_latE', 'frente', undefined)).toBeNull();
    expect(compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')!.faces?.frente).toEqual({ giro: 90 });
    expect(definirGiroDaFace(f, 'cx_latE', 'frente', undefined)).toBeNull();
    expect(compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')!.faces).toBeUndefined();
  });
});
