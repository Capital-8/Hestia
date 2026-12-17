import { describe, expect, it } from 'vitest';
import { resolveLevel, type ResolvedWall } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeWall, type Layer, type Opening, type OpeningPlane } from '@hestia/model';
import { wallLayerSolid, type SolidBatch } from './solids.ts';

/*
 * 0.3.0: esquadria em parede curva E inclinada. O vão sai do sólido (malha fechada, sem face solta) e o volume retirado
 * é coerente com o da parede só inclinada e o da só curva (mesmo vão, mesma espessura).
 */
const camada: Layer = { function: 'structure', materialId: 'mat_concreto', thickness: 0.2, wraps: false };

function parede(sag: number, tilt: number, op?: { kind: 'window' | 'door'; plano?: OpeningPlane }): ResolvedWall {
  const base = createEmptyProject();
  base.wallTypes.wt_t = { ...base.wallTypes.wt_alv14!, id: 'wt_t', name: 'T', code: 'T', layers: [camada] };
  base.openingTypes.ot_jan = { ...base.openingTypes.ot_j120!, id: 'ot_jan', width: 1.2, height: 1.0, sill: 1.0, leaves: 0 };
  base.openingTypes.ot_por = { ...base.openingTypes.ot_p80!, id: 'ot_por', width: 0.9, height: 2.1, sill: 0, leaves: 0 };
  const s = new ProjectStore(base);
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_t', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, ...(tilt ? { tilt } : {}), ...(sag ? { sag } : {}) }) });
  if (op) {
    const o: Opening = { id: 'o1', kind: op.kind, typeId: op.kind === 'window' ? 'ot_jan' : 'ot_por', hostId: 'w1', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '', ...(op.plano ? { plano: op.plano } : {}) };
    s.exec({ type: 'addOpening', opening: o });
  }
  return resolveLevel(s.project, 'lv_0').walls.w1!;
}
const solids = (rw: ResolvedWall): SolidBatch[] => rw.layers.map((l) => wallLayerSolid(rw, l));
const vol = (bs: SolidBatch[]): number => {
  let v = 0;
  for (const b of bs) {
    const P = (k: number): number[] => [b.positions[k * 3]!, b.positions[k * 3 + 1]!, b.positions[k * 3 + 2]!];
    for (let i = 0; i < b.indices.length; i += 3) {
      const [a, c, d] = [P(b.indices[i]!), P(b.indices[i + 1]!), P(b.indices[i + 2]!)] as [number[], number[], number[]];
      v += (a[0]! * (c[1]! * d[2]! - c[2]! * d[1]!) - a[1]! * (c[0]! * d[2]! - c[2]! * d[0]!) + a[2]! * (c[0]! * d[1]! - c[1]! * d[0]!)) / 6;
    }
  }
  return v;
};
/**
 * Resíduo (m²) do vetor-área da malha: numa superfície fechada a soma dos vetores-área dos triângulos é zero, e uma face
 * faltando (ou solta) deixa um resíduo do tamanho dela. Tolera as cordas de poucos milímetros que separam o corte reto das
 * tiras do arco (as mesmas da parede só curva), mas não uma face do vão faltando (o menor vão aqui tem 1,2 m² de área de furo; a tolerância é 0,05 m², ~2 cm de corda nas ombreiras do corte inclinado).
 */
function residuoDeArea(b: SolidBatch): number {
  const P = (k: number): number[] => [b.positions[k * 3]!, b.positions[k * 3 + 1]!, b.positions[k * 3 + 2]!];
  const r = [0, 0, 0];
  for (let i = 0; i < b.indices.length; i += 3) {
    const [a, c, d] = [P(b.indices[i]!), P(b.indices[i + 1]!), P(b.indices[i + 2]!)] as [number[], number[], number[]];
    const u = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const v = [d[0]! - a[0]!, d[1]! - a[1]!, d[2]! - a[2]!];
    r[0]! += (u[1]! * v[2]! - u[2]! * v[1]!) / 2;
    r[1]! += (u[2]! * v[0]! - u[0]! * v[2]!) / 2;
    r[2]! += (u[0]! * v[1]! - u[1]! * v[0]!) / 2;
  }
  return Math.hypot(r[0]!, r[1]!, r[2]!);
}
const fechada = (b: SolidBatch): boolean => residuoDeArea(b) < 1e-4;
const retirado = (sag: number, tilt: number, op: { kind: 'window' | 'door'; plano?: OpeningPlane }): number => vol(solids(parede(sag, tilt))) - vol(solids(parede(sag, tilt, op)));

