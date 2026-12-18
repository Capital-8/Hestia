import type { Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { coberturaDeDetectores } from './sprinklersDetectores.ts';
import { comComponentes, componenteDeTeste, familiaPlacaTeste, salaIsolada } from './fixturePreventivo.ts';

/* 0.3.0: alcance dos detectores (fumaça e temperatura) usa os mesmos pontos e notas da conferência. */

const FUMACA = 'fam_inc_detector_fumaca';
const TEMPERATURA = 'fam_inc_detector_temperatura';
const sala = () => salaIsolada(10, 8, [familiaPlacaTeste(FUMACA), familiaPlacaTeste(TEMPERATURA)]);
const comNotas = (p: Project, n: Record<string, number>): Project => ({ ...p, notasProjeto: Object.fromEntries(Object.entries(n).map(([k, valor]) => [k, { valor }])) });

describe('coberturaDeDetectores', () => {
  it('sem detector: nenhum círculo e não lança', () => {
    expect(coberturaDeDetectores(sala().project, 'lv_0')).toEqual({ raioMm: 4000, detectores: [], total: 0 });
    expect(() => coberturaDeDetectores(sala().project, 'nao_existe')).not.toThrow();
  });

  it('fumaça e temperatura geram círculos no ponto de cada detector com raio padrão de 4000 mm', () => {
    const p = comComponentes(sala(), [
      componenteDeTeste('d1', FUMACA, 2, 2),
      componenteDeTeste('d2', TEMPERATURA, 7, 5),
    ]);
    const c = coberturaDeDetectores(p, 'lv_0');
    // Padrão: espaçamento 8000 / 2 = 4000 e afastamento da parede 4000 → menor = 4000 mm.
    expect(c.raioMm).toBe(4000);
    expect(c.total).toBe(2);
    expect(c.detectores.map((d) => [d.elementId, d.familiaId, d.x, d.y, d.raioMm])).toEqual([
      ['d1', FUMACA, 2, 2, 4000],
      ['d2', TEMPERATURA, 7, 5, 4000],
    ]);
  });

  it('as notas mudam o raio: espaçamento 6000 dá 3000; afastamento 3000 limita o círculo', () => {
    const base = comComponentes(sala(), [componenteDeTeste('d1', FUMACA, 5, 4)]);
    expect(coberturaDeDetectores(comNotas(base, { 'incendio.detector.espacamento': 6000 }), 'lv_0').raioMm).toBe(3000);
    expect(coberturaDeDetectores(comNotas(base, { 'incendio.detector.afastamentoParede': 3000 }), 'lv_0').raioMm).toBe(3000);
    expect(coberturaDeDetectores(comNotas(base, { 'incendio.detector.espacamento': 10000 }), 'lv_0').raioMm).toBe(4000);
    expect(coberturaDeDetectores(comNotas(base, { 'incendio.detector.espacamento': 7000, 'incendio.detector.afastamentoParede': 5000 }), 'lv_0').raioMm).toBe(3500);
  });
});
