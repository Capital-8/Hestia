import { casaDeTresComodos, comComponentes, componenteDeTeste, familiaExtintorTeste, familiaHidranteTeste, familiaPlacaTeste, salaIsolada } from '@hestia/engine';
import { makePlanView, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { previasDeCoberturaDaVista, previasDeDetectores, previasDeExtintores, previasDeHidrantes } from './coberturaPreventivo.ts';

/*
 * 0.3.0: cobertura desenhada na planta. Os mesmos itens de prévia vão para a tela, a prancha, o PDF e o DXF:
 * extintores e hidrantes por caminhamento, detectores em círculo de alcance e a área sem cobertura hachurada.
 */

const EXT = 'fam_inc_extintor_pqs';
const FUMACA = 'fam_inc_detector_fumaca';
const TEMPERATURA = 'fam_inc_detector_temperatura';

describe('prévias da cobertura do preventivo', () => {
  it('extintor: área sem cobertura sai hachurada (diagonal); a coberta não', () => {
    const p = comComponentes(casaDeTresComodos(), [componenteDeTeste('e1', EXT, 2.5, 3.5)]);
    const { previas } = previasDeExtintores(p, 'lv_0');
    const sem = previas.filter((x) => x.kind === 'polygon' && x.tone === 'uncovered');
    const com = previas.filter((x) => x.kind === 'polygon' && x.tone === 'covered');
    expect(sem.length).toBeGreaterThan(0);
    expect(sem.every((x) => x.kind === 'polygon' && x.hatch === 'diagonal')).toBe(true);
    expect(com.length).toBeGreaterThan(0);
    expect(com.every((x) => x.kind === 'polygon' && x.hatch === undefined)).toBe(true);
  });

  it('hidrante: área fora do alcance também sai hachurada; alcançada em azul', () => {
    const s = casaDeTresComodos({ familias: [familiaHidranteTeste('fam_inc_hidrante_abrigo')] });
    const p = comComponentes(s, [componenteDeTeste('h1', 'fam_inc_hidrante_abrigo', 2.5, 3.8)]);
    const { previas } = previasDeHidrantes(p, 'lv_0');
    expect(previas.some((x) => x.kind === 'polygon' && x.tone === 'uncovered' && x.hatch === 'diagonal')).toBe(true);
    expect(previas.some((x) => x.kind === 'polygon' && x.tone === 'reached' && x.hatch === undefined)).toBe(true);
  });

  it('detectores de fumaça e temperatura geram círculos de alcance com o raio das notas (4 m no padrão)', () => {
    const s = salaIsolada(10, 8, [familiaPlacaTeste(FUMACA), familiaPlacaTeste(TEMPERATURA)]);
    const p = comComponentes(s, [componenteDeTeste('d1', FUMACA, 2, 2), componenteDeTeste('d2', TEMPERATURA, 7, 4)]);
    const { previas } = previasDeDetectores(p, 'lv_0');
    expect(previas).toEqual([
      { kind: 'circle', center: { x: 2, y: 2 }, radius: 4, tone: 'detector' },
      { kind: 'circle', center: { x: 7, y: 4 }, radius: 4, tone: 'detector' },
    ]);
  });

  it('a cobertura é por vista: planta adicional com extintores+detectores, planta padrão desligada', () => {
    const s = salaIsolada(10, 8, [familiaExtintorTeste(EXT), familiaPlacaTeste(FUMACA)]);
    const p = comComponentes(s, [componenteDeTeste('e1', EXT, 2, 2), componenteDeTeste('d1', FUMACA, 5, 4)]);
    const pv = makePlanView({ id: 'pv_prev', levelId: 'lv_0', name: 'Preventivo', discipline: 'preventivo' });
    const comVista: Project = {
      ...p,
      planViews: [{ ...pv, coberturaPreventiva: { extintores: true, detectores: true } }],
    };
    const daVista = previasDeCoberturaDaVista(comVista, 'lv_0', 'pv_prev');
    expect(daVista.previas.some((x) => x.kind === 'polygon')).toBe(true);
    expect(daVista.previas.some((x) => x.kind === 'circle' && x.tone === 'detector')).toBe(true);
    expect(previasDeCoberturaDaVista(comVista, 'lv_0').previas).toEqual([]);
    // Outra planta do mesmo nível não herda a cobertura da vista do preventivo.
    expect(previasDeCoberturaDaVista(comVista, 'lv_0', 'pv_outra').previas).toEqual([]);
  });

  it('a planta padrão do nível também guarda a própria cobertura', () => {
    const s = salaIsolada(10, 8, [familiaPlacaTeste(FUMACA)]);
    const p = comComponentes(s, [componenteDeTeste('d1', FUMACA, 5, 4)]);
    const comNivel: Project = { ...p, levels: p.levels.map((l) => (l.id === 'lv_0' ? { ...l, coberturaPreventiva: { detectores: true } } : l)) };
    const r = previasDeCoberturaDaVista(comNivel, 'lv_0');
    expect(r.previas).toHaveLength(1);
    expect(r.previas[0]).toMatchObject({ kind: 'circle', radius: 4, tone: 'detector' });
  });

  it('nível sem ambientes/detectores não lança e devolve vazio', () => {
    expect(previasDeCoberturaDaVista(casaDeTresComodos().project, 'nao_existe').previas).toEqual([]);
    expect(previasDeDetectores(casaDeTresComodos().project, 'lv_0').previas).toEqual([]);
  });
});
