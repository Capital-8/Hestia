import { describe, expect, it } from 'vitest';
import { comprimentoBarraDoTipo, cortesDoTrecho, dividirEmBarras, empacotarBarras, escolherEmenda, tipoDaFamiliaDeTubo, TIPOS_TUBULACAO } from './index.ts';

/* Ficha F6b: contas puras de barra e emenda. */

const tipoLuva = { regras: { luva: 'fam_luva' } };
const tipoSemLuva = { regras: { luva: '' } };

describe('comprimento da barra do tipo', () => {
  it('sem dado do tipo vale o máximo de L da família', () => {
    expect(comprimentoBarraDoTipo(tipoLuva, 100, 6000)).toBe(6000);
  });
  it('sem dado e sem máximo vale o valor provisório de 6000 mm', () => {
    expect(comprimentoBarraDoTipo(tipoLuva, 100)).toBe(6000);
  });
  it('o padrão do tipo vence o máximo da família', () => {
    expect(comprimentoBarraDoTipo({ ...tipoLuva, comprimentoBarra: { padrao: 3000 } }, 100, 6000)).toBe(3000);
  });
  it('o valor por bitola vence o padrão', () => {
    expect(comprimentoBarraDoTipo({ ...tipoLuva, comprimentoBarra: { padrao: 3000, porBitola: { 50: 6000 } } }, 50)).toBe(6000);
    expect(comprimentoBarraDoTipo({ ...tipoLuva, comprimentoBarra: { padrao: 3000, porBitola: { 50: 6000 } } }, 75)).toBe(3000);
  });
  it('corrugado em rolo e família sem tipo não têm barra', () => {
    expect(comprimentoBarraDoTipo({ ...tipoLuva, semConexoes: true }, 20)).toBeNull();
    expect(comprimentoBarraDoTipo(undefined, 20)).toBeNull();
    expect(comprimentoBarraDoTipo(tipoDaFamiliaDeTubo('fam_tigre_tigreflex_amarelo'), 20, 6000)).toBeNull();
  });
  it('os tipos da biblioteca não trazem dado fixo: derivam do máximo da família', () => {
    for (const t of TIPOS_TUBULACAO) expect(t.comprimentoBarra).toBeUndefined();
  });
});

describe('escolha da emenda', () => {
  it('tubo com bolsa numa ponta: bolsa direta', () => {
    expect(escolherEmenda(tipoLuva, true)).toEqual({ ok: true, emenda: 'bolsa_direta' });
  });
  it('tubo liso nas duas pontas: luva', () => {
    expect(escolherEmenda(tipoLuva, false)).toEqual({ ok: true, emenda: 'luva' });
  });
  it('o tipo pode escolher luva mesmo com bolsa e bolsa direta mesmo sem ela', () => {
    expect(escolherEmenda({ ...tipoLuva, emendaDeBarra: 'luva' }, true)).toEqual({ ok: true, emenda: 'luva' });
    expect(escolherEmenda({ ...tipoLuva, emendaDeBarra: 'bolsa_direta' }, false)).toEqual({ ok: true, emenda: 'bolsa_direta' });
  });
  it('união sem a peça no tipo cai em luva com aviso', () => {
    const r = escolherEmenda({ ...tipoLuva, emendaDeBarra: 'uniao' }, false);
    expect(r.ok && r.emenda).toBe('luva');
    expect(r.ok && r.aviso).toMatch(/não tem união/);
  });
  it('sem luva e sem bolsa não há emenda possível', () => {
    const r = escolherEmenda(tipoSemLuva, false);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.motivo).toMatch(/não há emenda possível/);
  });
});

describe('divisão em barras', () => {
  it('10 m com barra de 6 m: 6 m + 4 m', () => {
    expect(cortesDoTrecho(10, 0, 0, 6, 0.05)).toEqual([6, 4]);
  });
  it('13 m: 6 + 6 + 1 (o resto de 1 m passa do mínimo)', () => {
    const c = cortesDoTrecho(13, 0, 0, 6, 0.05) as number[];
    expect(c).toHaveLength(3);
    expect(c[2]).toBeCloseTo(1, 9);
  });
  it('resto menor que o mínimo útil redistribui nas duas últimas barras', () => {
    const c = cortesDoTrecho(12.02, 0, 0, 6, 0.05) as number[];
    expect(c).toHaveLength(3);
    expect(c[0]).toBe(6);
    expect(c[1]).toBeCloseTo(3.01, 9);
    expect(c[2]).toBeCloseTo(3.01, 9);
  });
  it('trecho que cabe numa barra não divide', () => {
    expect(cortesDoTrecho(5.5, 0, 0, 6, 0.05)).toBeNull();
    expect(cortesDoTrecho(6.2, 0.2, 0, 6, 0.05)).toBeNull();
  });
  it('cada luva consome tubo: a soma dos cortes é o eixo menos recuos e emendas', () => {
    const c = cortesDoTrecho(10, 0.1, 0.02, 6, 0.05) as number[];
    expect(c.reduce((s, v) => s + v, 0)).toBeCloseTo(10 - 0.1 - 0.02, 9);
  });
  it('dividirEmBarras com uma barra devolve o total', () => {
    expect(dividirEmBarras({ util: 3, n: 1, capacidade: 6, minimo: 0.05 })).toEqual([3]);
  });
});

describe('empacotamento (quantitativo)', () => {
  it('6 m + 4 m em barras de 6 m: 2 barras, sobra de 2 m', () => {
    const r = empacotarBarras([6, 4], 6);
    expect(r.barras).toBe(2);
    expect(r.sobra).toBeCloseTo(2, 9);
  });
  it('cortes pequenos se juntam na mesma barra', () => {
    expect(empacotarBarras([3, 2, 1], 6)).toMatchObject({ barras: 1, sobra: 0 });
  });
});
