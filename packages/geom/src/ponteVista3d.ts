/**
 * Ponte TypeScript para as exportações `vista3d_*` de `crates/geom-wasm`.
 *
 * Mantém a mesma política do restante de `@hestia/geom`: importar não dispara `fetch` nem
 * efeitos colaterais. Quem carrega o `.wasm` (thread principal ou worker dedicado) chama
 * `carregarVista3dWasm(bytes)` uma vez; sem módulo carregado, `vista3dWasmCarregado()` é `false`
 * e o código TypeScript continua atendendo normalmente.
 */

export interface ExportsVista3d {
  abi2_alocar(bytes: number): number;
  abi2_liberar(ptr: number, bytes: number): void;
  vista3d_cena_criar(
    posPtr: number,
    posLen: number,
    idxPtr: number,
    idxLen: number,
    edgesPtr: number,
    edgesLen: number,
  ): number;
  vista3d_cena_destruir(handle: number): void;
  vista3d_cena_stats(handle: number, outPtr: number): number;
  vista3d_cena_linhas_ocultas(handle: number, paramsPtr: number): number;
  vista3d_saida_ptr(): number;
  vista3d_saida_len(): number;
  vista3d_saida_liberar(): void;
  vista3d_bvh_raycast_lote(handle: number, raysPtr: number, nRays: number): number;
  vista3d_raycast_dist_ptr(): number;
  vista3d_raycast_face_ptr(): number;
}

export interface InstanciaVista3d {
  readonly exports: ExportsVista3d;
  readonly memory: WebAssembly.Memory;
}

export interface StatsCenaVista3dWasm {
  arestasEntrada: number;
  arestasSaida: number;
  triangulos: number;
}

export interface ParamsVista3dWasm {
  viewProj: ArrayLike<number>;
  view: ArrayLike<number>;
  camPos: readonly [number, number, number];
  dirParaCam: readonly [number, number, number];
  perspectiva: boolean;
  epsPerto: number;
  bias: number;
  raioMax: number;
  vpX: number;
  vpY: number;
  vpW: number;
  vpH: number;
}

const EXPORTACOES_VISTA3D = [
  'abi2_alocar',
  'abi2_liberar',
  'vista3d_cena_criar',
  'vista3d_cena_destruir',
  'vista3d_cena_stats',
  'vista3d_cena_linhas_ocultas',
  'vista3d_saida_ptr',
  'vista3d_saida_len',
  'vista3d_saida_liberar',
  'vista3d_bvh_raycast_lote',
  'vista3d_raycast_dist_ptr',
  'vista3d_raycast_face_ptr',
] as const;

let atual: InstanciaVista3d | null = null;
let promessaCarga: Promise<boolean> | null = null;

function validarInstancia(brutas: WebAssembly.Exports): InstanciaVista3d | null {
  const mem = brutas.memory;
  if (!(mem instanceof WebAssembly.Memory)) return null;
  for (const nome of EXPORTACOES_VISTA3D) {
    if (typeof brutas[nome] !== 'function') return null;
  }
  return { exports: brutas as unknown as ExportsVista3d, memory: mem };
}

/** Instancia o módulo `.wasm` (ou reutiliza um `WebAssembly.Module` já compilado) para a ponte `vista3d_*`. */
export async function carregarVista3dWasm(fonte: ArrayBuffer | Uint8Array | WebAssembly.Module): Promise<boolean> {
  try {
    const modulo = fonte instanceof WebAssembly.Module ? fonte : await WebAssembly.compile(fonte as BufferSource);
    const inst = new WebAssembly.Instance(modulo, {});
    const ok = validarInstancia(inst.exports);
    if (!ok) return false;
    atual = ok;
    return true;
  } catch {
    return false;
  }
}

/** Registra uma instância Wasm já criada (compartilhada com outros módulos do mesmo `.wasm`). */
export function registrarInstanciaVista3d(instancia: WebAssembly.Instance): boolean {
  const ok = validarInstancia(instancia.exports);
  if (!ok) return false;
  atual = ok;
  return true;
}

/** Retorna a instância Wasm ativa (para reuso por pontes irmãs no mesmo módulo). */
export function instanciaVista3dAtiva(): WebAssembly.Instance | null {
  return atual ? ({ exports: atual.exports as unknown as WebAssembly.Exports } as WebAssembly.Instance) : null;
}

export const vista3dWasmCarregado = (): boolean => atual !== null;

export function limparVista3dWasm(): void {
  atual = null;
  promessaCarga = null;
}

/** Garante carregamento via URL (uma única tentativa por contexto). */
export function garantirVista3dWasmUrl(url: string): Promise<boolean> {
  if (atual !== null) return Promise.resolve(true);
  if (promessaCarga !== null) return promessaCarga;
  promessaCarga = (async () => {
    try {
      if (typeof fetch !== 'function') return false;
      const resp = await fetch(url);
      if (!resp.ok) return false;
      if (/text\/html/i.test(resp.headers.get('content-type') ?? '')) return false;
      const bytes = await resp.arrayBuffer();
      return await carregarVista3dWasm(bytes);
    } catch {
      return false;
    }
  })();
  return promessaCarga;
}

interface Reserva {
  ptr: number;
  bytes: number;
}

