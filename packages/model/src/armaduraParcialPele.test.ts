import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  gerarArmaduraEstrutural,
  makeBeam,
  validarArmadura,
  type ArmaduraDef,
} from './index.ts';

function vigaArmada(armadura: ArmaduraDef[]) {
  const p = createEmptyProject('Parcial e pele');
  const tipo = { ...p.beamTypes!['bt_conc_15x40']!, armadura };
  p.beamTypes!['bt_conc_15x40'] = tipo;
  const beam = { ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, zOffset: 3 }), order: 1 };
  p.elements.b1 = beam;
  return { p, tipo, beam, r: gerarArmaduraEstrutural(p, beam, tipo) };
}

describe('viga: trecho parcial da barra longitudinal', () => {
  const baseLong = (extra: Partial<ArmaduraDef> = {}): ArmaduraDef => ({
    papel: 'longitudinal',
    face: 'inferior',
    bitolaMm: 10,
    quantidade: 1,
    ...extra,
  });

  it('valida fração (0..1), distância (m) e coerência entre início e fim', () => {
    expect(validarArmadura([baseLong({ inicioParcial: 0.25, fimParcial: 0.75, unidadeParcial: 'fracao' })])).toEqual([]);
    expect(validarArmadura([baseLong({ inicioParcial: 0.5, fimParcial: 1.5, unidadeParcial: 'distancia' })])).toEqual([]);
    expect(validarArmadura([baseLong({ inicioParcial: 0, fimParcial: 1 })])).toEqual([]);
    expect(validarArmadura([baseLong({ inicioParcial: -0.1 })]).join(' ')).toContain('inicioParcial');
    expect(validarArmadura([baseLong({ inicioParcial: 1.2, unidadeParcial: 'fracao' })]).join(' ')).toContain('inicioParcial');
    expect(validarArmadura([baseLong({ inicioParcial: 0.6, fimParcial: 0.4 })]).join(' ')).toContain('fimParcial');
    expect(validarArmadura([baseLong({ fimParcial: 2, unidadeParcial: 'polegada' as never })]).join(' ')).toContain('unidadeParcial');
  });

  it('fração do vão posiciona a barra e o comprimento no trecho definido', () => {
    const r = vigaArmada([
      baseLong({ inicioParcial: 0.25, fimParcial: 0.75, unidadeParcial: 'fracao' }),
    ]);
    expect(r.r.avisos).toEqual([]);
    expect(r.r.barras).toHaveLength(1);
    const b = r.r.barras[0]!;
    expect(b.pontos).toHaveLength(2);
    // Vão de 4 m: 25% = 1 m e 75% = 3 m; a barra reta vai de x=1 a x=3.
    expect(b.pontos[0]![0]).toBeCloseTo(1, 9);
    expect(b.pontos[1]![0]).toBeCloseTo(3, 9);
    expect(b.comprimentoM).toBeCloseTo(2, 9);
    // Face inferior do 15×40 com zOffset 3: z = 3 − 0,4 + 0,025 + 0,005 = 2,630.
    expect(b.pontos[0]![2]).toBeCloseTo(2.63, 9);
    expect(b.pontos[1]![2]).toBeCloseTo(2.63, 9);
  });

  it('distância do apoio e ganchos nas pontas mantêm o trecho parcial', () => {
    const r = vigaArmada([
      baseLong({ inicioParcial: 0.5, fimParcial: 1.5, unidadeParcial: 'distancia', ganchoInicio: 90, ganchoFim: 90 }),
    ]);
    expect(r.r.avisos).toEqual([]);
    const b = r.r.barras[0]!;
    const xs = b.pontos.map((p) => p[0]);
    const zs = b.pontos.map((p) => p[2]);
    // Trecho reto de 0,5 m a 1,5 m; os ganchos de 90° descem/cobrem a altura sem avançar além dos apoios do trecho.
    expect(Math.min(...xs)).toBeCloseTo(0.5, 6);
    expect(Math.max(...xs)).toBeCloseTo(1.5, 6);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.05);
    expect(b.ganchos).toHaveLength(2);
    expect(b.comprimentoM).toBeGreaterThan(1);
  });

  it('sem os campos de trecho a barra continua de ponta a ponta (não muda o padrão)', () => {
    const r = vigaArmada([baseLong()]);
    const b = r.r.barras[0]!;
    expect(b.pontos[0]![0]).toBeCloseTo(0.03, 9);
    expect(b.pontos[b.pontos.length - 1]![0]).toBeCloseTo(3.97, 9);
  });
});

describe('viga: pele distribuída entre as faces sem coincidir com topo/base', () => {
  it('três níveis por lateral ficam no interior, simétricos e separados dos longitudinais', () => {
    const r = vigaArmada([
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2 },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
      { papel: 'pele', bitolaMm: 6.3, espacamentoCm: 20, face: 'laterais' },
    ]);
    expect(r.r.avisos).toEqual([]);
    const longs = r.r.barras.filter((b) => b.papel === 'longitudinal');
    const pele = r.r.barras.filter((b) => b.papel === 'pele');
    expect(pele).toHaveLength(6);
    expect(pele.filter((b) => b.face === 'lateralA')).toHaveLength(3);
    expect(pele.filter((b) => b.face === 'lateralB')).toHaveLength(3);
    const zLongSup = Math.max(...longs.filter((b) => b.face === 'superior').map((b) => b.pontos[0]![2]));
    const zLongInf = Math.min(...longs.filter((b) => b.face === 'inferior').map((b) => b.pontos[0]![2]));
    // Longitudinais Ø10 com estribo Ø5: z = 3 − 0,025 − 0,005 − 0,005 = 2,965 (topo) e 2,635 (base).
    expect(zLongSup).toBeCloseTo(2.965, 9);
    expect(zLongInf).toBeCloseTo(2.635, 9);
    for (const side of ['lateralA', 'lateralB'] as const) {
      const zs = pele
        .filter((b) => b.face === side)
        .map((b) => b.pontos[0]![2])
        .sort((a, b) => a - b);
      expect(zs).toHaveLength(3);
      // Faixa livre entre os longitudinais: 2,64515 .. 2,95485; níveis centrados em 2,722575 / 2,800 / 2,877425.
      for (const z of zs) {
        expect(z).toBeGreaterThan(2.64515);
        expect(z).toBeLessThan(2.95485);
      }
      expect(zs[0]).toBeCloseTo(2.722575, 5);
      expect(zs[1]).toBeCloseTo(2.8, 5);
      expect(zs[2]).toBeCloseTo(2.877425, 5);
      expect(zs[0]! + zs[2]!).toBeCloseTo(5.6, 5);
    }
  });
});
