import type { Vec2 } from '@hestia/geom';
import { cobre, oclusor, recortar } from '../../packages/render/src/vegetacao/desenho2d/recorte.ts';
import type { Camada } from './camadas.mts';
import { simplificar } from './contorno.mts';
import { eixoDoTubo, type Planta3d, type V3 } from './malha.mts';
import type { Vista } from './vista.mts';

/**
 * A madeira como ela é no modelo: cada tronco e galho com corpo vira as suas duas bordas, e o conjunto é unido (uma borda
 * dentro de outra peça some). Quem desenha por cima (a copa) esconde o que fica lá dentro.
 */
export function madeira(p: Planta3d, v: Vista, d: number): Camada {
  const H = p.g.boundsMax[2];
  // raízes rentes ao chão ficam de fora: viravam riscos soltos ao pé do tronco
  const tubos = p.pecas.filter((q) => q.slot === 'casca').map((q) => eixoDoTubo(p, q)).filter((t) => t.pts.length > 1 && Math.max(...t.pts.map((q) => q[2])) > H * 0.06);
  const grosso = Math.max(...tubos.map((t) => t.raios[0]!), 0);
  const comp = (t: { pts: V3[] }): number => t.pts.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - t.pts[i]![0], q[1] - t.pts[i]![1], q[2] - t.pts[i]![2]), 0);
  const pecas = tubos.filter((t) => t.raios[0]! > grosso * 0.22 && comp(t) > H * 0.08).map((t) => {
    const eixo = t.pts.map((q) => v.projetar(q));
    // as duas bordas, perpendiculares ao eixo projetado
    const borda = (lado: number): Vec2[] => simplificar(eixo.map((c, i) => {
      const a = eixo[Math.max(0, i - 1)]!;
      const b = eixo[Math.min(eixo.length - 1, i + 1)]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const r = t.raios[i]! * 0.95;
      return { x: c.x - (lado * (b.y - a.y) * r) / l, y: c.y + (lado * (b.x - a.x) * r) / l };
    }), H * 0.003);
    const e = borda(1);
    const f = borda(-1);
    return { e, f, mascara: oclusor([[...e, ...[...f].reverse()]]) };
  });
  const linhas = pecas.flatMap((q, i) => {
    const outras = pecas.filter((_, j) => j !== i).map((o) => o.mascara);
    return [q.e, q.f].flatMap((l) => recortar(l, false, outras, (x, y) => outras.some((o) => cobre(o, x, y))) ?? [l]);
  });
  return { d, mascaras: pecas.map((q) => q.mascara.aneis[0] as Vec2[]), linhas };
}
