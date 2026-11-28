/**
 * W73 · junções parede/piso e parede/telhado no que SAI para o render.
 *
 * Projeto mínimo: 4 paredes de 0,184 m (PA-14), piso `ft_ceram`, laje `ls_mac12` e telhado de duas águas a 30 %
 * (`rt_ceramica`, 0,095 m), com as quatro paredes presas à cobertura. O telhado inclina em y; as paredes sul (y = 0)
 * e norte (y = 3) atravessam a espessura na direção do caimento — é a junção que abria a cunha de luz.
 *
 * Números literais (face inferior = topo − 0,095; meia espessura = 0,092; caimento 0,30/m):
 * - sul (eixo y = 0): face inferior 3,205 no eixo; face interna (y = +0,092) 3,2326; face externa 3,1774.
 * - norte (eixo y = 3): face inferior 4,105 no eixo; face interna (y = −0,092) 4,0774; face externa 4,1326.
 * - oeste/leste: o caimento corre ao longo do eixo, então as duas faces têm a mesma cota; topo de 3,205 (y = 0) a
 *   4,105 (y = 3), sem selo.
 * - piso `ft_ceram` (0,19 m) sob a laje: −0,19…−0,12; laje `ls_mac12` (0,12 m): −0,12…0. A parede começa em 0, que é
 *   o topo da laje: folga 0.
 */

import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeFloor, makeRoof, makeSlab, makeWall } from '@hestia/model';
import { exportarCenaDoProjeto } from './exportarCenaProjeto.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function projeto(): ReturnType<typeof createEmptyProject> {
  const s = new ProjectStore(createEmptyProject('juncoes-w73'));
  const parede = (id: string, ax: number, ay: number, bx: number, by: number) =>
    s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by }, height: 3, attachTopToRoof: true }) });
  parede('wS', 0, 0, 4, 0);
  parede('wN', 0, 3, 4, 3);
  parede('wW', 0, 0, 0, 3);
  parede('wE', 4, 0, 4, 3);
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f1', typeId: 'ft_ceram', levelId: 'lv_0', boundary: rect(0, 0, 4, 3) }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 3) }) });
  s.exec({
    type: 'addRoof',
    roof: makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: rect(-1, -1, 5, 9), shape: 'gable', slopePercent: 30, dir: { x: 1, y: 0 }, heightOffset: 3 }),
  });
  return s.project;
}

function malha(cena: ReturnType<typeof exportarCenaDoProjeto>['cena'], id: string): number[] {
  const entidade = cena.entities.find((e) => e.id === id);
  if (!entidade?.mesh) throw new Error(`sem malha para ${id}`);
  return entidade.mesh.positions;
}

function bounds(positions: number[]): [number, number, number, number, number, number] {
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    x0 = Math.min(x0, positions[i]!); x1 = Math.max(x1, positions[i]!);
    y0 = Math.min(y0, positions[i + 1]!); y1 = Math.max(y1, positions[i + 1]!);
    z0 = Math.min(z0, positions[i + 2]!); z1 = Math.max(z1, positions[i + 2]!);
  }
  return [x0, y0, z0, x1, y1, z1];
}

/** Maior z entre os vértices cuja coordenada em `eixo` (0 = x, 1 = y) vale `valor`. */
function topoNaFace(positions: number[], eixo: 0 | 1, valor: number): number {
  let topo = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    if (Math.abs(positions[i + eixo]! - valor) < 1e-6) topo = Math.max(topo, positions[i + 2]!);
  }
  return topo;
}

describe('W73 · geometria exportada das junções', () => {
  const e = exportarCenaDoProjeto(projeto());

  it('piso e laje têm as cotas literais e a parede começa no topo da laje (folga 0)', () => {
    const [, , fz0, , , fz1] = bounds(malha(e.cena, 'f1'));
    const [, , sz0, , , sz1] = bounds(malha(e.cena, 's1'));
    expect(fz0).toBeCloseTo(-0.19, 6);
    expect(fz1).toBeCloseTo(-0.12, 6);
    expect(sz0).toBeCloseTo(-0.12, 6);
    expect(sz1).toBeCloseTo(0, 6);
    for (const id of ['wS', 'wN', 'wW', 'wE']) {
      const [, , wz0] = bounds(malha(e.cena, id));
      // folga entre a base da parede (0,000) e o topo do apoio (laje em 0,000) = 0.
      expect(Math.abs(wz0 - sz1)).toBeLessThan(1e-9);
    }
  });

  it('parede sul: a face interna sobe até a face inferior do telhado (3,2326), sem cunha', () => {
    const topo = topoNaFace(malha(e.cena, 'wS'), 1, 0.092);
    // Literal: 3 + 0,30 × (0 + 1) − 0,095 + 0,30 × 0,092 = 3,2326.
    expect(topo).toBeCloseTo(3.2326, 6);
  });

  it('parede norte: a face interna sobe até o selo (4,1326), acima da face inferior do lado interno', () => {
    const topo = topoNaFace(malha(e.cena, 'wN'), 1, 2.908);
    // Literal: 3 + 0,30 × (3 + 1) − 0,095 + 0,30 × 0,092 = 4,1326; a face inferior interna é 4,0774.
    expect(topo).toBeCloseTo(4.1326, 6);
    expect(topo).toBeGreaterThan(4.0774 + 1e-6);
  });

  it('paredes oeste/leste (caimento ao longo do eixo) não ganham selo: topo de 3,205 a 4,105', () => {
    for (const id of ['wW', 'wE']) {
      const [, , , , , topo] = bounds(malha(e.cena, id));
      expect(topo).toBeCloseTo(4.105, 6);
      expect(topoNaFace(malha(e.cena, id), 1, 3)).toBeCloseTo(4.105, 6);
      expect(topoNaFace(malha(e.cena, id), 1, 0)).toBeCloseTo(3.205, 6);
    }
  });
});
