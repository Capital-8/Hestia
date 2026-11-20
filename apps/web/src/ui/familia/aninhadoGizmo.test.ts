import { describe, expect, it } from 'vitest';
import { alvoGizmoDoAninhado } from './aninhadoGizmo.ts';

describe('alvoGizmoDoAninhado', () => {
  it('converte a caixa de mm para metros e fixa a posição na origem da família', () => {
    const alvo = alvoGizmoDoAninhado({ id: 'a', min: [100, 200, 0], max: [500, 700, 700] });
    expect(alvo.id).toBe('a');
    expect(alvo.x).toBe(0);
    expect(alvo.y).toBe(0);
    expect(alvo.z).toBe(0);
    expect(alvo.rotation).toBe(0);
    expect(alvo.mirrored).toBe(false);
    expect(alvo.caixa.min[0]).toBeCloseTo(0.1, 6);
    expect(alvo.caixa.min[1]).toBeCloseTo(0.2, 6);
    expect(alvo.caixa.min[2]).toBeCloseTo(0, 6);
    expect(alvo.caixa.max[0]).toBeCloseTo(0.5, 6);
    expect(alvo.caixa.max[1]).toBeCloseTo(0.7, 6);
    expect(alvo.caixa.max[2]).toBeCloseTo(0.7, 6);
  });

  it('medidas em mm são as arestas da caixa e nada é editável', () => {
    const alvo = alvoGizmoDoAninhado({ id: 'a', min: [100, 200, 0], max: [500, 700, 700] });
    expect(alvo.Lmm).toBe(400);
    expect(alvo.Pmm).toBe(500);
    expect(alvo.Amm).toBe(700);
    expect(alvo.editavelL).toBe(false);
    expect(alvo.editavelA).toBe(false);
    expect(alvo.editavelP).toBe(false);
  });
});
