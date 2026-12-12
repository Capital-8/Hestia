import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { dicaSnap3dEmTela } from './tresDPlanoTrabalho.ts';
import type { SegmentoPrevia3D } from '@hestia/tools';

const camera = new PerspectiveCamera(60, 1, 0.1, 100);
camera.position.set(0, 0, 5);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();

describe('dica do traçado 3D', () => {
  it('sem rótulo não mostra dica', () => {
    expect(dicaSnap3dEmTela(camera, { width: 100, height: 100 }, [])).toBeNull();
  });

  it('mostra a porta ativa quando ela tem rótulo', () => {
    const segs: SegmentoPrevia3D[] = [{ a: [0, 0, 0], b: [0, 0, 0], point: [0, 0, 0], portKind: 'ativa', label: 'Porta: topo' }];
    const dica = dicaSnap3dEmTela(camera, { width: 100, height: 100 }, segs);
    expect(dica?.text).toBe('Porta: topo');
    expect(dica?.x).toBeCloseTo(50, 0);
    expect(dica?.y).toBeCloseTo(50, 0);
  });

  it('sem porta ativa, usa a dica do eixo/face/comprimento', () => {
    const segs: SegmentoPrevia3D[] = [{ a: [0, 0, 0], b: [0, 0, 0], point: [0, 0, 0], label: 'No eixo X · 1,50 m' }];
    expect(dicaSnap3dEmTela(camera, { width: 100, height: 100 }, segs)?.text).toBe('No eixo X · 1,50 m');
  });
});
