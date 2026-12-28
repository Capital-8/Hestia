import type { Vec2 } from '@hestia/geom';
import { isComponent, isWall, type Id, type Project } from '@hestia/model';
import { contornoDoElemento, type Contorno } from './ancoras.ts';

/*
 * Medidas livres ao redor de uma peça: de cada face da caixa dela até a primeira parede ou peça à frente. São as cotas que
 * aparecem ao selecionar; digitar um valor move a peça.
 */

export interface MedidaVizinho {
  /** Da face da peça (a) até o vizinho (b), em planta. */
  a: Vec2;
  b: Vec2;
  z: number;
  /** Direção unitária de a para b. */
  dir: Vec2;
  /** Distância (m). */
  valor: number;
}

const MIN = 0.005;
const MAX = 8;

function distanciaNoRaio(o: Vec2, d: Vec2, p: Vec2, q: Vec2): number | null {
  const sx = q.x - p.x;
  const sy = q.y - p.y;
  const den = d.x * sy - d.y * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((p.x - o.x) * sy - (p.y - o.y) * sx) / den;
  const u = ((p.x - o.x) * d.y - (p.y - o.y) * d.x) / den;
  return t >= 0 && u >= -1e-6 && u <= 1 + 1e-6 ? t : null;
}

const porProjeto = new WeakMap<Project, Map<Id, Contorno[]>>();

/** Contornos de paredes e peças do nível, guardados por versão do projeto. */
function obstaculos(p: Project, levelId: Id): Contorno[] {
  let niveis = porProjeto.get(p);
  if (!niveis) porProjeto.set(p, (niveis = new Map()));
  let lista = niveis.get(levelId);
  if (!lista) {
    lista = [];
    for (const e of Object.values(p.elements)) {
      if ((isWall(e) || isComponent(e)) && e.levelId === levelId) lista.push(...contornoDoElemento(p, e.id));
    }
    niveis.set(levelId, lista);
  }
  return lista;
}

/** Até quatro medidas (frente, fundo e lados) do componente `id`. */
export function medidasVizinhos(p: Project, id: Id): MedidaVizinho[] {
  const c = p.elements[id];
  const meu = contornoDoElemento(p, id)[0];
  if (!isComponent(c) || !meu || meu.ring.length !== 4) return [];
  const fora = new Set<Id>([id, ...(c.caixaId ? [c.caixaId] : [])]);
  const outros = obstaculos(p, c.levelId).filter((o) => !fora.has(o.id) && o.z0 < meu.z1 - 1e-3 && o.z1 > meu.z0 + 1e-3);
  const cx = meu.ring.reduce((s, q) => s + q.x, 0) / 4;
  const cy = meu.ring.reduce((s, q) => s + q.y, 0) / 4;
  const out: MedidaVizinho[] = [];
  for (let i = 0; i < 4; i++) {
    const a = meu.ring[i]!;
    const b = meu.ring[(i + 1) % 4]!;
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const len = Math.hypot(m.x - cx, m.y - cy);
    if (len < 1e-6) continue;
    const dir = { x: (m.x - cx) / len, y: (m.y - cy) / len };
    let melhor = MAX;
    for (const o of outros) {
      for (let j = 0; j < o.ring.length; j++) {
        const t = distanciaNoRaio(m, dir, o.ring[j]!, o.ring[(j + 1) % o.ring.length]!);
        if (t !== null && t < melhor) melhor = t;
      }
    }
    if (melhor > MIN && melhor < MAX) out.push({ a: m, b: { x: m.x + dir.x * melhor, y: m.y + dir.y * melhor }, z: meu.z0, dir, valor: melhor });
  }
  return out;
}
