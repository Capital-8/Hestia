import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeSlab } from '@hestia/model';
import { slabSelectionOps, SETA_DIRECAO_MEIA_PX } from './slabs.ts';
import { LIGHT } from './types.ts';
import type { Viewport } from '../viewport.ts';

const RECT = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
const VIEW: Viewport = { cx: 3, cy: 2, zoom: 100, width: 800, height: 600 };

function projeto(direcaoArmadura?: { modo: 'angulo'; graus: number }) {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 's', typeId: 'ls_mac15', levelId: 'lv_0', boundary: RECT, ...(direcaoArmadura ? { direcaoArmadura } : {}) }) });
  return s.project;
}

describe('seta da direção da armadura na planta', () => {
  it('laje selecionada mostra a seta no centro, na direção resolvida (ausente = eixo X)', () => {
    const p = projeto();
    const ops = slabSelectionOps(p, 'lv_0', ['s'], null, LIGHT, VIEW);
    const setas = ops.strokes.filter((s) => s.role === 'slab-direction-arrow');
    expect(setas).toHaveLength(2);
    expect(setas[0]!.pts).toEqual([{ x: 3, y: 2 }, { x: 3, y: 2 }]);
    expect(setas[0]!.deslocamentoPx![0]!.x).toBeCloseTo(-SETA_DIRECAO_MEIA_PX, 9);
    expect(setas[0]!.deslocamentoPx![0]!.y).toBeCloseTo(0, 9);
    expect(setas[0]!.deslocamentoPx![1]!.x).toBeCloseTo(SETA_DIRECAO_MEIA_PX, 9);
    expect(setas[0]!.deslocamentoPx![1]!.y).toBeCloseTo(0, 9);
    expect(setas[0]!.color).toBe(LIGHT.select);
  });

  it('direção a 90°: a seta gira para o eixo Y', () => {
    const ops = slabSelectionOps(projeto({ modo: 'angulo', graus: 90 }), 'lv_0', ['s'], null, LIGHT, VIEW);
    const shaft = ops.strokes.find((s) => s.role === 'slab-direction-arrow')!;
    expect(shaft.deslocamentoPx![0]!.x).toBeCloseTo(0, 9);
    expect(shaft.deslocamentoPx![0]!.y).toBeCloseTo(-SETA_DIRECAO_MEIA_PX, 9);
    expect(shaft.deslocamentoPx![1]!.x).toBeCloseTo(0, 9);
    expect(shaft.deslocamentoPx![1]!.y).toBeCloseTo(SETA_DIRECAO_MEIA_PX, 9);
  });

  it('sem seleção ou só hover não há seta', () => {
    expect(slabSelectionOps(projeto(), 'lv_0', [], 's', LIGHT, VIEW).strokes.filter((s) => s.role === 'slab-direction-arrow')).toHaveLength(0);
    expect(slabSelectionOps(projeto(), 'lv_0', [], null, LIGHT, VIEW).strokes.filter((s) => s.role === 'slab-direction-arrow')).toHaveLength(0);
  });
});
