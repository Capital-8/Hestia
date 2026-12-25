/**
 * Ponte TypeScript para `vista3d_partes_*` (BVH e linhas ocultas incrementais por pavimento).
 * Reaproveita a instância Wasm ativa registrada em `ponteVista3d.ts`.
 */
import { instanciaVista3dAtiva, type ParamsVista3dWasm } from './ponteVista3d.ts';

export interface ExportsVista3dPartes {
  abi2_alocar(bytes: number): number;
  abi2_liberar(ptr: number, bytes: number): void;
  vista3d_partes_criar(): number;
  vista3d_partes_destruir(handle: number): void;
  vista3d_partes_definir(
    handle: number,
    parteId: number,
    posPtr: number,
    posLen: number,
    idxPtr: number,
    idxLen: number,
    edgesPtr: number,
    edgesLen: number,
  ): number;
  vista3d_partes_remover(handle: number, parteId: number): void;
  vista3d_partes_linhas_ocultas(
    handle: number,
    paramsPtr: number,
    caixasPtr: number,
    nCaixas: number,
  ): number;
  vista3d_partes_stats(handle: number, outPtr: number): number;
  vista3d_saida_ptr(): number;
  vista3d_saida_liberar(): void;
}

export interface StatsVista3dPartesWasm {
  partesTotal: number;
  partesReaproveitadas: number;
  arestasReaproveitadas: number;
  arestasRecalculadas: number;
}

const EXPORTACOES = [
  'abi2_alocar',
  'abi2_liberar',
  'vista3d_partes_criar',
  'vista3d_partes_destruir',
  'vista3d_partes_definir',
  'vista3d_partes_remover',
  'vista3d_partes_linhas_ocultas',
  'vista3d_partes_stats',
  'vista3d_saida_ptr',
  'vista3d_saida_liberar',
] as const;

function obterInstancia(): { exports: ExportsVista3dPartes; memory: WebAssembly.Memory } | null {
  const inst = instanciaVista3dAtiva();
  if (!inst) return null;
  const ex = inst.exports as Record<string, unknown>;
  const mem = ex.memory;
  if (!(mem instanceof WebAssembly.Memory)) return null;
  for (const nome of EXPORTACOES) {
    if (typeof ex[nome] !== 'function') return null;
  }
  return { exports: ex as unknown as ExportsVista3dPartes, memory: mem };
}

interface Reserva {
  ptr: number;
  bytes: number;
}

function alocarCopiar(
  inst: { exports: ExportsVista3dPartes; memory: WebAssembly.Memory },
  src: Float32Array | Float64Array | Uint32Array,
  reservas: Reserva[],
): number {
  const bytes = src.byteLength;
  if (bytes === 0) return 0;
  const ptr = inst.exports.abi2_alocar(bytes);
  if (ptr === 0) throw new Error('vista3d_partes wasm: falha ao alocar entrada');
  reservas.push({ ptr, bytes });
  new Uint8Array(inst.memory.buffer, ptr, bytes).set(new Uint8Array(src.buffer, src.byteOffset, bytes));
  return ptr;
}

function liberarTodas(inst: { exports: ExportsVista3dPartes }, reservas: Reserva[]): void {
  for (let i = reservas.length - 1; i >= 0; i--) {
    const r = reservas[i]!;
    inst.exports.abi2_liberar(r.ptr, r.bytes);
  }
}

export function vista3dPartesWasmDisponivel(): boolean {
  return obterInstancia() !== null;
}

export function criarCenaPartesVista3dWasm(): number {
  const inst = obterInstancia();
  if (!inst) return 0;
  return inst.exports.vista3d_partes_criar();
}

export function destruirCenaPartesVista3dWasm(handle: number): void {
  const inst = obterInstancia();
  if (!inst || handle === 0) return;
  inst.exports.vista3d_partes_destruir(handle);
}

export function definirParteVista3dWasm(
  handle: number,
  parteId: number,
  positions: Float32Array,
  indices: Uint32Array,
  edges: Float32Array,
): boolean {
  const inst = obterInstancia();
  if (!inst || handle === 0) return false;
  const reservas: Reserva[] = [];
  try {
    const posPtr = alocarCopiar(inst, positions, reservas);
    const idxPtr = alocarCopiar(inst, indices, reservas);
    const edgesPtr = alocarCopiar(inst, edges, reservas);
    return (
      inst.exports.vista3d_partes_definir(
        handle,
        parteId,
        posPtr,
        positions.length,
        idxPtr,
        indices.length,
        edgesPtr,
        edges.length,
      ) === 1
    );
  } finally {
    liberarTodas(inst, reservas);
  }
}

export function removerParteVista3dWasm(handle: number, parteId: number): void {
  const inst = obterInstancia();
  if (!inst || handle === 0) return;
  inst.exports.vista3d_partes_remover(handle, parteId);
}

/**
 * Calcula linhas ocultas incrementais. Se `caixasAlteradas` for fornecido e não-vazio
 * (`6 * n` floats: `minx,miny,minz,maxx,maxy,maxz`), partes/arestas fora das caixas
 * são reaproveitadas da última chamada com os mesmos parâmetros.
 */
export function linhasOcultasPartesVista3dWasm(
  handle: number,
  params: ParamsVista3dWasm,
  caixasAlteradas?: Float32Array,
): Float32Array | null {
  const inst = obterInstancia();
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
    const nCaixas = caixasAlteradas ? Math.floor(caixasAlteradas.length / 6) : 0;
    const cPtr = nCaixas > 0 && caixasAlteradas ? alocarCopiar(inst, caixasAlteradas, reservas) : 0;
    const len = inst.exports.vista3d_partes_linhas_ocultas(handle, pPtr, cPtr, nCaixas);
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

export function statsVista3dPartesWasm(handle: number): StatsVista3dPartesWasm | null {
  const inst = obterInstancia();
  if (!inst || handle === 0) return null;
  const ptr = inst.exports.abi2_alocar(16);
  if (ptr === 0) return null;
  try {
    if (inst.exports.vista3d_partes_stats(handle, ptr) !== 1) return null;
    const v = new Uint32Array(inst.memory.buffer, ptr, 4);
    return {
      partesTotal: v[0]!,
      partesReaproveitadas: v[1]!,
      arestasReaproveitadas: v[2]!,
      arestasRecalculadas: v[3]!,
    };
  } finally {
    inst.exports.abi2_liberar(ptr, 16);
  }
}
