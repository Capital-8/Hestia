import { describe, expect, it } from 'vitest';
import { DEFAULT_RAMP_TYPES } from '@hestia/model';
import { layoutSegment, layoutUntilRise, RAMP_MIN_FLIGHT_FRACTION, liveRemaining, optimizeRamp, rebuildPathFromSegments } from './rampLive.ts';

const type = DEFAULT_RAMP_TYPES.find((t) => t.id === 'rmt_concreto_padrao')!;
const S = 1 / 12;

describe('layoutSegment', () => {
  it('patamar em linha a cada desnível máximo', () => {
    const l = layoutSegment(12, 0, S, 0.8, 1.2);
    expect(l.pieces.map((p) => p.kind)).toEqual(['flight', 'landing', 'flight']);
    expect(l.pieces[0]!.length).toBeCloseTo(9.6, 9);
    expect(l.pieces[1]!.length).toBeCloseTo(1.2, 9);
    expect(l.pieces[2]!.length).toBeCloseTo(1.2, 9);
    expect(l.rise).toBeCloseTo(0.9, 9);
    expect(l.carry).toBeCloseTo(0.1, 9);
  });

  it('não emite patamar sem distância sobrando', () => {
    const l = layoutSegment(9.6, 0, S, 0.8, 1.2);
    expect(l.pieces.map((p) => p.kind)).toEqual(['flight']);
  });

  it('respeita o desnível já acumulado no lance corrente', () => {
    const l = layoutSegment(5, 0.7, S, 0.8, 1.2);
    expect(l.pieces[0]!.length).toBeCloseTo(1.2, 9);
    expect(l.pieces[1]!.kind).toBe('landing');
  });

  it('é O(nº de lances): trecho enorme não trava', () => {
    const l = layoutSegment(5000, 0, S, 0.8, 1.2);
    expect(l.pieces.length).toBeLessThan(2000);
  });

  it('layoutUntilRise pára exatamente no desnível', () => {
    const l = layoutUntilRise(1.5, 0, S, 0.8, 1.2);
    expect(l.rise).toBeCloseTo(1.5, 9);
    expect(l.length).toBeCloseTo(18 + 1.2, 9);
    expect(l.pieces[l.pieces.length - 1]!.kind).toBe('flight');
  });
});

describe('equilíbrio do lance final', () => {
  const flights = (l: ReturnType<typeof layoutUntilRise>) => l.pieces.filter((p) => p.kind === 'flight');

  it('resto minúsculo depois do patamar: reparte o desnível igualmente entre os lances', () => {
    // 0,80 + patamar + 0,80 + patamar + 0,05 -> três lances de 0,55.
    const velho = layoutUntilRise(1.65, 0, S, 0.8, 1.2, { balanceTail: false });
    expect(flights(velho).map((p) => p.rise)).toEqual([expect.closeTo(0.8, 9), expect.closeTo(0.8, 9), expect.closeTo(0.05, 9)]);
    const l = layoutUntilRise(1.65, 0, S, 0.8, 1.2);
    expect(l.balanced).toBe(true);
    expect(l.leftover).toBeUndefined();
    const f = flights(l);
    expect(f).toHaveLength(3);
    for (const p of f) {
      expect(p.rise).toBeCloseTo(0.55, 9);
      expect(p.rise).toBeLessThanOrEqual(0.8 + 1e-9);
      expect(p.rise).toBeGreaterThanOrEqual(RAMP_MIN_FLIGHT_FRACTION * 0.8);
      expect(p.rise / p.length).toBeCloseTo(S, 9); // inclinação da norma mantida
    }
    expect(l.pieces.map((p) => p.kind)).toEqual(['flight', 'landing', 'flight', 'landing', 'flight']);
    // Desnível, comprimento e posição das peças continuam coerentes com o layout antigo.
    expect(l.rise).toBeCloseTo(1.65, 9);
    expect(l.length).toBeCloseTo(velho.length, 9);
    expect(l.carry).toBeCloseTo(0.55, 9);
    let pos = 0;
    for (const p of l.pieces) {
      expect(p.at).toBeCloseTo(pos, 9);
      pos += p.length;
    }
  });

  it('sem poder equilibrar (lance único após patamar): mantém o layout e marca a sobra', () => {
    // Lance corrente já cheio (0,80): patamar e só 0,05 de resto; o lance anterior é de outro trecho.
    const l = layoutUntilRise(0.05, 0.8, S, 0.8, 1.2);
    expect(l.balanced).toBeUndefined();
    expect(l.leftover).toBe(true);
    expect(l.pieces.map((p) => p.kind)).toEqual(['landing', 'flight']);
    expect(l.pieces[1]!.rise).toBeCloseTo(0.05, 9);
  });

  it('não mexe no lance que continua o de um trecho anterior (carry)', () => {
    const l = layoutUntilRise(1.0, 0.5, S, 0.8, 1.2); // 0,30 (completa) + patamar + 0,70
    expect(l.balanced).toBeUndefined();
    const g = layoutUntilRise(1.15, 0.5, S, 0.8, 1.2); // 0,30 + patamar + 0,80 + patamar + 0,05
    expect(g.balanced).toBe(true);
    const f = flights(g);
    expect(f[0]!.rise).toBeCloseTo(0.3, 9); // o 1º lance (carry) fica como estava
    expect(f[1]!.rise).toBeCloseTo(0.425, 9);
    expect(f[2]!.rise).toBeCloseTo(0.425, 9);
  });

  it('regressão: sem resto minúsculo o layout é idêntico ao anterior', () => {
    for (const need of [0.3, 0.6, 0.8, 1.0, 1.5, 1.85, 2.2, 2.4, 3.1]) {
      const novo = layoutUntilRise(need, 0, S, 0.8, 1.2);
      const velho = layoutUntilRise(need, 0, S, 0.8, 1.2, { balanceTail: false });
      expect(novo.balanced, `need=${need}`).toBeUndefined();
      expect(novo).toEqual(velho);
    }
  });

  it('layoutSegment só equilibra com balanceTail (trecho final do modo comprimento)', () => {
    const d = 9.6 + 1.2 + 0.6; // lance cheio + patamar + 0,05 de desnível
    const padrao = layoutSegment(d, 0, S, 0.8, 1.2);
    expect(padrao.balanced).toBeUndefined();
    expect(flights(padrao as never)[1]!.rise).toBeCloseTo(0.05, 9);
    const l = layoutSegment(d, 0, S, 0.8, 1.2, { balanceTail: true });
    expect(l.balanced).toBe(true);
    expect(flights(l as never).map((p) => p.rise)).toEqual([expect.closeTo(0.425, 9), expect.closeTo(0.425, 9)]);
    expect(l.length).toBeCloseTo(d, 9);
    expect(l.rise).toBeCloseTo(0.85, 9);
  });

  it('fração mínima configurável', () => {
    expect(layoutUntilRise(1.65, 0, S, 0.8, 1.2, { minFlightFraction: 0.05 }).balanced).toBeUndefined();
    expect(layoutUntilRise(1.75, 0, S, 0.8, 1.2).balanced).toBe(true); // 0,15 < 25 % de 0,80
    expect(layoutUntilRise(1.8, 0, S, 0.8, 1.2).balanced).toBeUndefined(); // 0,20 = 25 %: fica como está
  });
});

