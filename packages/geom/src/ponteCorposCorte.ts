/**
 * Ponte TypeScript para `corpos_*` de `crates/geom-wasm`:
 * - `subtrairMalhaCorposWasm`: subtração de sólidos A − B
 * - `silhuetaDeAneisWasm`: contorno externo de anéis via `i_overlay`
 * - `cortarEProjetarCorposWasm`: laços 3D por peça e/ou silhueta além do plano em uma única travessia
 *
 * Sem módulo carregado, `corposCorteWasmCarregado()` retorna `false` e o TypeScript continua atendendo.
 */

export interface ExportsCorposCorte {
  abi2_alocar(bytes: number): number;
  abi2_liberar(ptr: number, bytes: number): void;
  corpos_csg_subtrair(
    posAPtr: number, posALen: number,
    norAPtr: number, norALen: number,
    idxAPtr: number, idxALen: number,
    posBPtr: number, posBLen: number,
    norBPtr: number, norBLen: number,
    idxBPtr: number, idxBLen: number,
  ): number;
  corpos_csg_pos_ptr(): number;
  corpos_csg_pos_len(): number;
  corpos_csg_nor_ptr(): number;
  corpos_csg_idx_ptr(): number;
  corpos_csg_idx_len(): number;
  corpos_csg_liberar(): void;
  corpos_silhueta_aneis(ptsPtr: number, ptsLen: number, startsPtr: number, startsLen: number, grade: number): number;
  corpos_sil_coords_ptr(): number;
  corpos_sil_coords_len(): number;
  corpos_sil_starts_ptr(): number;
  corpos_sil_starts_len(): number;
  corpos_alem_dist_min(): number;
  corpos_sil_liberar(): void;
  corpos_cortar_e_projetar(
    posPtr: number, posLen: number,
    idxPtr: number, idxLen: number,
    pecaPtr: number, pecaLen: number,
    paramsPtr: number,
  ): number;
  corpos_lacos_meta_ptr(): number;
  corpos_lacos_meta_len(): number;
  corpos_lacos_coords_ptr(): number;
  corpos_lacos_coords_len(): number;
  corpos_lacos_liberar(): void;
}

interface InstanciaCorpos {
  readonly exports: ExportsCorposCorte;
  readonly memory: WebAssembly.Memory;
}

const EXPORTACOES = [
  'abi2_alocar',
  'abi2_liberar',
  'corpos_csg_subtrair',
  'corpos_csg_pos_ptr',
  'corpos_csg_pos_len',
  'corpos_csg_nor_ptr',
  'corpos_csg_idx_ptr',
  'corpos_csg_idx_len',
  'corpos_csg_liberar',
  'corpos_silhueta_aneis',
  'corpos_sil_coords_ptr',
  'corpos_sil_coords_len',
  'corpos_sil_starts_ptr',
  'corpos_sil_starts_len',
  'corpos_alem_dist_min',
  'corpos_sil_liberar',
  'corpos_cortar_e_projetar',
  'corpos_lacos_meta_ptr',
  'corpos_lacos_meta_len',
  'corpos_lacos_coords_ptr',
  'corpos_lacos_coords_len',
  'corpos_lacos_liberar',
] as const;

let atual: InstanciaCorpos | null = null;

function validar(brutas: WebAssembly.Exports): InstanciaCorpos | null {
  const mem = brutas.memory;
  if (!(mem instanceof WebAssembly.Memory)) return null;
  for (const nome of EXPORTACOES) {
    if (typeof brutas[nome] !== 'function') return null;
  }
  return { exports: brutas as unknown as ExportsCorposCorte, memory: mem };
}

/** Registra uma instância Wasm já existente (compartilhada com `vista3d_*` e o kernel principal). */
export function registrarInstanciaCorposCorte(instancia: WebAssembly.Instance): boolean {
  const ok = validar(instancia.exports);
  if (!ok) return false;
  atual = ok;
  return true;
}

/** Compila/instancia os bytes do `.wasm` para uso direto (testes ou worker). */
export async function carregarCorposCorteWasm(fonte: ArrayBuffer | Uint8Array | WebAssembly.Module): Promise<boolean> {
  try {
    const modulo = fonte instanceof WebAssembly.Module ? fonte : await WebAssembly.compile(fonte as BufferSource);
    const inst = new WebAssembly.Instance(modulo, {});
    return registrarInstanciaCorposCorte(inst);
  } catch {
    return false;
  }
}

