import type { Vec2 } from '@hestia/geom';
import type { Id, Project } from '@hestia/model';
import { ancorasDoElemento, contornoDoElemento, type Ancora } from './ancoras.ts';

/*
 * Os pontos de onde se pega a seleção no Mover e no Copiar: uma caixa justa, orientada com a peça (ou em volta do
 * conjunto), com sempre 9 pontos na 3D (8 cantos e o centro) e 5 na planta (4 cantos e o centro).
 */

export interface CaixaDaSelecao {
  /** Quatro cantos em planta, em volta. */
  anel: [Vec2, Vec2, Vec2, Vec2];
  z0: number;
  z1: number;
}

/** Contorno convexo (cadeia monótona). */
function envoltoria(pontos: readonly Vec2[]): Vec2[] {
  const p = [...pontos].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const lado = (o: Vec2, a: Vec2, b: Vec2): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const meia = (lista: readonly Vec2[]): Vec2[] => {
    const out: Vec2[] = [];
    for (const q of lista) {
      while (out.length > 1 && lado(out[out.length - 2]!, out[out.length - 1]!, q) <= 1e-12) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...meia(p), ...meia([...p].reverse())];
}

/** Retângulo de menor área que envolve os pontos (um dos lados acompanha uma aresta do contorno). */
function retanguloJusto(pontos: readonly Vec2[]): CaixaDaSelecao['anel'] {
  const casco = envoltoria(pontos);
  let melhor: CaixaDaSelecao['anel'] | null = null;
  let area = Infinity;
  for (let i = 0; i < casco.length; i++) {
    const a = casco[i]!;
    const b = casco[(i + 1) % casco.length]!;
    const n = Math.hypot(b.x - a.x, b.y - a.y);
    if (n < 1e-9) continue;
    const u = { x: (b.x - a.x) / n, y: (b.y - a.y) / n };
    let [s0, s1, t0, t1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const q of casco) {
      const s = q.x * u.x + q.y * u.y;
      const t = q.y * u.x - q.x * u.y;
      [s0, s1, t0, t1] = [Math.min(s0, s), Math.max(s1, s), Math.min(t0, t), Math.max(t1, t)];
    }
    if ((s1 - s0) * (t1 - t0) >= area - 1e-9) continue;
    area = (s1 - s0) * (t1 - t0);
    const em = (s: number, t: number): Vec2 => ({ x: s * u.x - t * u.y, y: s * u.y + t * u.x });
    melhor = [em(s0, t0), em(s1, t0), em(s1, t1), em(s0, t1)];
  }
  const q = casco[0] ?? { x: 0, y: 0 };
  return melhor ?? [q, q, q, q];
}

const porProjeto = new WeakMap<Project, Map<string, CaixaDaSelecao | null>>();

/** Caixa da seleção na posição atual; null quando nada dela tem lugar no desenho. */
export function caixaDaSelecao(p: Project, ids: readonly Id[]): CaixaDaSelecao | null {
  let guardadas = porProjeto.get(p);
  if (!guardadas) porProjeto.set(p, (guardadas = new Map()));
  const chave = ids.join();
  let caixa = guardadas.get(chave);
  if (caixa !== undefined) return caixa;
  const pontos: Vec2[] = [];
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const id of ids) {
    const prismas = contornoDoElemento(p, id);
    for (const k of prismas) {
      for (const q of k.ring) pontos.push(q);
      z0 = Math.min(z0, k.z0);
      z1 = Math.max(z1, k.z1);
    }
    // Peça sem contorno (só um ponto) entra pelos próprios pontos.
    if (prismas.length === 0) {
      for (const a of ancorasDoElemento(p, id)) {
        pontos.push({ x: a.x, y: a.y });
        z0 = Math.min(z0, a.z);
        z1 = Math.max(z1, a.z);
      }
    }
  }
  caixa = pontos.length ? { anel: retanguloJusto(pontos), z0, z1 } : null;
  guardadas.set(chave, caixa);
  return caixa;
}

/** Os 9 pontos (3D) ou os 5 (planta) da caixa da seleção. Os cantos vêm primeiro: os de baixo, depois os de cima. */
export function pontosDaSelecao(p: Project, ids: readonly Id[], em3d: boolean): Ancora[] {
  const c = caixaDaSelecao(p, ids);
  if (!c) return [];
  const id = ids[0]!;
  const out: Ancora[] = (em3d ? [c.z0, c.z1] : [c.z0]).flatMap((z) => c.anel.map((q) => ({ id, tipo: 'canto' as const, x: q.x, y: q.y, z })));
  const meio = { x: (c.anel[0].x + c.anel[2].x) / 2, y: (c.anel[0].y + c.anel[2].y) / 2 };
  out.push({ id, tipo: 'centro', ...meio, z: em3d ? (c.z0 + c.z1) / 2 : c.z0 });
  return out;
}