function alocarCopiar(inst: InstanciaVista3d, src: Float32Array | Float64Array | Uint32Array, reservas: Reserva[]): number {
  const bytes = src.byteLength;
  if (bytes === 0) return 0;
  const ptr = inst.exports.abi2_alocar(bytes);
  if (ptr === 0) throw new Error('vista3d wasm: falha ao alocar entrada');
  reservas.push({ ptr, bytes });
  new Uint8Array(inst.memory.buffer, ptr, bytes).set(new Uint8Array(src.buffer, src.byteOffset, bytes));
  return ptr;
}

function liberarTodas(inst: InstanciaVista3d, reservas: Reserva[]): void {
  for (let i = reservas.length - 1; i >= 0; i--) {
    const r = reservas[i]!;
    inst.exports.abi2_liberar(r.ptr, r.bytes);
  }
}

/** Cria uma cena persistente (BVH + arestas únicas) dentro do Wasm e devolve o handle + estatísticas. */
export function criarCenaVista3dWasm(
  positions: Float32Array,
  indices: Uint32Array,
  edges: Float32Array,
): { handle: number; stats: StatsCenaVista3dWasm } | null {
  const inst = atual;
  if (!inst) return null;
  const reservas: Reserva[] = [];
  try {
    const posPtr = alocarCopiar(inst, positions, reservas);
    const idxPtr = alocarCopiar(inst, indices, reservas);
    const edgesPtr = alocarCopiar(inst, edges, reservas);
    const handle = inst.exports.vista3d_cena_criar(posPtr, positions.length, idxPtr, indices.length, edgesPtr, edges.length);
    if (handle === 0) return null;
    const statsPtr = inst.exports.abi2_alocar(12);
    if (statsPtr === 0) {
      inst.exports.vista3d_cena_destruir(handle);
      return null;
    }
    reservas.push({ ptr: statsPtr, bytes: 12 });
    const ok = inst.exports.vista3d_cena_stats(handle, statsPtr);
    if (ok === 0) {
      inst.exports.vista3d_cena_destruir(handle);
      return null;
    }
    const v = new Uint32Array(inst.memory.buffer, statsPtr, 3);
    return {
      handle,
      stats: { arestasEntrada: v[0]!, arestasSaida: v[1]!, triangulos: v[2]! },
    };
  } finally {
    liberarTodas(inst, reservas);
  }
}

export function destruirCenaVista3dWasm(handle: number): void {
  if (!atual || handle === 0) return;
  atual.exports.vista3d_cena_destruir(handle);
}

/** Calcula os segmentos visíveis `[x0, y0, x1, y1, ...]` em mm de papel. */
export function linhasOcultasVista3dWasm(handle: number, params: ParamsVista3dWasm): Float32Array | null {
  const inst = atual;
  if (!inst || handle === 0) return null;
  const buf = new Float64Array(46);
  for (let i = 0; i < 16; i++) buf[i] = params.viewProj[i] ?? 0;
  for (let i = 0; i < 16; i++) buf[16 + i] = params.view[i] ?? 0;
  buf[32] = params.camPos[0];
  buf[33] = params.camPos[1];
  buf[34] = params.camPos[2];
  buf[35] = params.dirParaCam[0];
  buf[36] = params.dirParaCam[1];
  buf[37] = params.dirParaCam[2];
  buf[38] = params.perspectiva ? 1 : 0;
  buf[39] = params.epsPerto;
  buf[40] = params.bias;
  buf[41] = params.raioMax;
  buf[42] = params.vpX;
  buf[43] = params.vpY;
  buf[44] = params.vpW;
  buf[45] = params.vpH;

  const reservas: Reserva[] = [];
  try {
    const pPtr = alocarCopiar(inst, buf, reservas);
    const len = inst.exports.vista3d_cena_linhas_ocultas(handle, pPtr);
    if (len === 0) return new Float32Array(0);
    const outPtr = inst.exports.vista3d_saida_ptr();
    const out = new Float32Array(len);
    out.set(new Float32Array(inst.memory.buffer, outPtr, len));
    inst.exports.vista3d_saida_liberar();
    return out;
  } finally {
    liberarTodas(inst, reservas);
  }
}

/** Raycast em lote no BVH Wasm (`rays`: 7 float64 por raio: ox,oy,oz,dx,dy,dz,maxDist). */
export function raycastLoteVista3dWasm(
  handle: number,
  rays: Float64Array,
): { dists: Float32Array; faces: Int32Array; hits: number } | null {
  const inst = atual;
  if (!inst || handle === 0) return null;
  const nRays = Math.floor(rays.length / 7);
  if (nRays === 0) return { dists: new Float32Array(0), faces: new Int32Array(0), hits: 0 };
  const reservas: Reserva[] = [];
  try {
    const rPtr = alocarCopiar(inst, rays, reservas);
    const hits = inst.exports.vista3d_bvh_raycast_lote(handle, rPtr, nRays);
    const dPtr = inst.exports.vista3d_raycast_dist_ptr();
    const fPtr = inst.exports.vista3d_raycast_face_ptr();
    const dists = new Float32Array(nRays);
    const faces = new Int32Array(nRays);
    dists.set(new Float32Array(inst.memory.buffer, dPtr, nRays));
    faces.set(new Int32Array(inst.memory.buffer, fPtr, nRays));
    return { dists, faces, hits };
  } finally {
    liberarTodas(inst, reservas);
  }
}
