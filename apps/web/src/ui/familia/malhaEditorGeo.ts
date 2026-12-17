import { mapaDeArestas, type MalhaControle, type ModoSelecaoMalha, type Vec3 } from '@hestia/model';
import type { CorpoResolvido } from '@hestia/engine';

/*
 * Geometria PURA do editor de malha: do quadro do corpo (origem + rotação, em metros na família) aos pontos da gaiola, e a
 * escolha do elemento sob o ponteiro a partir de pontos já projetados na tela. Sem DOM, three nem store: testável direto.
 */

export interface QuadroMalha {
  /** Origem do corpo na família (m). */
  origem: Vec3;
  /** Matriz 3×3 em ordem de linha (9 números): família = R · local + origem. */
  rotacao: readonly number[];
  /** Largura, profundidade e altura do corpo (m): escala do espaço normalizado. */
  dimensoes: Vec3;
}

export interface PontoTela {
  x: number;
  y: number;
  /** Profundidade (menor = mais perto da câmera). */
  z: number;
}

const IDENTIDADE = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function r(q: QuadroMalha, k: number): number {
  return q.rotacao[k] ?? IDENTIDADE[k] ?? 0;
}

/** Quadro do corpo editável resolvido (a primeira cópia), ou `null` se o corpo não resolveu. */
export function quadroDoCorpoResolvido(corpo: CorpoResolvido | undefined): QuadroMalha | null {
  if (corpo === undefined || corpo.forma.tipo !== 'malha') return null;
  const f = corpo.forma;
  return { origem: [corpo.origem[0], corpo.origem[1], corpo.origem[2]], rotacao: corpo.rotacao, dimensoes: [f.largura, f.profundidade, f.altura] };
}

/** Ponto normalizado → família (m). */
export function paraFamilia(q: QuadroMalha, p: Vec3): Vec3 {
  const x = p[0] * q.dimensoes[0];
  const y = p[1] * q.dimensoes[1];
  const z = p[2] * q.dimensoes[2];
  return [
    r(q, 0) * x + r(q, 1) * y + r(q, 2) * z + q.origem[0],
    r(q, 3) * x + r(q, 4) * y + r(q, 5) * z + q.origem[1],
    r(q, 6) * x + r(q, 7) * y + r(q, 8) * z + q.origem[2],
  ];
}

/** Deslocamento na família (m) → deslocamento normalizado (inversa da rotação, depois divide pelas medidas). */
export function deltaParaNormalizado(q: QuadroMalha, d: Vec3): Vec3 {
  const lx = r(q, 0) * d[0] + r(q, 3) * d[1] + r(q, 6) * d[2];
  const ly = r(q, 1) * d[0] + r(q, 4) * d[1] + r(q, 7) * d[2];
  const lz = r(q, 2) * d[0] + r(q, 5) * d[1] + r(q, 8) * d[2];
  return [q.dimensoes[0] > 0 ? lx / q.dimensoes[0] : 0, q.dimensoes[1] > 0 ? ly / q.dimensoes[1] : 0, q.dimensoes[2] > 0 ? lz / q.dimensoes[2] : 0];
}

/** Todos os vértices de controle na família (m), em lista plana. */
export function pontosNaFamilia(m: MalhaControle, q: QuadroMalha): number[] {
  const out: number[] = [];
  for (let i = 0; i + 2 < m.vertices.length; i += 3) out.push(...paraFamilia(q, [m.vertices[i]!, m.vertices[i + 1]!, m.vertices[i + 2]!]));
  return out;
}

/** Centro (família, m) de um conjunto de vértices; vazio = origem do corpo. */
export function centroNaFamilia(m: MalhaControle, q: QuadroMalha, vertices: readonly number[]): Vec3 {
  if (vertices.length === 0) return q.origem;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const v of vertices) {
    x += m.vertices[v * 3] ?? 0;
    y += m.vertices[v * 3 + 1] ?? 0;
    z += m.vertices[v * 3 + 2] ?? 0;
  }
  const n = vertices.length;
  return paraFamilia(q, [x / n, y / n, z / n]);
}

function distanciaAoSegmento(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const c = dx * dx + dy * dy;
  const t = c < 1e-9 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / c));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function dentroDoPoligono(px: number, py: number, pts: readonly PontoTela[]): boolean {
  let dentro = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

export const RAIO_VERTICE_PX = 14;
export const RAIO_ARESTA_PX = 10;

/**
 * Elemento do modo `modo` sob (px, py): o vértice mais perto (até 12 px), a aresta mais perto (até 8 px) ou a face da frente
 * que contém o ponto. `telas[i]` é o vértice `i` projetado (null = atrás da câmera). Devolve o id como texto ou `null`.
 */
export function escolherElemento(m: MalhaControle, modo: ModoSelecaoMalha, telas: ReadonlyArray<PontoTela | null>, px: number, py: number): string | null {
  if (modo === 'vertice') {
    let id = -1;
    let dMelhor = Infinity;
    let zMelhor = Infinity;
    for (let i = 0; i < telas.length; i++) {
      const t = telas[i];
      if (t === null || t === undefined) continue;
      const d = Math.hypot(t.x - px, t.y - py);
      if (d > RAIO_VERTICE_PX) continue;
      if (id < 0 || d < dMelhor - 2 || (Math.abs(d - dMelhor) <= 2 && t.z < zMelhor)) {
        id = i;
        dMelhor = d;
        zMelhor = t.z;
      }
    }
    return id < 0 ? null : String(id);
  }
  if (modo === 'aresta') {
    let id: string | null = null;
    let dMelhor = Infinity;
    let zMelhor = Infinity;
    for (const [chave, info] of mapaDeArestas(m)) {
      const a = telas[info.a];
      const b = telas[info.b];
      if (a === null || a === undefined || b === null || b === undefined) continue;
      const d = distanciaAoSegmento(px, py, a.x, a.y, b.x, b.y);
      if (d > RAIO_ARESTA_PX) continue;
      const z = (a.z + b.z) / 2;
      if (id === null || d < dMelhor - 2 || (Math.abs(d - dMelhor) <= 2 && z < zMelhor)) {
        id = chave;
        dMelhor = d;
        zMelhor = z;
      }
    }
    return id;
  }
  let id = -1;
  let zMelhor = Infinity;
  for (let fi = 0; fi < m.faces.length; fi++) {
    const pts: PontoTela[] = [];
    for (const v of m.faces[fi]!) {
      const t = telas[v];
      if (t !== null && t !== undefined) pts.push(t);
    }
    if (pts.length !== m.faces[fi]!.length || !dentroDoPoligono(px, py, pts)) continue;
    const z = pts.reduce((s, p) => s + p.z, 0) / pts.length;
    if (z < zMelhor) {
      id = fi;
      zMelhor = z;
    }
  }
  return id < 0 ? null : String(id);
}

/** Arredonda ao múltiplo de `passoMm` (mm), dado em metros; devolve metros. */
export function arredondarM(valorM: number, passoMm: number): number {
  const v = Math.round((valorM * 1000) / passoMm) * passoMm;
  return (v === 0 ? 0 : v) / 1000;
}
