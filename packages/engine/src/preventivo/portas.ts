import type { Vec2 } from '@hestia/geom';
import { isOpening, type Id, type Project } from '@hestia/model';
import { levelFrames, openingGeometry } from '../resolve.ts';

/*
 * Portas do nível em forma simples para o preventivo (caminhamento, rota de fuga e placas): centro, direção ao longo da parede,
 * normal, vão e espessura. Metros no modelo; larguras também em mm porque as notas do preventivo são em mm. Não lança.
 */

export interface PortaDoNivel {
  id: Id;
  hostId: Id;
  centro: Vec2;
  /** Direção ao longo da parede. */
  u: Vec2;
  /** Normal à parede. */
  n: Vec2;
  /** Largura da porta (mm): a do tipo, sem a folga do vão bruto. */
  larguraMm: number;
  /** Vão bruto (m): o furo na parede. */
  vao: number;
  /** Espessura da parede (m). */
  espessura: number;
  /** Altura da porta (mm) e peitoril/soleira (mm) para a placa sobre porta. */
  alturaMm: number;
  peitorilMm: number;
}

/** Portas (só `door`) do nível. Nível sem paredes ou porta sem parede válida ficam de fora. */
export function portasDoNivel(p: Project, nivelId: Id): PortaDoNivel[] {
  const out: PortaDoNivel[] = [];
  try {
    const frames = new Map(levelFrames(p, nivelId).map((f) => [f.wall.id, f] as const));
    for (const o of Object.values(p.elements)) {
      if (!isOpening(o) || o.kind !== 'door') continue;
      const f = frames.get(o.hostId);
      if (!f) continue;
      const g = openingGeometry(p, o, f);
      out.push({ id: o.id, hostId: o.hostId, centro: g.center, u: g.u, n: g.n, larguraMm: g.width * 1000, vao: g.roughWidth, espessura: g.thickness, alturaMm: g.height * 1000, peitorilMm: g.sill * 1000 });
    }
  } catch {
    return out;
  }
  return out;
}

/** Porta cujo vão (com folga de `tolerancia` m) contém o ponto; a mais próxima do centro quando há mais de uma. */
export function portaNoPonto(p: Project, nivelId: Id, q: Vec2, tolerancia = 0.3): PortaDoNivel | null {
  let melhor: { porta: PortaDoNivel; d: number } | null = null;
  for (const porta of portasDoNivel(p, nivelId)) {
    const dx = q.x - porta.centro.x;
    const dy = q.y - porta.centro.y;
    const ao = dx * porta.u.x + dy * porta.u.y;
    const atravesso = dx * porta.n.x + dy * porta.n.y;
    if (Math.abs(ao) > porta.vao / 2 + tolerancia || Math.abs(atravesso) > porta.espessura / 2 + tolerancia) continue;
    const d = Math.hypot(dx, dy);
    if (!melhor || d < melhor.d) melhor = { porta, d };
  }
  return melhor?.porta ?? null;
}
