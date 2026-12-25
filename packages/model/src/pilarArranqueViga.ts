/**
 * Concreto disponível para o arranque do pilar que nasce em viga: a UNIÃO das vigas que se encontram sob ele. O
 * cobrimento vale nas faces externas da união, não nas faces internas entre uma viga e outra.
 */
import type { Vec2 } from '@hestia/geom';

/** Uma viga sob o pilar, já resolvida em planta e em cota. */
export interface VigaDeArranque {
  poly: Vec2[];
  /** Fundo da viga (m). */
  z0: number;
  /** Topo da viga (m). */
  z1: number;
  /** Cobrimento da viga (m). */
  cobrimento: number;
  /** Do fundo da viga até a face de cima da armadura inferior (m): o pé da espera assenta acima disso. */
  profundidadeBaixo: number;
  /** Eixo (tangente) e normal no ponto do pilar. */
  u: Vec2;
  n: Vec2;
}

/** Pé já colocado, para o seguinte não ocupar o mesmo lugar. */
export interface PeDeArranque {
  a: Vec2;
  b: Vec2;
  z: number;
  raio: number;
}

const TOL = 1e-6;

function distanciaAoSegmento(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** O ponto está dentro do contorno ou sobre a borda dele. */
export function noContorno(p: Vec2, poly: readonly Vec2[]): boolean {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (distanciaAoSegmento(p, a, b) <= TOL) return true;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

/** O disco (centro `p`, raio `r`) cabe inteiro na união das vigas. */
export function discoNaUniao(p: Vec2, r: number, vigas: readonly VigaDeArranque[]): boolean {
  const coberto = (q: Vec2): boolean => vigas.some((v) => noContorno(q, v.poly));
  if (!coberto(p)) return false;
  const raio = Math.max(0, r - 1e-5);
  for (let i = 0; i < 24; i++) {
    const t = (i * Math.PI) / 12;
    if (!coberto({ x: p.x + raio * Math.cos(t), y: p.y + raio * Math.sin(t) })) return false;
  }
  return true;
}

/** Maior trecho (até `limite`) andando de `inicio` em `dir` com o disco de raio `margem` dentro da união. */
export function alcanceNaUniao(inicio: Vec2, dir: Vec2, vigas: readonly VigaDeArranque[], margem: number, limite: number): number {
  const passo = 0.002;
  let ultimo = 0;
  for (let d = passo; d <= limite + 1e-9; d += passo) {
    if (!discoNaUniao({ x: inicio.x + dir.x * d, y: inicio.y + dir.y * d }, margem, vigas)) break;
    ultimo = d;
  }
  return ultimo;
}

/** Distância em planta entre dois trechos (zero quando se cruzam). */
function distanciaEntreTrechos(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  const lado = (o: Vec2, p: Vec2, q: Vec2): number => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  if (lado(a, b, c) * lado(a, b, d) < -1e-12 && lado(c, d, a) * lado(c, d, b) < -1e-12) return 0;
  return Math.min(distanciaAoSegmento(a, c, d), distanciaAoSegmento(b, c, d), distanciaAoSegmento(c, a, b), distanciaAoSegmento(d, a, b));
}

/** O pé colide com outro já colocado (mesma cota e eixos mais perto que a soma dos raios). */
export function peColide(pe: PeDeArranque, colocados: readonly PeDeArranque[]): boolean {
  return colocados.some((o) => {
    const soma = pe.raio + o.raio;
    return Math.abs(pe.z - o.z) < soma - 1e-6 && distanciaEntreTrechos(pe.a, pe.b, o.a, o.b) < soma - 1e-6;
  });
}