export const corposCorteWasmCarregado = (): boolean => atual !== null;

export function limparCorposCorteWasm(): void {
  atual = null;
}

interface Reserva { ptr: number; bytes: number; }

function alocarCopiar(inst: InstanciaCorpos, src: Float64Array | Uint32Array, reservas: Reserva[]): number {
  const bytes = src.byteLength;
  if (bytes === 0) return 0;
  const ptr = inst.exports.abi2_alocar(bytes);
  if (ptr === 0) throw new Error('corpos corte wasm: falha ao alocar entrada');
  reservas.push({ ptr, bytes });
  new Uint8Array(inst.memory.buffer, ptr, bytes).set(new Uint8Array(src.buffer, src.byteOffset, bytes));
  return ptr;
}

function liberar(inst: InstanciaCorpos, reservas: Reserva[]): void {
  for (let i = reservas.length - 1; i >= 0; i--) {
    const r = reservas[i]!;
    inst.exports.abi2_liberar(r.ptr, r.bytes);
  }
}

function lerContornos(inst: InstanciaCorpos): number[][] {
  const cLen = inst.exports.corpos_sil_coords_len();
  const sLen = inst.exports.corpos_sil_starts_len();
  if (cLen === 0 || sLen < 2) {
    inst.exports.corpos_sil_liberar();
    return [];
  }
  const coords = new Float64Array(inst.memory.buffer, inst.exports.corpos_sil_coords_ptr(), cLen);
  const starts = new Uint32Array(inst.memory.buffer, inst.exports.corpos_sil_starts_ptr(), sLen);
  const out: number[][] = [];
  for (let i = 0; i < sLen - 1; i++) {
    const a = starts[i]! * 2;
    const b = starts[i + 1]! * 2;
    out.push(Array.from(coords.subarray(a, b)));
  }
  inst.exports.corpos_sil_liberar();
  return out;
}

/** Subtração A − B via Rust/Wasm. Devolve `null` se o Wasm não estiver carregado. */
export function subtrairMalhaCorposWasm(
  posA: ArrayLike<number>, norA: ArrayLike<number>, idxA: ArrayLike<number>,
  posB: ArrayLike<number>, norB: ArrayLike<number>, idxB: ArrayLike<number>,
): { positions: number[]; normals: number[]; indices: number[] } | null {
  const inst = atual;
  if (!inst) return null;
  const pa = posA instanceof Float64Array ? posA : Float64Array.from(posA);
  const na = norA instanceof Float64Array ? norA : Float64Array.from(norA);
  const ia = idxA instanceof Uint32Array ? idxA : Uint32Array.from(idxA);
  const pb = posB instanceof Float64Array ? posB : Float64Array.from(posB);
  const nb = norB instanceof Float64Array ? norB : Float64Array.from(norB);
  const ib = idxB instanceof Uint32Array ? idxB : Uint32Array.from(idxB);
  const reservas: Reserva[] = [];
  try {
    const paPtr = alocarCopiar(inst, pa, reservas);
    const naPtr = alocarCopiar(inst, na, reservas);
    const iaPtr = alocarCopiar(inst, ia, reservas);
    const pbPtr = alocarCopiar(inst, pb, reservas);
    const nbPtr = alocarCopiar(inst, nb, reservas);
    const ibPtr = alocarCopiar(inst, ib, reservas);
    const nIdx = inst.exports.corpos_csg_subtrair(
      paPtr, pa.length, naPtr, na.length, iaPtr, ia.length,
      pbPtr, pb.length, nbPtr, nb.length, ibPtr, ib.length,
    );
    const pLen = inst.exports.corpos_csg_pos_len();
    if (nIdx === 0 || pLen === 0) {
      inst.exports.corpos_csg_liberar();
      return { positions: [], normals: [], indices: [] };
    }
    const positions = Array.from(new Float64Array(inst.memory.buffer, inst.exports.corpos_csg_pos_ptr(), pLen));
    const normals = Array.from(new Float64Array(inst.memory.buffer, inst.exports.corpos_csg_nor_ptr(), pLen));
    const indices = Array.from(new Uint32Array(inst.memory.buffer, inst.exports.corpos_csg_idx_ptr(), nIdx));
    inst.exports.corpos_csg_liberar();
    return { positions, normals, indices };
  } finally {
    liberar(inst, reservas);
  }
}

