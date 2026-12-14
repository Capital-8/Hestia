import { describe, expect, it } from 'vitest';
import { comprimentoNoPlano, mundoDoPlano, offsetNaParede, planoDaVista, profundidadeDoMundo, tDaParede, tDoMundo } from './mapeamentoCorte.ts';

/** Parede reta a partir de um frame mínimo: origem `a`, direção unitária `u`. */
const frame = (ax: number, ay: number, ux: number, uy: number): { a: { x: number; y: number }; b: { x: number; y: number }; u: { x: number; y: number } } => ({
  a: { x: ax, y: ay },
  b: { x: ax + ux * 10, y: ay + uy * 10 },
  u: { x: ux, y: uy },
});

describe('mapeamento único da vista de corte/elevação', () => {
  it('corte horizontal: t anda em x, z é cota, a normal é o lado da vista', () => {
    const plano = planoDaVista({ a: { x: 0, y: 2 }, b: { x: 10, y: 2 } })!;
    expect(plano.u).toEqual({ x: 1, y: 0 });
    expect(plano.n.x).toBeCloseTo(0, 12);
    expect(plano.n.y).toBeCloseTo(1, 12);
    expect(plano.length).toBe(10);
    expect(mundoDoPlano(plano, 3)).toEqual({ x: 3, y: 2 });
    expect(tDoMundo(plano, { x: 7.5, y: 5 })).toBe(7.5);
    expect(profundidadeDoMundo(plano, { x: 7.5, y: 5 })).toBe(3);
    expect(comprimentoNoPlano(plano, 2, 5)).toBe(3);
  });

  it('elevação no eixo y: t anda em y e a normal mostra a fachada', () => {
    const plano = planoDaVista({ a: { x: -4, y: 0 }, b: { x: -4, y: 12 } })!;
    expect(plano.u.x).toBeCloseTo(0, 12);
    expect(plano.u.y).toBeCloseTo(1, 12);
    expect(plano.n.x).toBeCloseTo(-1, 12);
    expect(mundoDoPlano(plano, 5)).toEqual({ x: -4, y: 5 });
    expect(tDoMundo(plano, { x: 2, y: 5 })).toBeCloseTo(5, 12);
    expect(profundidadeDoMundo(plano, { x: 2, y: 5 })).toBeCloseTo(-6, 12);
  });

  it('parede vista de frente: o offset é a projeção ao longo do eixo', () => {
    const plano = planoDaVista({ a: { x: 0, y: -4 }, b: { x: 10, y: -4 } })!;
    const parede = frame(1, 0, 1, 0);
    expect(offsetNaParede(plano, parede, 4)).toBeCloseTo(3, 12);
    expect(tDaParede(plano, parede, 6.5)).toBeCloseTo(7.5, 12);
  });

  it('parede cortada (perpendicular): o vão fica onde o plano atravessa a parede', () => {
    const plano = planoDaVista({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 } })!;
    // Parede no eixo y, com origem em (3, -2) e direção (0, 1): o plano y=0 corta em offset 2.
    const parede = frame(3, -2, 0, 1);
    expect(offsetNaParede(plano, parede, 3)).toBeCloseTo(2, 12);
    // Todo o t visível da parede é o mesmo: o offset não depende do ponto clicado ao longo do perfil.
    expect(offsetNaParede(plano, parede, 8)).toBeCloseTo(2, 12);
    expect(tDaParede(plano, parede, 2)).toBeCloseTo(3, 12);
  });

  it('linha degenerada não vira plano', () => {
    expect(planoDaVista({ a: { x: 1, y: 1 }, b: { x: 1, y: 1 } })).toBeNull();
  });
});
