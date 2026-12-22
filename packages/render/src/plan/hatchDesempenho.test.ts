import { describe, expect, it } from 'vitest';
import type { Polygon } from '@hestia/geom';
import { hatchSegments } from './hatch.ts';
import { montarLotesAgrupados } from './lotesGpu.ts';
import { hatchTexture } from './hatchTexture.ts';
import { hatchPartsOf } from '../sheet/hatch.ts';
import type { FillOp } from './types.ts';

/** 400 trechos de parede de 3 m × 0,15 m, metade de brita (41 famílias) e metade de concreto (13). */
const paredes: FillOp[] = Array.from({ length: 400 }, (_, i): FillOp => {
  const x = (i % 20) * 4;
  const y = Math.floor(i / 20);
  const polygon: Polygon = [[{ x, y }, { x: x + 3, y }, { x: x + 3, y: y + 0.15 }, { x, y: y + 0.15 }]];
  return { polygons: [polygon], color: '#cccccc', alpha: 1, hatch: { kind: i % 2 ? 'gravel' : 'concrete', color: '#333333' } };
});

describe('400 elementos hachurados', () => {
  it('na GPU só os contornos triangulados entram no buffer (nenhum traço gerado na CPU)', () => {
    const t = performance.now();
    const lotes = montarLotesAgrupados(paredes, []);
    expect(performance.now() - t).toBeLessThan(1000);
    const hachura = lotes.filter((l) => l.hatch);
    expect(hachura.reduce((n, l) => n + l.pos.length / 3, 0)).toBe(400 * 4);
    expect(hatchTexture('gravel')).toBe(hatchTexture('gravel'));
  });

  it('em CPU os traços são gerados uma vez por contorno e reusados', () => {
    let t = performance.now();
    const primeira = paredes.map((f) => hatchSegments(f.polygons[0]!, f.hatch!.kind, 0.05));
    expect(performance.now() - t).toBeLessThan(8000);
    t = performance.now();
    paredes.forEach((f, i) => expect(hatchSegments(f.polygons[0]!, f.hatch!.kind, 0.05)).toBe(primeira[i]));
    expect(performance.now() - t).toBeLessThan(500);
  });

  it('a folha gera as 400 hachuras em tempo folgado', () => {
    const t = performance.now();
    for (const f of paredes) {
      // 1:100: o metro vale 10 mm de papel.
      const polys = f.polygons.map((p) => p.map((r) => r.map((q) => ({ x: q.x * 10, y: q.y * 10 }))));
      hatchPartsOf(polys, f.hatch!.kind, '#000000');
    }
    expect(performance.now() - t).toBeLessThan(8000);
  });
});
