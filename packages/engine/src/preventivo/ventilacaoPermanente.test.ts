import { familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { comComponentes, componenteDeTeste, salaIsolada } from './fixturePreventivo.ts';
import { FAMILIA_VENTILACAO_PERMANENTE, verificarVentilacaoPermanente } from './ventilacaoPermanente.ts';

/* 0.3.0: ventilação permanente por ambiente com aparelho ou botijão a gás. Áreas literais em cm². */

const VENT = FAMILIA_VENTILACAO_PERMANENTE;
const FOG = 'fam_fogao';
const ABRIGO = 'fam_inc_abrigo_gas';
const familiaDe = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};
const familias = () => [familiaDe(VENT), familiaDe(FOG), familiaDe(ABRIGO), familiaDe('fam_ralo')];
const comNotas = (p: Project, notas: Record<string, number>): Project => ({
  ...p,
  notasProjeto: Object.fromEntries(Object.entries(notas).map(([k, valor]) => [k, { valor }])),
});

const ventilacao = (id: string, x: number, y: number, tipo: 'par' | 'unica' = 'par', values?: Component['values']) => ({
  ...componenteDeTeste(id, VENT, x, y, values),
  typeId: tipo,
});

describe('ventilação permanente (0.3.0)', () => {
  it('ambiente com aparelho a gás e sem abertura: área 0 contra mínimo 100 cm²', () => {
    const s = salaIsolada(6, 6, familias());
    const p = comComponentes(s, [componenteDeTeste('fog', FOG, 2, 2)]);
    const aviso = verificarVentilacaoPermanente(p, 'lv_0').find((a) => a.codigo === 'ventilacao_area_insuficiente');
    expect(aviso).toMatchObject({ valor: 0, limite: 100, ambientes: ['sala'] });
  });

  it('abertura única 100 × 100 dá 100 cm² e atende o mínimo padrão; com a nota em 150 avisa', () => {
    const s = salaIsolada(6, 6, familias());
    const p = comComponentes(s, [componenteDeTeste('fog', FOG, 2, 2), ventilacao('v1', 1, 1, 'unica')]);
    expect(verificarVentilacaoPermanente(p, 'lv_0')).toEqual([]);
    const aviso = verificarVentilacaoPermanente(comNotas(p, { 'incendio.ventilacao.areaMinima': 150 }), 'lv_0').find((a) => a.codigo === 'ventilacao_area_insuficiente');
    expect(aviso).toMatchObject({ valor: 100, limite: 150, ambientes: ['sala'] });
  });

  it('par 100 × 100 dá 200 cm²; com a nota em 250 avisa com valor 200', () => {
    const s = salaIsolada(6, 6, familias());
    const p = comComponentes(s, [componenteDeTeste('fog', FOG, 2, 2), ventilacao('v1', 1, 1, 'par')]);
    expect(verificarVentilacaoPermanente(comNotas(p, { 'incendio.ventilacao.areaMinima': 200 }), 'lv_0')).toEqual([]);
    const aviso = verificarVentilacaoPermanente(comNotas(p, { 'incendio.ventilacao.areaMinima': 250 }), 'lv_0').find((a) => a.codigo === 'ventilacao_area_insuficiente');
    expect(aviso).toMatchObject({ valor: 200, limite: 250, ambientes: ['sala'] });
  });

  it('medidas editáveis na instância recalculam a área livre (única 200 × 150 = 300 cm²)', () => {
    const s = salaIsolada(6, 6, familias());
    const p = comComponentes(s, [componenteDeTeste('fog', FOG, 2, 2), ventilacao('v1', 1, 1, 'unica', { L: 200, A: 150 })]);
    expect(verificarVentilacaoPermanente(comNotas(p, { 'incendio.ventilacao.areaMinima': 300 }), 'lv_0')).toEqual([]);
    const aviso = verificarVentilacaoPermanente(comNotas(p, { 'incendio.ventilacao.areaMinima': 350 }), 'lv_0').find((a) => a.codigo === 'ventilacao_area_insuficiente');
    expect(aviso).toMatchObject({ valor: 300, limite: 350 });
  });

  it('duas aberturas únicas no mesmo ambiente somam a área (100 + 100 = 200 cm²)', () => {
    const s = salaIsolada(6, 6, familias());
    const p = comComponentes(s, [componenteDeTeste('fog', FOG, 2, 2), ventilacao('v1', 1, 1, 'unica'), ventilacao('v2', 1, 1, 'unica')]);
    expect(verificarVentilacaoPermanente(comNotas(p, { 'incendio.ventilacao.areaMinima': 200 }), 'lv_0')).toEqual([]);
  });

  it('abrigo de gás (botijão) também exige ventilação no ambiente; ambiente sem gás não gera aviso', () => {
    const s = salaIsolada(6, 6, familias());
    const comAbrigo = comComponentes(s, [componenteDeTeste('ab', ABRIGO, 2, 2)]);
    expect(verificarVentilacaoPermanente(comAbrigo, 'lv_0').map((a) => a.codigo)).toEqual(['ventilacao_area_insuficiente']);
    const semGas = comComponentes(salaIsolada(6, 6, familias()), [componenteDeTeste('r1', 'fam_ralo', 2, 2)]);
    expect(verificarVentilacaoPermanente(semGas, 'lv_0')).toEqual([]);
  });

  it('não lança em nível inexistente', () => {
    const p = salaIsolada(6, 6, familias()).project;
    expect(() => verificarVentilacaoPermanente(p, 'nao_existe')).not.toThrow();
    expect(verificarVentilacaoPermanente(p, 'nao_existe')).toEqual([]);
  });
});
