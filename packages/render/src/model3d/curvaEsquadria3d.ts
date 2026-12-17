import * as THREE from 'three';
import { cordaMaximaCurva, curvarPontoNoVao, type CurvaDoVao, type OpeningGeometry } from '@hestia/engine';
import type { Project } from '@hestia/model';
import type { OpeningPiece } from './openingParts.ts';

/**
 * Esquadria curva (0.3.0): em parede em arco (só curva ou curva e inclinada) o batente, a folha e o vidro são varridos ao
 * longo do arco, em vez de caixas retas tangentes. A peça é montada como sempre no referencial do vão (x ao longo da
 * tangente no centro do vão, y na normal, z a partir do peitoril); em parede inclinada ela passa antes pelo referencial da
 * inclinação (`ref`). Depois cada vértice vai ao arco com a mesma lei do furo do sólido da parede: ao longo do arco, o
 * ângulo é `x / R_z` (R_z = R + k·Y_médio, o raio da superfície média na cota do ponto, com o alargamento do cone do
 * `tiltMap`) e o raio é `R + k·y`.
 */
export type { CurvaDoVao };

/** Dados da curva do vão: null quando a parede é reta (a esquadria continua em caixas retas). */
export function curvaDoVao(p: Project, g: OpeningGeometry): CurvaDoVao | null {
  if (!g.curve) return null;
  const w = p.elements[g.hostId];
  const tilt = w && w.kind === 'wall' ? w.tilt ?? 0 : 0;
  return { radius: g.curve.arc.radius, k: g.curve.arc.k, tn: Math.tan((tilt * Math.PI) / 180), sill: g.sill, ...(tilt && !g.forma ? { radial: true } : {}) };
}

/** Subdivide as arestas cujo desvio em x passa de `lim`, pelo ponto médio (arestas iguais dividem igual: sem trinca). */
function subdividir(pos: number[], uv: number[] | null, lim: number): { pos: number[]; uv: number[] | null } {
  let tri: number[][] = [];
  for (let i = 0; i < pos.length; i += 9) tri.push(pos.slice(i, i + 9));
  let tuv: number[][] | null = uv ? [] : null;
  if (uv && tuv) for (let i = 0; i < uv.length; i += 6) tuv.push(uv.slice(i, i + 6));
  for (let guarda = 0; guarda < 200000; guarda++) {
    let mudou = false;
    const novoT: number[][] = [];
    const novoU: number[][] | null = tuv ? [] : null;
    for (let t = 0; t < tri.length; t++) {
      const v = tri[t]!;
      const u = tuv ? tuv[t]! : null;
      let melhor = -1;
      let dx = lim;
      for (let e = 0; e < 3; e++) {
        const d = Math.abs(v[((e + 1) % 3) * 3]! - v[e * 3]!);
        if (d > dx) { dx = d; melhor = e; }
      }
      if (melhor < 0) { novoT.push(v); if (novoU && u) novoU.push(u); continue; }
      mudou = true;
      const a = melhor, b = (melhor + 1) % 3, c = (melhor + 2) % 3;
      const mid = [0, 1, 2].map((j) => (v[a * 3 + j]! + v[b * 3 + j]!) / 2);
      const P = (i: number): number[] => v.slice(i * 3, i * 3 + 3);
      novoT.push([...P(a), ...mid, ...P(c)], [...mid, ...P(b), ...P(c)]);
      if (novoU && u) {
        const U = (i: number): number[] => u.slice(i * 2, i * 2 + 2);
        const mu = [0, 1].map((j) => (u[a * 2 + j]! + u[b * 2 + j]!) / 2);
        novoU.push([...U(a), ...mu, ...U(c)], [...mu, ...U(b), ...U(c)]);
      }
    }
    tri = novoT;
    tuv = novoU;
    if (!mudou) break;
  }
  return { pos: tri.flat(), uv: tuv ? tuv.flat() : null };
}

/**
 * Geometria da peça (no referencial local do vão, antes de `ref`) varrida ao longo do arco. O resultado fica no referencial do
 * vão SEM `ref` (a transformação da inclinação já está dentro da curva): quem desenha usa só rotação e posição do vão.
 */
export function curvarGeometria(geo: THREE.BufferGeometry, c: CurvaDoVao, ref: THREE.Matrix4 | null): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (ref) g.applyMatrix4(ref);
  const p0 = g.getAttribute('position');
  const uv0 = g.getAttribute('uv');
  const lim = cordaMaximaCurva(c.radius);
  const { pos, uv } = subdividir(Array.from(p0.array), uv0 ? Array.from(uv0.array) : null, lim);
  for (let i = 0; i < pos.length; i += 3) {
    const q = curvarPontoNoVao(c, pos[i]!, pos[i + 1]!, pos[i + 2]!);
    pos[i] = q[0]; pos[i + 1] = q[1]; pos[i + 2] = q[2];
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i));
  out.computeVertexNormals();
  return out;
}

/** A peça fechada acompanha o arco; a folha aberta (articulada) gira como corpo rígido no referencial reto. */
export const pecaAcompanhaArco = (piece: OpeningPiece): boolean => !piece.hinge;
