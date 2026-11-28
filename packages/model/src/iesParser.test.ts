import { describe, expect, it } from 'vitest';
import { interpolarIes, parsearIes, perfilIesEmbutido } from './iesParser.ts';

const IES_RAMPA = `\
IESNA:LM-63-2002
[TEST] Spot de referência para testes literais
[MANUFAC] Hestia
TILT=NONE
1 800 2.0 5 1 1 2 0.1 0.1 0.0
1.0 1.0 12.0
0 30 60 90 180
0
500 400 250 50 0
`;

const IES_QUADRANTE = `\
IESNA91
TILT=NONE
1 1000 1.0 3 2 1 2 0.2 0.2 0.0
1.0 1.0 15.0
0 45 90
0 90
1000 500 0
200 100 0
`;

describe('parsearIes e interpolarIes', () => {
  it('lê arquivo IES literal e calcula pico e tabela normalizada exatos', () => {
    const p = parsearIes(IES_RAMPA);
    expect(p.angulosVerticais).toEqual([0, 30, 60, 90, 180]);
    expect(p.angulosHorizontais).toEqual([0]);
    expect(p.simetria).toBe('axial');
    // 500 cd * candelaMultiplier(2.0) * ballast(1.0) * lamp(1.0) = 1000 cd
    expect(p.picoCandela).toBe(1000);
    expect(p.candelas).toEqual([1.0, 0.8, 0.5, 0.1, 0]);
  });

  it('interpola bilinearmente entre ângulos e grampeia bordas', () => {
    const p = parsearIes(IES_RAMPA);
    expect(interpolarIes(p, 0)).toBeCloseTo(1.0, 6);
    expect(interpolarIes(p, 15)).toBeCloseTo(0.9, 6);
    expect(interpolarIes(p, 45)).toBeCloseTo(0.65, 6);
    expect(interpolarIes(p, 75)).toBeCloseTo(0.3, 6);
    expect(interpolarIes(p, 135)).toBeCloseTo(0.05, 6);
    expect(interpolarIes(p, -10)).toBeCloseTo(1.0, 6);
    expect(interpolarIes(p, 200)).toBeCloseTo(0, 6);
  });

  it('dobra corretamente simetria por quadrante nos planos C', () => {
    const p = parsearIes(IES_QUADRANTE);
    expect(p.simetria).toBe('quadrante');
    expect(interpolarIes(p, 45, 0)).toBeCloseTo(0.5, 6);
    expect(interpolarIes(p, 45, 90)).toBeCloseTo(0.1, 6);
    // 180° espelha 0° e 270° espelha 90°.
    expect(interpolarIes(p, 45, 180)).toBeCloseTo(0.5, 6);
    expect(interpolarIes(p, 45, 270)).toBeCloseTo(0.1, 6);
    expect(interpolarIes(p, 45, 45)).toBeCloseTo(0.3, 6);
  });

  it('recusa arquivo malformado ou sem TILT=', () => {
    expect(() => parsearIes('')).toThrow();
    expect(() => parsearIes('NAO_E_IES\n')).toThrow();
    expect(() => parsearIes('IESNA91\n1 100 1 2 1 1 2 0 0 0\n')).toThrow(/TILT=/);
  });

  it('perfis embutidos têm pico 1 e wall-washer assimétrico no azimute', () => {
    const downlight = perfilIesEmbutido('downlight_aberto');
    const spot = perfilIesEmbutido('spot_fechado');
    const difuso = perfilIesEmbutido('difuso');
    const wallWasher = perfilIesEmbutido('wall_washer');

    expect(Math.max(...downlight.candelas)).toBeCloseTo(1, 5);
    expect(interpolarIes(spot, 30)).toBeLessThan(interpolarIes(downlight, 30));
    expect(interpolarIes(difuso, 110)).toBeGreaterThan(0.15);
    expect(wallWasher.simetria).toBe('bilateral');
    expect(interpolarIes(wallWasher, 35, 0)).toBeGreaterThan(interpolarIes(wallWasher, 35, 180));
  });
});