describe('liveRemaining', () => {
  it('exemplo A: faltam 0,60 m (≈ 7,2 m)', () => {
    const r = liveRemaining({ H: 1.5, mode: 'slope', type, slope: S, pathLength: 12 });
    if (r.mode !== 'slope') throw new Error('modo');
    expect(r.status).toBe('falta');
    expect(r.rise).toBeCloseTo(0.9, 6);
    expect(r.falta).toBeCloseTo(0.6, 6);
    expect(r.faltaLength).toBeCloseTo(7.2, 6);
  });

  it('exemplo B: passou 0,12 m (≈ 1,4 m), termina a 9,60 m', () => {
    const r = liveRemaining({ H: 0.8, mode: 'slope', type, slope: S, pathLength: 11 });
    if (r.mode !== 'slope') throw new Error('modo');
    expect(r.status).toBe('passou');
    expect(r.excess).toBeCloseTo(0.1167, 3);
    expect(r.excessLength).toBeCloseTo(1.4, 6);
    expect(r.closeAt).toBeCloseTo(9.6, 6);
  });

  it('nível alcançado dentro da tolerância de 0,005 m', () => {
    const r = liveRemaining({ H: 0.8, mode: 'slope', type, slope: S, pathLength: 9.6 + 0.4 });
    expect(r.mode === 'slope' && r.status).toBe('alcancado');
    const r2 = liveRemaining({ H: 0.8, mode: 'slope', type, slope: S, pathLength: 9.6 - 0.05 });
    expect(r2.mode === 'slope' && r2.status).toBe('alcancado');
    const r3 = liveRemaining({ H: 0.8, mode: 'slope', type, slope: S, pathLength: 9.6 - 0.1 });
    expect(r3.mode === 'slope' && r3.status).toBe('falta');
  });

  it('exemplo C: modo length resulta 12 %, faltam ≈ 2,2 m', () => {
    const r = liveRemaining({ H: 0.6, mode: 'length', type, pathLength: 5 });
    if (r.mode !== 'length') throw new Error('modo');
    expect(r.slope).toBeCloseTo(0.12, 6);
    expect(r.target).toBeCloseTo(S, 9);
    expect(r.withinNorm).toBe(false);
    expect(r.faltaLength).toBeCloseTo(2.2, 6);
  });

  it('modo length dentro da norma', () => {
    const r = liveRemaining({ H: 0.6, mode: 'length', type, pathLength: 8 });
    expect(r.mode === 'length' && r.withinNorm).toBe(true);
    expect(r.mode === 'length' && r.faltaLength).toBe(0);
  });
});

describe('rebuildPathFromSegments', () => {
  it('mantém as direções, usa os novos comprimentos e descarta trechos a mais', () => {
    const path = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 5 }];
    expect(rebuildPathFromSegments(path, [6, 7.2])).toEqual([{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 7.2 }]);
    expect(rebuildPathFromSegments(path, [3])).toEqual([{ x: 0, y: 0 }, { x: 3, y: 0 }]);
  });
});

describe('inclinação zero (barra de opções)', () => {
  const finito = (o: unknown): boolean => JSON.stringify(o, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? '__NF__' : v)).indexOf('__NF__') < 0;
  it('liveRemaining e optimizeRamp com slope = 0 não devolvem Infinity/NaN', () => {
    expect(finito(liveRemaining({ H: 1, type, mode: 'slope', slope: 0, pathLength: 5 }))).toBe(true);
    expect(finito(liveRemaining({ H: 1, type, mode: 'length', slope: 0, pathLength: 5 }))).toBe(true);
    for (const mode of ['slope', 'length', 'auto'] as const) {
      expect(finito(optimizeRamp({ H: 1, type, segments: [8, 4], mode, slope: 0 }))).toBe(true);
    }
  });
});
