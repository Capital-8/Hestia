import { describe, expect, it } from 'vitest';
import { resolverNo, type EntradaNo, type SolucaoNo } from './resolvedorNo.ts';
import { TIPOS_TUBULACAO } from './tiposTubulacao.ts';

/* Resolvedor de nó casado com o catálogo da série (ficha catálogo): peça inexistente na bitola vira motivo estruturado. */

const esgoto = TIPOS_TUBULACAO.find((t) => t.id === 'pvc_esgoto')!;

const ok = (s: SolucaoNo) => {
  if (s.status !== 'ok') throw new Error(`esperava ok, veio ${s.status}`);
  return s;
};
const falha = (s: SolucaoNo) => {
  if (s.status !== 'sem_solucao') throw new Error(`esperava sem_solucao, veio ${s.status}`);
  return s;
};

const encontro = (dnA: number, dnB: number, interno = 90): EntradaNo => ({
  tipo: esgoto,
  no: { tipo: 'encontro', trechos: [{ direcao: [1, 0, 0], dn: dnA }, { direcao: [Math.cos((interno * Math.PI) / 180), Math.sin((interno * Math.PI) / 180), 0], dn: dnB }] },
});
const derivacao = (dn: number, dnRamal: number): EntradaNo => ({
  tipo: esgoto,
  no: { tipo: 'derivacao', principal: { rumoA: [1, 0, 0], rumoB: [-1, 0, 0], dn }, ramal: { direcao: [0, 1, 0], dn: dnRamal } },
});

describe('resolverNo com catálogo', () => {
  it('joelho DN 250 que a série não vende: peca_fora_do_catalogo, com a peça no motivo', () => {
    const s = falha(resolverNo(encontro(250, 250)));
    expect(s.codigo).toBe('peca_fora_do_catalogo');
    expect(s.motivoPeca).toMatchObject({ codigo: 'bitola_fora_da_serie', peca: 'curva90', dn: 250 });
    expect(s.motivo).toContain('joelho ou curva de 90° DN 250');
  });

  it('tê DN 250 que a série não vende: motivo nomeia o tê', () => {
    const s = falha(resolverNo(derivacao(250, 250)));
    expect(s.codigo).toBe('peca_fora_do_catalogo');
    expect(s.motivoPeca).toMatchObject({ peca: 'te', dn: 250 });
  });

  it('tê DN 100 com ramal DN 50: ok com a combinação tê + redução', () => {
    const s = ok(resolverNo(derivacao(100, 50)));
    expect(s.conexao).toMatchObject({ tipo: 'te', diametros: [100, 100, 50] });
    expect(s.composicao).toEqual([
      { peca: 'te', dn: 100 },
      { peca: 'reducao', dn: 100, dn2: 50 },
    ]);
    expect(s.motivoComposicao).toContain('tê DN 100 + redução DN 100 x 50');
  });

  it('peça vendida continua ok, sem composição', () => {
    const s = ok(resolverNo(encontro(100, 100, 180)));
    expect(s.conexao.tipo).toBe('luva');
    expect(s.composicao).toBeUndefined();
    expect(ok(resolverNo(encontro(100, 75, 180))).conexao.tipo).toBe('reducao');
  });
});
