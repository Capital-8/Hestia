import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeLevel, makeSlab, makeWall, ProjectStore, type Project } from '@hestia/model';
import {
  nivelDaCota,
  nivelDaSuperficie,
  nivelVizinho,
  pontoNoPlanoDeTrabalho,
  registrarNoPlano,
  resolverPlanoTrabalho,
  rotuloDoPlano,
  segmentosDaGrade,
} from './planoTrabalho3d.ts';

function projeto(): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3.0 }) });
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pav. 3', elevation: 5.8 }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], heightOffset: 0 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_p2', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, height: 2.8 }) });
  return s.project;
}

const raioBaixo = (x: number, y: number) => ({ origem: [x, y, 10] as const, direcao: [0, 0, -1] as const });

describe('plano de trabalho 3D', () => {
  it('modo nível (padrão): plano horizontal na elevação do nível ativo', () => {
    const p = projeto();
    const pl = resolverPlanoTrabalho(p, { modo: 'nivel' }, 'lv_1', { raw: { x: 2, y: 2 }, ray3d: raioBaixo(2, 2) });
    expect(pl).toMatchObject({ modo: 'nivel', nivelId: 'lv_1', elevacao: 3 });
    expect(pl.ponto).toEqual([2, 2, 3]);
    expect(pl.normal).toEqual([0, 0, 1]);
  });

  it('modo outro nível: usa o nível escolhido; nível inexistente cai no ativo', () => {
    const p = projeto();
    const e = { raw: { x: 1, y: 1 }, ray3d: raioBaixo(1, 1) };
    expect(resolverPlanoTrabalho(p, { modo: 'outroNivel', nivelId: 'lv_2' }, 'lv_0', e)).toMatchObject({ nivelId: 'lv_2', elevacao: 5.8 });
    expect(resolverPlanoTrabalho(p, { modo: 'outroNivel', nivelId: 'nao_existe' }, 'lv_0', e).nivelId).toBe('lv_0');
    expect(nivelVizinho(p, 'lv_2', 1)).toBe('lv_0');
    expect(nivelVizinho(p, 'lv_0', -1)).toBe('lv_2');
  });

  it('modo face: laje do pavimento 2 com o nível 0 ativo vira nível do pavimento 2, z relativo 0 (nunca nível 0 com z = 3)', () => {
    const p = projeto();
    const ptr = { raw: { x: 4, y: 4 }, ray3d: raioBaixo(4, 4), superficies3d: [{ elementId: 'sl_p2', ponto: [4, 4, 3.0] as const, distancia: 7 }] };
    const pl = resolverPlanoTrabalho(p, { modo: 'face' }, 'lv_0', ptr);
    expect(pl).toMatchObject({ modo: 'face', nivelId: 'lv_1', elevacao: 3, elementoId: 'sl_p2' });
    expect(pl.normal).toEqual([0, 0, 1]);
    expect(registrarNoPlano(p, pl, [4, 4, 3.0])).toMatchObject({ levelId: 'lv_1', x: 4, y: 4 });
    expect(registrarNoPlano(p, pl, [4, 4, 3.0]).z).toBeCloseTo(0, 9);
    expect(registrarNoPlano(p, pl, [4, 4, 4.2]).z).toBeCloseTo(1.2, 9);
  });

  it('modo face em parede: plano vertical, normal voltada para o raio; ponto no plano pelo raio horizontal', () => {
    const p = projeto();
    const ray = { origem: [4, -5, 4.5] as const, direcao: [0, 1, 0] as const };
    const pl = resolverPlanoTrabalho(p, { modo: 'face' }, 'lv_0', { raw: { x: 4, y: -0.1 }, ray3d: ray, superficies3d: [{ elementId: 'w_p2', ponto: [4, -0.07, 4.5] as const, distancia: 4.9 }] });
    expect(pl.modo).toBe('face');
    expect(pl.nivelId).toBe('lv_1');
    expect(pl.face?.tipo).toBe('parede');
    expect(pl.normal[1]).toBe(-1); // olha para quem está do lado -y
    const q = pontoNoPlanoDeTrabalho(pl, { origem: [6, -5, 4], direcao: [0, 1, 0] });
    expect(q).not.toBeNull();
    expect(q![1]).toBeCloseTo(-0.07, 6);
    expect(q![2]).toBeCloseTo(4, 6);
  });

  it('modo face sem superfície sob o cursor cai no nível ativo e avisa (semFace)', () => {
    const p = projeto();
    const pl = resolverPlanoTrabalho(p, { modo: 'face' }, 'lv_1', { raw: { x: 1, y: 1 }, ray3d: raioBaixo(1, 1), superficies3d: [] });
    expect(pl).toMatchObject({ modo: 'nivel', semFace: true, nivelId: 'lv_1' });
  });

  it('superfícies bloqueadas/ocultas não definem a face', () => {
    const p = projeto();
    const ptr = { raw: { x: 4, y: 4 }, ray3d: raioBaixo(4, 4), superficies3d: [{ elementId: 'sl_p2', ponto: [4, 4, 3.0] as const, distancia: 7 }] };
    expect(resolverPlanoTrabalho(p, { modo: 'face' }, 'lv_0', ptr, () => false).semFace).toBe(true);
  });

  it('nível da superfície: laje pela cota; porta/janela pela parede hospedeira; cota solta pelo nível mais próximo', () => {
    const p = projeto();
    expect(nivelDaSuperficie(p, 'sl_p2', 3.0)).toBe('lv_1');
    expect(nivelDaSuperficie(p, 'w_p2', 4)).toBe('lv_1');
    expect(nivelDaSuperficie(p, 'nao', 0)).toBeNull();
    expect(nivelDaCota(p, 5.75)).toBe('lv_2');
    expect(nivelDaCota(p, 4.4)).toBe('lv_1');
  });

  it('rótulo traduzido nos 7 idiomas e grade ancorada em múltiplos do passo', () => {
    const p = projeto();
    const pl = resolverPlanoTrabalho(p, { modo: 'nivel' }, 'lv_1', { raw: { x: 2, y: 2 }, ray3d: raioBaixo(2, 2) });
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const r = rotuloDoPlano(p, pl, lang);
      expect(r).toContain('Pav. 2');
      expect(r).not.toContain('tl_plano');
    }
    const g = segmentosDaGrade(pl, [2.13, 2.07, 3], 0.5, 3, 'X');
    const todos = g.flatMap((s) => [s.a, s.b]);
    expect(todos.every((q) => Math.abs(q[2] - 3) < 1e-9)).toBe(true);
    expect(g.filter((s) => s.dashed)).toHaveLength(14);
    expect(g.find((s) => s.label)?.point).toEqual([2, 2, 3]);
  });
});
