import { describe, expect, it } from 'vitest';
import {
  alterarEstruturaCaixaria,
  criarFamiliaCaixaria,
  definirTampoCaixaria,
  definirTamponamentosCaixaria,
  desvincularPecaCaixaria,
  dividirVao,
  dividirVaoEmIguais,
  preencherVao,
  removerPecaCaixaria,
} from './index.ts';
import type { Familia } from './tipos.ts';

const ids = (f: Familia, prefixo: string): string[] => f.pecas.filter((p) => p.id.startsWith(prefixo)).map((p) => p.id);
const TAMPO = { espessura: 25, avancoFrente: 0, avancoEsq: 0, avancoDir: 0, avancoFundo: 0 };

describe('removerPecaCaixaria (A2)', () => {
  it('porta removida não volta depois de dividir, trocar estrutura ou definir tampo', () => {
    const f = criarFamiliaCaixaria();
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' })).toBeNull();
    // giro_2 = 2 folhas: cx_porta_raiz_1 e cx_porta_raiz_2
    expect(ids(f, 'cx_porta')).toEqual(['cx_porta_raiz_1', 'cx_porta_raiz_2']);
    expect(removerPecaCaixaria(f, 'cx_porta_raiz_1')).toBeNull();
    expect(f.caixaria!.raiz.preenchimento).toBeUndefined();
    expect(ids(f, 'cx_porta')).toEqual([]);
    expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
    expect(ids(f, 'cx_porta')).toEqual([]);
    expect(dividirVaoEmIguais(f, 'v1', 'x', 2)).toBeNull();
    expect(alterarEstruturaCaixaria(f, { estrutura: 'aberta' })).toBeNull();
    expect(definirTampoCaixaria(f, TAMPO)).toBeNull();
    expect(ids(f, 'cx_porta')).toEqual([]);
  });

  it('prateleira única: remove o item, a divisão e os filhos', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
    expect(f.caixaria!.raiz.divisao!.itens).toHaveLength(1);
    expect(f.caixaria!.raiz.filhos).toHaveLength(2);
    expect(ids(f, 'cx_prat_')).toEqual(['cx_prat_d1']);
    expect(removerPecaCaixaria(f, 'cx_prat_d1')).toBeNull();
    expect(f.caixaria!.raiz.divisao).toBeUndefined();
    expect(f.caixaria!.raiz.filhos).toBeUndefined();
    expect(ids(f, 'cx_prat_')).toEqual([]);
  });

  it('fusão herda o preenchimento do primeiro sub-vão que tiver (esquerdo/inferior primeiro)', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 3)).toBeNull();
    const raiz = f.caixaria!.raiz;
    expect(raiz.divisao!.itens).toHaveLength(2);
    expect(raiz.filhos).toHaveLength(3);
    expect(preencherVao(f, raiz.filhos![1]!.id, { tipo: 'gavetas', quantidade: 2, montagem: 'sobreposta' })).toBeNull();
    // remove o item 1 (d1): funde filhos 0 e 1; o 0 não tinha, herda as gavetas do 1
    expect(removerPecaCaixaria(f, 'cx_prat_d1')).toBeNull();
    expect(raiz.divisao!.itens).toHaveLength(1);
    expect(raiz.filhos).toHaveLength(2);
    expect(raiz.filhos![0]!.preenchimento?.tipo).toBe('gavetas');
    expect(ids(f, 'cx_prat_')).toEqual(['cx_prat_d2']);
  });

  it('com o esquerdo preenchido, o esquerdo vence; sem itens o pai herda o preenchimento do fundido', () => {
    const f = criarFamiliaCaixaria();
    expect(dividirVao(f, 'raiz', 'x', 'proporcional', 0.5)).toBeNull();
    const [e, d] = f.caixaria!.raiz.filhos!;
    expect(preencherVao(f, e!.id, { tipo: 'cabideiro' })).toBeNull();
    expect(preencherVao(f, d!.id, { tipo: 'sapateira', quantidade: 3 })).toBeNull();
    expect(removerPecaCaixaria(f, 'cx_div_d1')).toBeNull();
    expect(f.caixaria!.raiz.divisao).toBeUndefined();
    expect(f.caixaria!.raiz.preenchimento?.tipo).toBe('cabideiro');
  });

  it('estrutura do módulo é recusada sem mudar nada', () => {
    const f = criarFamiliaCaixaria();
    const antes = JSON.stringify(f);
    for (const id of ['cx_latE', 'cx_latD', 'cx_base', 'cx_topo']) {
      expect(removerPecaCaixaria(f, id)).toBe('é a estrutura do módulo: não dá para apagar; altere as medidas do móvel');
    }
    expect(JSON.stringify(f)).toBe(antes);
  });

  it('tampo, tamponamento, rodapé e fundo', () => {
    const f = criarFamiliaCaixaria();
    expect(definirTampoCaixaria(f, TAMPO)).toBeNull();
    expect(ids(f, 'cx_tampo')).toEqual(['cx_tampo']);
    expect(removerPecaCaixaria(f, 'cx_tampo')).toBeNull();
    expect(ids(f, 'cx_tampo')).toEqual([]);
    expect(f.caixaria!.tampo).toBeUndefined();

    expect(definirTamponamentosCaixaria(f, { esquerda: true, direita: true })).toBeNull();
    expect(removerPecaCaixaria(f, 'cx_tamp_esq')).toBeNull();
    expect(ids(f, 'cx_tamp_')).toEqual(['cx_tamp_dir']);

    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'recuado', altura: 100, recuo: 50 } })).toBeNull();
    expect(ids(f, 'cx_rodape')).toEqual(['cx_rodape']);
    expect(removerPecaCaixaria(f, 'cx_rodape')).toBeNull();
    expect(f.caixaria!.rodape.tipo).toBe('nenhum');
    expect(ids(f, 'cx_rodape')).toEqual([]);

    expect(ids(f, 'cx_fundo')).toEqual(['cx_fundo']);
    expect(removerPecaCaixaria(f, 'cx_fundo')).toBeNull();
    expect(f.caixaria!.fundo.tipo).toBe('nenhum');
    expect(ids(f, 'cx_fundo')).toEqual([]);
  });

  it('peça fora da caixaria devolve null sem mexer; cx_ desconhecida dá erro; desvinculada usa exclusão simples', () => {
    const f = criarFamiliaCaixaria();
    const antes = JSON.stringify(f);
    expect(removerPecaCaixaria(f, 'qualquer')).toBeNull();
    expect(removerPecaCaixaria(f, 'cx_zzz')).toBe('peça “cx_zzz” não é gerada pela caixaria');
    expect(JSON.stringify(f)).toBe(antes);

    expect(definirTampoCaixaria(f, TAMPO)).toBeNull();
    desvincularPecaCaixaria(f, 'cx_tampo');
    expect(removerPecaCaixaria(f, 'cx_tampo')).toBeNull();
    expect(ids(f, 'cx_tampo')).toEqual([]);
    expect(f.caixaria!.pecasDesvinculadas).toBeUndefined();
    expect(f.caixaria!.tampo).toBeDefined();

    const semCaixaria = { ...criarFamiliaCaixaria() } as Familia;
    delete semCaixaria.caixaria;
    expect(removerPecaCaixaria(semCaixaria, 'cx_porta_raiz_1')).toBeNull();
  });
});
