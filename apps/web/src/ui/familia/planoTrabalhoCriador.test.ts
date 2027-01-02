import { describe, expect, it } from 'vitest';
import { definirModoPlanoCriador, desenhoDoPlanoCriador, fixarFacePlanoCriador, planoDoCriador, pontoNoPlanoDoCriador, usePlanoCriador } from './planoTrabalhoCriador.ts';

/* Plano de trabalho do criador: o arrasto livre do editor de malha anda no plano escolhido, não no plano da tela. */

describe('plano de trabalho do criador', () => {
  it('tela (padrão) não tem plano: o editor segue no plano da tela', () => {
    expect(usePlanoCriador.getState().modo).toBe('vista');
    expect(planoDoCriador('vista', [0, 0, 0], [0, 1, 0], null)).toBeNull();
  });

  it('chão, frente e lado passam pela seleção com a normal do eixo', () => {
    expect(planoDoCriador('chao', [0.1, 0.2, 0.45], [0, 1, 0], null)).toEqual({ ponto: [0.1, 0.2, 0.45], normal: [0, 0, 1] });
    expect(planoDoCriador('frente', [0, 0, 0], [0, 1, 0], null)?.normal).toEqual([0, 1, 0]);
    expect(planoDoCriador('lado', [0, 0, 0], [0, 1, 0], null)?.normal).toEqual([1, 0, 0]);
  });

  it('em pé fica de frente para a câmera; face usa a normal fixada (sem face fixada, nenhum plano)', () => {
    const emPe = planoDoCriador('emPe', [0, 0, 0], [0.05, 1, -0.3], null);
    expect(emPe?.normal).toEqual([0, -1, 0]);
    expect(planoDoCriador('face', [0, 0, 0], [0, 1, 0], null)).toBeNull();
    fixarFacePlanoCriador([0, -2, 2]);
    const st = usePlanoCriador.getState();
    expect(st.modo).toBe('face');
    const n = planoDoCriador('face', [0, 0, 0], [0, 1, 0], st.normalFace)!.normal;
    expect(n[1]).toBeCloseTo(-Math.SQRT1_2, 9);
    expect(n[2]).toBeCloseTo(Math.SQRT1_2, 9);
    definirModoPlanoCriador('vista');
  });

  it('arrastar no plano da frente: o ponto fica no plano e anda de 10 em 10 mm', () => {
    const plano = planoDoCriador('frente', [0, 0.2, 0.4], [0, 1, 0], null)!;
    // Raio quase de lado (a tela giraria o ponto para longe): o ponto não sai do plano y = 0,2.
    const p = pontoNoPlanoDoCriador({ origem: [0.333, -2, 0.517], direcao: [0, 1, 0] }, plano, [0, 0.2, 0.4], 0.01);
    expect(p[1]).toBeCloseTo(0.2, 9);
    expect(p[0]).toBeCloseTo(0.33, 9);
    expect(p[2]).toBeCloseTo(0.52, 9);
  });

  it('num plano inclinado o passo vale nas medidas do próprio plano', () => {
    const plano = { ponto: [0, 0, 0] as const, normal: [0, -Math.SQRT1_2, Math.SQRT1_2] as const };
    const p = pontoNoPlanoDoCriador({ origem: [0.0123, -1, 1.0371], direcao: [0, Math.SQRT1_2, -Math.SQRT1_2] }, plano, [0, 0, 0], 0.01);
    // dentro do plano (y = z) e em múltiplos de 10 mm ao longo da rampa
    expect(p[1]).toBeCloseTo(p[2], 9);
    const subida = Math.hypot(p[1], p[2]);
    expect(Math.abs(subida * 100 - Math.round(subida * 100))).toBeLessThan(1e-6);
  });

  it('desenho para o visualizador: eixos do plano e tamanho', () => {
    const d = desenhoDoPlanoCriador({ ponto: [0, 0, 0], normal: [0, 1, 0] }, 0.5, 0.05);
    expect(d.meioLado).toBe(0.5);
    expect(d.v[2]).toBeCloseTo(1, 9);
    expect(Math.abs(d.u[2])).toBeLessThan(1e-9);
  });
});
