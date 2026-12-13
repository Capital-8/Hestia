import { dist, dot, norm, perp, sub, type Vec2 } from '@hestia/geom';
import type { WallFrame } from '@hestia/engine';

/**
 * Mapeamento único entre o desenho da vista de corte/elevação — pares `(t, z)`, com `t` ao longo da linha de corte e `z`
 * a cota absoluta — e o modelo em planta (x, y). É a base comum das ferramentas que desenham na vista: Porta/Janela
 * (posição ao longo da parede), Viga (pontos no plano do corte) e as alças de altura (cota do elemento).
 *
 * A tela continua sendo responsabilidade do app (`screenToWorld`/`worldToScreen` com o `Viewport` da vista); aqui fica
 * só a parte que é do modelo. As duas conversões juntas formam o mapeamento tela <-> modelo:
 *
 *  tela --(Viewport)--> (t, z) --(este módulo)--> ponto em planta
 *
 *  · `mundoDoPlano`: ponto do plano da vista (z do desenho é a cota; a planta só precisa de x, y).
 *  · `tDoMundo` / `profundidadeDoMundo`: projeção de um ponto de planta no plano da vista.
 *  · `offsetNaParede` / `tDaParede`: a posição ao longo do eixo da parede e a volta para `t`.
 */
export interface PlanoCorte {
  a: Vec2;
  b: Vec2;
  /** Direção unitária a→b. */
  u: Vec2;
  /** Normal à esquerda de a→b (o lado para onde a vista olha). */
  n: Vec2;
  /** Comprimento da linha de corte (m). */
  length: number;
}

/** Plano da vista a partir da linha `a→b` (0.2.9: corte e elevação usam o mesmo referencial). */
export function planoDaVista(linha: { a: Vec2; b: Vec2 }): PlanoCorte | null {
  const d = sub(linha.b, linha.a);
  const length = Math.hypot(d.x, d.y);
  if (!(length > 1e-9) || !Number.isFinite(length)) return null;
  const u = norm(d);
  return { a: linha.a, b: linha.b, u, n: perp(u), length };
}

/** Ponto de planta correspondente ao `t` do desenho (no plano da vista). */
export function mundoDoPlano(plano: PlanoCorte, t: number): Vec2 {
  return { x: plano.a.x + plano.u.x * t, y: plano.a.y + plano.u.y * t };
}

/** `t` do desenho para um ponto de planta (projeção sobre a linha de corte). */
export function tDoMundo(plano: PlanoCorte, ponto: Vec2): number {
  return dot(sub(ponto, plano.a), plano.u);
}

/** Profundidade (positiva no lado para onde a vista olha) de um ponto de planta em relação ao plano. */
export function profundidadeDoMundo(plano: PlanoCorte, ponto: Vec2): number {
  return dot(sub(ponto, plano.a), plano.n);
}

/**
 * Posição ao longo do eixo da parede (`offset` do vão) que corresponde ao `t` clicado.
 *
 * A parede vista de frente (elevação) corre ao longo da linha: o `offset` é a projeção direta do `t`. A parede cortada
 * (perpendicular à linha) aparece de perfil e todo o `t` visível é o mesmo: vale a interseção do raio de visada com o
 * eixo, que põe o vão exatamente onde o plano atravessa a parede. O resultado é a mesma conta nos dois casos.
 */
export function offsetNaParede(plano: PlanoCorte, frame: Pick<WallFrame, 'a' | 'b' | 'u'> | { a: Vec2; b: Vec2; u: Vec2 }, t: number): number {
  const q = mundoDoPlano(plano, t);
  const den = frame.u.x * plano.n.y - frame.u.y * plano.n.x;
  if (Math.abs(den) > 1e-9) {
    const d = sub(q, frame.a);
    return (d.x * plano.n.y - d.y * plano.n.x) / den;
  }
  // Paralela: projeção no eixo da parede (u unitário).
  return dot(q, frame.u) - dot(frame.a, frame.u);
}

/** `t` do desenho para uma posição `offset` ao longo do eixo da parede (prévia do vão na vista). */
export function tDaParede(plano: PlanoCorte, frame: Pick<WallFrame, 'a' | 'u'> | { a: Vec2; u: Vec2 }, offset: number): number {
  return tDoMundo(plano, { x: frame.a.x + frame.u.x * offset, y: frame.a.y + frame.u.y * offset });
}

/** Distância em planta entre dois `t` da vista (comprimento aparente de um trecho no plano). */
export function comprimentoNoPlano(plano: PlanoCorte, t0: number, t1: number): number {
  return dist(mundoDoPlano(plano, t0), mundoDoPlano(plano, t1));
}
