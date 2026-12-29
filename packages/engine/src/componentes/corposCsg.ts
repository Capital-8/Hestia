import { corposCorteWasmCarregado, subtrairMalhaCorposWasm } from '@hestia/geom';
import type { Malha } from './malha.ts';
import { subtrairSolidos } from './solidoSubtracao.ts';

/* Subtração de malhas fechadas: `subtrairMalha(a, b)` = A − B. */

const EPS = 1e-7;

type V3 = [number, number, number];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** AABB da malha `[minX, minY, minZ, maxX, maxY, maxZ]`, ou `null` se vazia. */
function caixaDaMalha(m: Malha): [number, number, number, number, number, number] | null {
  if (m.positions.length < 3) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < m.positions.length; i += 3) {
    const x = m.positions[i]!, y = m.positions[i + 1]!, z = m.positions[i + 2]!;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return [minX, minY, minZ, maxX, maxY, maxZ];
}

/** True quando as caixas envolventes de `a` e `b` se sobrepõem (com folga EPS para tocar/cortar). */
export function caixasSobrepoem(a: Malha, b: Malha): boolean {
  const ca = caixaDaMalha(a);
  const cb = caixaDaMalha(b);
  if (!ca || !cb) return false;
  return ca[3] > cb[0] - EPS && ca[0] < cb[3] + EPS
    && ca[4] > cb[1] - EPS && ca[1] < cb[4] + EPS
    && ca[5] > cb[2] - EPS && ca[2] < cb[5] + EPS;
}

/** A − B. Qualquer entrada vazia devolve A copiada sem cortes. Usa Rust/Wasm quando carregado; `forcarTs` ignora o Wasm. */
export function subtrairMalha(a: Malha, b: Malha, forcarTs = false): Malha {
  if (!forcarTs && corposCorteWasmCarregado() && a.indices.length > 0 && b.indices.length > 0) {
    const r = subtrairMalhaCorposWasm(a.positions, a.normals, a.indices, b.positions, b.normals, b.indices);
    if (r) {
      return {
        positions: r.positions,
        normals: r.normals,
        indices: r.indices,
        pecaDoTriangulo: new Array<number>(r.indices.length / 3).fill(0),
      };
    }
  }
  const r = subtrairSolidos(a, b);
  return { ...r, pecaDoTriangulo: new Array<number>(r.indices.length / 3).fill(0) };
}

/** Volume (em metros cúbicos) de uma malha fechada pela soma dos tetraedros com sinal; vale para a saída de `subtrairMalha`. */
export function volumeDaMalha(m: Malha): number {
  let v = 0;
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const g = (k: number): V3 => [m.positions[m.indices[t + k]! * 3]!, m.positions[m.indices[t + k]! * 3 + 1]!, m.positions[m.indices[t + k]! * 3 + 2]!];
    v += dot(g(0), cross(g(1), g(2))) / 6;
  }
  return v;
}
