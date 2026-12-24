import { describe, expect, it, vi } from 'vitest';
import { PlanFrame, type PlanFrameUpdate } from './planFrame.ts';
import { LIGHT } from './types.ts';
import type { Viewport } from '../viewport.ts';
import { ModelScene } from '../model3d/scene3d.ts';

function vista(cx: number, cy: number, zoom = 40): Viewport {
  return { cx, cy, zoom, width: 800, height: 600 };
}

describe('PlanFrame caminho rápido de câmera', () => {
  it('reaproveita camadas durante pan/zoom dentro da mesma grade e sem cruzar limiar', () => {
    const sink = { setSlot: vi.fn(), setBackground: vi.fn() };
    const pf = new PlanFrame(sink);
    const geometry = vi.fn(() => ({
      fills: [],
      strokes: [],
      labels: [{ at: { x: 1, y: 2 }, text: '2,00', papel: { escala: 50, fontMm: 2.5 } }],
      limiares: [20, 80],
    }));
    const base: PlanFrameUpdate = {
      v: vista(0, 0, 40),
      theme: LIGHT,
      gpu: true,
      showGrid: true,
      geometryKey: 'g1',
      overlayKey: 'o1',
      geometry,
      overlay: () => ({ fills: [], strokes: [], labels: [] }),
    };

    expect(pf.podeApenasMoverCamera(vista(0, 0, 40), true, LIGHT.bg, LIGHT)).toBe(false);
    pf.update(base);
    expect(geometry).toHaveBeenCalledTimes(1);

    // Pan curto e zoom dentro de [20, 80) mantém a mesma assinatura e grade coberta.
    expect(pf.podeApenasMoverCamera(vista(1, 0.5, 45), true, LIGHT.bg, LIGHT)).toBe(true);
    pf.atualizarRotulosDoZoom(50);
    expect(pf.labels[0]?.fontPx).toBeCloseTo(2.5 * (50 / 1000) * 50, 5);

    // Cruzar limiar de detalhe ou trocar tema obriga refazer.
    expect(pf.podeApenasMoverCamera(vista(0, 0, 120), true, LIGHT.bg, LIGHT)).toBe(false);
    expect(pf.podeApenasMoverCamera(vista(0, 0, 40), true, '#000000', LIGHT)).toBe(false);
    expect(pf.podeApenasMoverCamera(vista(0, 0, 40), false, LIGHT.bg, LIGHT)).toBe(false);
  });
});

describe('ModelScene revisão de LOD adiada durante movimento', () => {
  it('aceita callback cameraEmMovimento sem lançar', () => {
    const ms = new ModelScene();
    ms.cameraEmMovimento = () => true;
    expect(ms.cameraEmMovimento()).toBe(true);
    ms.dispose();
  });
});