/** Silhueta externa de anéis anti-horários via Rust/Wasm (`i_overlay`). Devolve `null` se o Wasm não estiver carregado. */
export function silhuetaDeAneisWasm(pts: Float64Array, starts: Uint32Array, grade: number): number[][] | null {
  const inst = atual;
  if (!inst) return null;
  if (pts.length === 0 || starts.length < 2) return [];
  const reservas: Reserva[] = [];
  try {
    const ptsPtr = alocarCopiar(inst, pts, reservas);
    const startsPtr = alocarCopiar(inst, starts, reservas);
    inst.exports.corpos_silhueta_aneis(ptsPtr, pts.length, startsPtr, starts.length, grade);
    return lerContornos(inst);
  } finally {
    liberar(inst, reservas);
  }
}

export interface ResultadoCortarProjetarWasm {
  lacosPorCorpo: Map<number, number[][]>;
  contornos: number[][];
  distMin: number;
}

/** Corte 3D por peça e/ou silhueta além do plano em uma única travessia Wasm. */
export function cortarEProjetarCorposWasm(
  pos: ArrayLike<number>,
  idx: ArrayLike<number>,
  peca: ArrayLike<number>,
  params: {
    matriz: ArrayLike<number>;
    origem: readonly [number, number, number];
    normal: readonly [number, number, number];
    profundidade: number;
    desloc: number;
    fazerLacos: boolean;
    fazerAlem: boolean;
    soFrente: boolean;
    grade: number;
  },
): ResultadoCortarProjetarWasm | null {
  const inst = atual;
  if (!inst) return null;
  const pArr = pos instanceof Float64Array ? pos : Float64Array.from(pos);
  const iArr = idx instanceof Uint32Array ? idx : Uint32Array.from(idx);
  const pkArr = peca instanceof Uint32Array ? peca : Uint32Array.from(peca);
  const pBuf = new Float64Array(26);
  for (let i = 0; i < 16; i++) pBuf[i] = params.matriz[i] ?? 0;
  pBuf[16] = params.origem[0];
  pBuf[17] = params.origem[1];
  pBuf[18] = params.origem[2];
  pBuf[19] = params.normal[0];
  pBuf[20] = params.normal[1];
  pBuf[21] = params.normal[2];
  pBuf[22] = params.profundidade;
  pBuf[23] = params.desloc;
  pBuf[24] = (params.fazerLacos ? 1 : 0) | (params.fazerAlem ? 2 : 0) | (params.soFrente ? 4 : 0);
  pBuf[25] = params.grade;
  const reservas: Reserva[] = [];
  try {
    const posPtr = alocarCopiar(inst, pArr, reservas);
    const idxPtr = alocarCopiar(inst, iArr, reservas);
    const pecaPtr = alocarCopiar(inst, pkArr, reservas);
    const paramsPtr = alocarCopiar(inst, pBuf, reservas);
    inst.exports.corpos_cortar_e_projetar(posPtr, pArr.length, idxPtr, iArr.length, pecaPtr, pkArr.length, paramsPtr);

    const lacosPorCorpo = new Map<number, number[][]>();
    if (params.fazerLacos) {
      const mLen = inst.exports.corpos_lacos_meta_len();
      const cLen = inst.exports.corpos_lacos_coords_len();
      if (mLen > 0 && cLen > 0) {
        const meta = new Uint32Array(inst.memory.buffer, inst.exports.corpos_lacos_meta_ptr(), mLen);
        const coords = new Float64Array(inst.memory.buffer, inst.exports.corpos_lacos_coords_ptr(), cLen);
        for (let i = 0; i + 2 < mLen; i += 3) {
          const corpo = meta[i]!;
          const inicio = meta[i + 1]!;
          const tam = meta[i + 2]!;
          const lista = lacosPorCorpo.get(corpo) ?? [];
          lista.push(Array.from(coords.subarray(inicio, inicio + tam)));
          lacosPorCorpo.set(corpo, lista);
        }
      }
      inst.exports.corpos_lacos_liberar();
    }
    const distMin = params.fazerAlem ? inst.exports.corpos_alem_dist_min() : 0;
    const contornos = params.fazerAlem ? lerContornos(inst) : [];
    return { lacosPorCorpo, contornos, distMin };
  } finally {
    liberar(inst, reservas);
  }
}
