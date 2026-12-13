/**
 * Regressão do perfil de topo do "Anexar topo/base" (a evidência do diagnóstico): a parede anexada ao telhado tem de
 * subir até a face INFERIOR do telhado ACOMPANHANDO a forma (duas águas, quatro águas, parede que atravessa duas águas
 * e parede curva), e não ficar reta na altura máxima. A parede curva só segue o telhado com o eixo inteiro coberto;
 * com trecho fora, mantém a altura normal (limite documentado).
 *
 * Os valores esperados são LITERAIS, tirados da geometria do telhado à mão: beiral superior em 3,00 m, inclinação de
 * 30 % e telhado cerâmico de 0,095 m de espessura, logo face inferior = 3 + 0,30 × distância ao beiral − 0,095.
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeRoof, makeWall, ProjectStore, type Project, type Roof, type Wall } from '@hestia/model';
import { resolveLevel, wallZRange } from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Casa de teste: telhado de 8 × 10 m (beiral em 3,00 m, 30 %) e a parede `w1` com o topo anexado. */
function casa(shape: 'gable' | 'hip', dir: { x: number; y: number }, wall: Partial<Wall>): Project {
  const s = new ProjectStore(createEmptyProject('anexo-perfil'));
  s.exec({
    type: 'addRoof',
    roof: makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: rect(-1, -1, 7, 9), shape, slopePercent: 30, dir, heightOffset: 3 } as Omit<Roof, 'order'>),
  });
  s.exec({
    type: 'addWall',
    wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3, attachTopToRoof: true, ...wall } as Omit<Wall, 'order'>),
  });
  return s.project;
}

/** Topo resolvido da parede (perfil e altura) e o topo da malha das camadas (o que o 3D desenha). */
function medir(p: Project): { h: (t: number) => number; max: number; malha: number; n: number } {
  const w = p.elements.w1 as Wall;
  const z = wallZRange(p, w);
  const prof = z.profile ?? [];
  const rw = resolveLevel(p, 'lv_0').walls.w1!;
  return {
    // Interpolação linear no perfil; nos degraus vale o primeiro ponto do par (mesmo t).
    h: (t) => {
      if (!prof.length) return z.height;
      if (t <= prof[0]!.t) return prof[0]!.h;
      for (let i = 0; i + 1 < prof.length; i++) {
        const a = prof[i]!;
        const b = prof[i + 1]!;
        if (t >= a.t && t <= b.t && b.t > a.t) return a.h + ((b.h - a.h) * (t - a.t)) / (b.t - a.t);
      }
      return prof[prof.length - 1]!.h;
    },
    max: Math.max(...prof.map((q) => q.h)),
    malha: Math.max(...rw.layers.flatMap((l) => l.bands.map((b) => b.z1))) + rw.baseZ,
    n: prof.length,
  };
}

describe('telhado de 2 águas com oitão: o topo acompanha a água (parede reta)', () => {
  // Cumeeira em x = 3; a parede de (0,0)–(6,0) sobe de 3,205 nas pontas a 4,105 na cumeeira.
  const m = medir(casa('gable', { x: 0, y: 1 }, {}));

  it('perfil em V invertido, com valores literais no beiral e na cumeeira', () => {
    expect(m.h(0)).toBeCloseTo(3.205, 6);
    expect(m.h(3)).toBeCloseTo(4.105, 6);
    expect(m.h(6)).toBeCloseTo(3.205, 6);
    expect(m.max).toBeCloseTo(4.105, 6);
  });

  it('a malha das camadas chega ao mesmo topo do perfil', () => {
    expect(m.malha).toBeCloseTo(4.105, 6);
  });
});

describe('telhado de 4 águas: o topo é trapezoidal (parede reta em x = 1)', () => {
  // Água principal em 3,505 a partir de 1 m do oitão; o rincão baixa para 3,205 nas duas pontas do beiral.
  const m = medir(casa('hip', { x: 0, y: 1 }, { a: { x: 1, y: 0 }, b: { x: 1, y: 8 } }));

  it('sobe no rincão, fica reto na água e desce no outro rincão', () => {
    expect(m.h(0)).toBeCloseTo(3.205, 6);
    expect(m.h(1)).toBeCloseTo(3.505, 6);
    expect(m.h(4)).toBeCloseTo(3.505, 6);
    expect(m.h(7)).toBeCloseTo(3.505, 6);
    expect(m.h(8)).toBeCloseTo(3.205, 6);
    expect(m.max).toBeCloseTo(3.505, 6);
  });
});

describe('parede atravessando duas águas: o topo sobe até a cumeeira e desce', () => {
  // Cumeeira em y = 4; a parede de (3,0)–(3,8) sobe uma água e desce a outra.
  const m = medir(casa('gable', { x: 1, y: 0 }, { a: { x: 3, y: 0 }, b: { x: 3, y: 8 } }));

  it('perfil em V com o vértice na cumeeira (4,405)', () => {
    expect(m.h(0)).toBeCloseTo(3.205, 6);
    expect(m.h(2)).toBeCloseTo(3.805, 6);
    expect(m.h(4)).toBeCloseTo(4.405, 6);
    expect(m.h(6)).toBeCloseTo(3.805, 6);
    expect(m.h(8)).toBeCloseTo(3.205, 6);
    expect(m.max).toBeCloseTo(4.405, 6);
  });
});

describe('parede curva: o topo acompanha a forma ao longo do arco (antes ficava reto em 3 m)', () => {
  // Corda 6 m e flecha 1 m (raio 5 m, arco de 6,435 m): a janela de x no arco vai de 0 a 6; no meio, x = 3 (cumeeira).
  const m = medir(casa('gable', { x: 0, y: 1 }, { sag: 1 }));

  it('perfil amostrado no arco, de 3,205 nas pontas a 4,105 na cumeeira', () => {
    expect(m.n).toBeGreaterThan(20);
    expect(m.h(0)).toBeCloseTo(3.205, 6);
    expect(m.max).toBeCloseTo(4.105, 6);
    expect(m.max).toBeGreaterThan(3.2);
  });

  it('a altura e a malha das camadas sobem com o perfil', () => {
    const rw = resolveLevel(casa('gable', { x: 0, y: 1 }, { sag: 1 }), 'lv_0').walls.w1!;
    expect(rw.height).toBeCloseTo(4.105, 6);
    expect(m.malha).toBeCloseTo(4.105, 6);
  });
});

describe('limite documentado: parede curva com trecho fora do telhado', () => {
  // Parede de (-2,3)–(4,3) sob telhado que começa em x = -1: um trecho do arco fica descoberto.
  const s = new ProjectStore(createEmptyProject('anexo-perfil-fora'));
  s.exec({ type: 'addRoof', roof: makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: rect(-1, -1, 7, 9), shape: 'gable', slopePercent: 30, dir: { x: 0, y: 1 }, heightOffset: 3 } as Omit<Roof, 'order'>) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -2, y: 3 }, b: { x: 4, y: 3 }, sag: 0.5, height: 3, attachTopToRoof: true } as Omit<Wall, 'order'>) });

  it('mantém a altura normal, sem degrau sobre o arco (altura 3 m)', () => {
    const z = wallZRange(s.project, s.project.elements.w1 as Wall);
    expect(z.profile).toBeUndefined();
    expect(z.height).toBeCloseTo(3, 9);
    expect(z.z0).toBeCloseTo(0, 9);
  });
});