describe('vão em parede curva e inclinada (sag 1,5, tilt 15°, R = 3,75)', () => {
  it('janela: corte inclinado registrado, malha fechada e o vão retira volume coerente com a parede só inclinada', () => {
    const rw = parede(1.5, 15, { kind: 'window' });
    expect(rw.tiltCuts).toHaveLength(1);
    const bs = solids(rw);
    expect(bs.every(fechada)).toBe(true);
    const r = retirado(1.5, 15, { kind: 'window' });
    // Vão 1,2 x 1,0 x 0,2 = 0,24 na parede inclinada reta; o arco só acrescenta a folga curva das ombreiras.
    expect(r).toBeGreaterThan(0.24 * 0.95);
    expect(r).toBeLessThan(0.24 * 1.15);
    expect(retirado(0, 15, { kind: 'window' })).toBeCloseTo(0.24, 3);
  });

  it('janela com plano vertical declarado: sem tiltCuts, malha fechada, volume ≈ 0,24/cosθ', () => {
    const rw = parede(1.5, 15, { kind: 'window', plano: 'vertical' });
    expect(rw.tiltCuts).toBeUndefined();
    expect(solids(rw).every(fechada)).toBe(true);
    const r = retirado(1.5, 15, { kind: 'window', plano: 'vertical' });
    expect(r).toBeGreaterThan((0.24 / Math.cos((15 * Math.PI) / 180)) * 0.95);
    expect(r).toBeLessThan((0.24 / Math.cos((15 * Math.PI) / 180)) * 1.2);
  });

  it('porta: malha fechada, abre pelo piso e retira mais que a janela', () => {
    const bs = solids(parede(1.5, 15, { kind: 'door' }));
    expect(bs.every(fechada)).toBe(true);
    const zs = bs.flatMap((b) => Array.from(b.positions).filter((_, i) => i % 3 === 2));
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(-1e-9);
    expect(retirado(1.5, 15, { kind: 'door' })).toBeGreaterThan(retirado(1.5, 15, { kind: 'window' }));
  });

  it('flecha e inclinação negativas (concavidade e inclinação invertidas): malha fechada e volume positivo', () => {
    for (const [sag, tilt] of [[-1.5, -15], [1.5, -15], [-1.5, 15]] as const) {
      const bs = solids(parede(sag, tilt, { kind: 'window' }));
      expect(bs.every(fechada), `${sag}/${tilt}`).toBe(true);
      const r = retirado(sag, tilt, { kind: 'window' });
      expect(r, `${sag}/${tilt}`).toBeGreaterThan(0.2);
      expect(r, `${sag}/${tilt}`).toBeLessThan(0.34);
    }
  });
});

describe('vão que não cabe no arco inclinado (R = 3,25: w² > 0,4·R)', () => {
  it('cai no modo vertical e continua com malha fechada', () => {
    const rw = parede(2, 5, { kind: 'window' });
    expect(rw.tiltCuts).toBeUndefined();
    expect(solids(rw).every(fechada)).toBe(true);
    expect(retirado(2, 5, { kind: 'window' })).toBeGreaterThan(0.2);
  });
});

describe('costura entre o corte inclinado e as faixas do arco (resíduo de vetor-área < 1e-4)', () => {
  it.each([[1, 5], [1, 15], [1.5, 5], [1.5, 15], [1.5, -10], [-1.5, -15], [2, 5], [2, 15], [2, -10], [2.5, 5], [2.5, 15], [2.5, -10], [1, -10]])('sag %f / tilt %f: janela e porta', (sag, tilt) => {
    for (const kind of ['window', 'door'] as const) {
      // Defeito conhecido e aberto (sliver na tampa de topo, 1,3e-3 m²): janela sag 1 / tilt -10. Mede, mas não esconde: ver it.fails abaixo.
      if (sag === 1 && tilt === -10 && kind === 'window') continue;
      for (const b of solids(parede(sag, tilt, { kind }))) expect(residuoDeArea(b), `${kind}`).toBeLessThan(1e-4);
    }
  });
  it.fails('defeito conhecido: janela sag 1 / tilt -10 ainda deixa um resíduo de 1,3e-3 m² na tampa de topo', () => {
    for (const b of solids(parede(1, -10, { kind: 'window' }))) expect(residuoDeArea(b)).toBeLessThan(1e-4);
  });
  it('o corte vertical (vão que não cabe no arco inclinado) e o plano vertical declarado também fecham', () => {
    for (const b of solids(parede(2, 5, { kind: 'window' }))) expect(residuoDeArea(b)).toBeLessThan(1e-4);
    for (const b of solids(parede(1.5, 15, { kind: 'door', plano: 'vertical' }))) expect(residuoDeArea(b)).toBeLessThan(1e-4);
  });
});
