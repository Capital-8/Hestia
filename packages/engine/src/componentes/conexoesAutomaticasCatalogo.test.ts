import { describe, expect, it } from 'vitest';
import { avaliarDerivacao, avaliarEncontro } from './conexoesAutomaticas.ts';
import { tipoDaFamiliaDeTubo } from './tiposTubulacao.ts';

/* Encontro/derivação com o catálogo da série (ficha catálogo): o aviso do motor passa a nomear a peça que faltou. */

const regras = tipoDaFamiliaDeTubo('fam_pvc_esgoto_tubo_corte')!.regras;
const tr = (a: [number, number, number], b: [number, number, number], dn: number) => ({ a, b, dn });

describe('avaliarDerivacao com catálogo', () => {
  it('tê DN 250 fora da série: null, motivo estruturado e código próprio', () => {
    const r = avaliarDerivacao(tr([0, 0, 0], [4, 0, 0], 250), [2, 0, 0], tr([2, 0, 0], [2, 3, 0], 250), 'a', regras);
    expect(r.conexao).toBeNull();
    expect(r.codigo).toBe('peca_fora_do_catalogo');
    expect(r.motivoPeca).toMatchObject({ codigo: 'bitola_fora_da_serie', peca: 'te', dn: 250 });
    expect(r.aviso).toContain('tê DN 250');
  });

  it('tê DN 100 com ramal DN 50: conexão mantida e combinação disponível', () => {
    const r = avaliarDerivacao(tr([0, 0, 0], [4, 0, 0], 100), [2, 0, 0], tr([2, 0, 0], [2, 3, 0], 50), 'a', regras);
    expect(r.conexao?.tipo).toBe('te');
    expect(r.composicao?.map((p) => p.peca)).toEqual(['te', 'reducao']);
  });
});

describe('avaliarEncontro com catálogo', () => {
  it('joelho DN 250 fora da série: motivo com a peça, sem conexão', () => {
    const r = avaliarEncontro(tr([0, 0, 0], [1, 0, 0], 250), 'b', tr([1, 0, 0], [1, 2, 0], 250), 'a', regras);
    expect(r.conexao).toBeNull();
    expect(r.motivoPeca).toMatchObject({ peca: 'curva90', dn: 250 });
  });

  it('redução vendida continua sem aviso', () => {
    const r = avaliarEncontro(tr([0, 0, 0], [1, 0, 0], 100), 'b', tr([1, 0, 0], [3, 0, 0], 50), 'a', regras);
    expect(r.conexao?.tipo).toBe('reducao');
    expect(r.aviso).toBeNull();
    expect(r.motivoPeca).toBeUndefined();
  });
});
