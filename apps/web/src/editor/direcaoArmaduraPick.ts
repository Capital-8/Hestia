import { closestOnSegment, dist, type Vec2 } from '@hestia/geom';
import {
  direcaoPelaBorda,
  direcaoPelaViga,
  findBeamType,
  isBeam,
  isSlab,
  type DirecaoArmaduraLaje,
  type Id,
  type Project,
} from '@hestia/model';

/** Referência escolhida no desenho para alinhar a direção da armadura: uma borda do contorno ou uma viga. */
export type AlvoDirecaoArmadura = { tipo: 'borda'; borda: number } | { tipo: 'viga'; vigaId: Id };

const distanciaAoSegmento = (q: Vec2, a: Vec2, b: Vec2): number => dist(q, closestOnSegment(q, a, b));

/** A borda da laje ou a viga mais próxima do clique, dentro da tolerância (m); null se o clique não acerta nenhuma. */
export function acharAlvoDirecaoArmadura(project: Project, slabId: Id, at: Vec2, tol: number): AlvoDirecaoArmadura | null {
  const slab = project.elements[slabId];
  if (!isSlab(slab)) return null;
  let melhor: { alvo: AlvoDirecaoArmadura; custo: number } | null = null;
  const r = slab.boundary;
  for (let i = 0; i < r.length; i++) {
    const a = r[i]!;
    const b = r[(i + 1) % r.length]!;
    const d = distanciaAoSegmento(at, a, b);
    if (d <= tol && (!melhor || d < melhor.custo)) melhor = { alvo: { tipo: 'borda', borda: i }, custo: d };
  }
  for (const e of Object.values(project.elements)) {
    if (!isBeam(e) || e.levelId !== slab.levelId) continue;
    const d = Math.max(0, distanciaAoSegmento(at, e.a, e.b) - findBeamType(project, e.typeId).width / 2);
    if (d <= tol && (!melhor || d < melhor.custo)) melhor = { alvo: { tipo: 'viga', vigaId: e.id }, custo: d };
  }
  return melhor?.alvo ?? null;
}

/** Direção do modelo para o alvo escolhido, ou null quando a referência não tem geometria válida. */
export function direcaoDoAlvoArmadura(
  project: Project,
  slabId: Id,
  alvo: AlvoDirecaoArmadura,
): DirecaoArmaduraLaje | null {
  const slab = project.elements[slabId];
  if (!isSlab(slab)) return null;
  return alvo.tipo === 'borda' ? direcaoPelaBorda(slab, alvo.borda) : direcaoPelaViga(project, alvo.vigaId);
}
