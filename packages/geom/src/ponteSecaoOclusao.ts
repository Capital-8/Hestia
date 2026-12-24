import type { MultiPolygon } from './polygon.ts';

/**
 * Ponte TypeScript para `secao_oc_*` de `crates/geom-wasm`:
 * - `visiveisSecaoWasm`: executa `visibleParts(items)` inteiro em uma única travessia Wasm
 * - `unirGruposSecaoWasm`: une N grupos independentes de multipolígonos em uma única travessia Wasm
 *
 * Sem módulo carregado, `secaoOclusaoWasmCarregado()` retorna `false` e o TypeScript continua atendendo.
 */

export interface ExportsSecaoOclusao {
  abi2_alocar(bytes: number): number;
  abi2_liberar(ptr: number, bytes: number): void;
  secao_oc_visiveis(
    coordsPtr: number, coordsLen: number,
    ringStartsPtr: number, ringStartsLen: number,
    polyStartsPtr: number, polyStartsLen: number,
    itemStartsPtr: number, itemStartsLen: number,
    depthsPtr: number,
    ranksPtr: number,
    flagsPtr: number,
    cotasPtr: number,
    planesPtr: number,
  ): number;
  secao_oc_unir_grupos(
    coordsPtr: number, coordsLen: number,
    ringStartsPtr: number, ringStartsLen: number,
    polyStartsPtr: number, polyStartsLen: number,
    opStartsPtr: number, opStartsLen: number,
    groupStartsPtr: number, groupStartsLen: number,
  ): number;
  secao_oc_coords_ptr(): number;
  secao_oc_coords_len(): number;
  secao_oc_ring_starts_ptr(): number;
  secao_oc_ring_starts_len(): number;
  secao_oc_poly_starts_ptr(): number;
  secao_oc_poly_starts_len(): number;
  secao_oc_item_starts_ptr(): number;
  secao_oc_item_starts_len(): number;
  secao_oc_liberar(): void;
}

interface InstanciaSecaoOclusao {
  readonly exports: ExportsSecaoOclusao;
  readonly memory: WebAssembly.Memory;
}

const EXPORTACOES = [
  'abi2_alocar',
  'abi2_liberar',
  'secao_oc_visiveis',
  'secao_oc_unir_grupos',
  'secao_oc_coords_ptr',
  'secao_oc_coords_len',
  'secao_oc_ring_starts_ptr',
  'secao_oc_ring_starts_len',
  'secao_oc_poly_starts_ptr',
  'secao_oc_poly_starts_len',
  'secao_oc_item_starts_ptr',
  'secao_oc_item_starts_len',
  'secao_oc_liberar',
] as const;

let atual: InstanciaSecaoOclusao | null = null;

function validar(brutas: WebAssembly.Exports): InstanciaSecaoOclusao | null {
  const mem = brutas.memory;
  if (!(mem instanceof WebAssembly.Memory)) return null;
  for (const nome of EXPORTACOES) {
    if (typeof brutas[nome] !== 'function') return null;
  }
  return { exports: brutas as unknown as ExportsSecaoOclusao, memory: mem };
}

/** Registra uma instância Wasm já existente (compartilhada com o kernel principal e workers). */
export function registrarInstanciaSecaoOclusao(instancia: WebAssembly.Instance): boolean {
  const ok = validar(instancia.exports);
  if (!ok) return false;
  atual = ok;
  return true;
}

/** Compila/instancia os bytes do `.wasm` para uso direto em testes ou scripts isolados. */
export async function carregarSecaoOclusaoWasm(fonte: ArrayBuffer | Uint8Array | WebAssembly.Module): Promise<boolean> {
  try {
    const modulo = fonte instanceof WebAssembly.Module ? fonte : await WebAssembly.compile(fonte as BufferSource);
    const inst = new WebAssembly.Instance(modulo, {});
    return registrarInstanciaSecaoOclusao(inst);
  } catch {
    return false;
  }
}

export function secaoOclusaoWasmCarregado(): boolean {
  return atual !== null;
}

export function descarregarSecaoOclusaoWasm(): void {
  atual = null;
}

export interface ItemOclusaoWasm {
  polygons: MultiPolygon;
  depth: number;
  rank: number;
  passive?: boolean;
  cota?: { bottom: number; top: number; wall: boolean };
  plane?: { c: number; a: number; b: number };
}

function alocarEscreverF64(inst: InstanciaSecaoOclusao, dados: Float64Array): number {
  if (dados.byteLength === 0) return 0;
  const ptr = inst.exports.abi2_alocar(dados.byteLength);
  if (ptr === 0) throw new Error('secao_oc: falha ao alocar f64');
  new Float64Array(inst.memory.buffer, ptr, dados.length).set(dados);
  return ptr;
}

function alocarEscreverU32(inst: InstanciaSecaoOclusao, dados: Uint32Array): number {
  if (dados.byteLength === 0) return 0;
  const ptr = inst.exports.abi2_alocar(dados.byteLength);
  if (ptr === 0) throw new Error('secao_oc: falha ao alocar u32');
  new Uint32Array(inst.memory.buffer, ptr, dados.length).set(dados);
  return ptr;
}

function alocarEscreverU8(inst: InstanciaSecaoOclusao, dados: Uint8Array): number {
  if (dados.byteLength === 0) return 0;
  const ptr = inst.exports.abi2_alocar(dados.byteLength);
  if (ptr === 0) throw new Error('secao_oc: falha ao alocar u8');
  new Uint8Array(inst.memory.buffer, ptr, dados.length).set(dados);
  return ptr;
}

function lerSaida(inst: InstanciaSecaoOclusao): MultiPolygon[] {
  const { exports, memory } = inst;
  const cLen = exports.secao_oc_coords_len();
  const rLen = exports.secao_oc_ring_starts_len();
  const pLen = exports.secao_oc_poly_starts_len();
  const iLen = exports.secao_oc_item_starts_len();
  if (iLen <= 1) {
    exports.secao_oc_liberar();
    return [];
  }
  const coords = cLen > 0 ? new Float64Array(memory.buffer, exports.secao_oc_coords_ptr(), cLen) : new Float64Array(0);
  const ringStarts = new Uint32Array(memory.buffer, exports.secao_oc_ring_starts_ptr(), rLen);
  const polyStarts = new Uint32Array(memory.buffer, exports.secao_oc_poly_starts_ptr(), pLen);
  const itemStarts = new Uint32Array(memory.buffer, exports.secao_oc_item_starts_ptr(), iLen);

  const nItems = iLen - 1;
  const out: MultiPolygon[] = new Array(nItems);
  for (let i = 0; i < nItems; i++) {
    const p0 = itemStarts[i]!;
    const p1 = itemStarts[i + 1]!;
    if (p0 >= p1) {
      out[i] = [];
      continue;
    }
    const multi: MultiPolygon = new Array(p1 - p0);
    for (let pi = p0; pi < p1; pi++) {
      const r0 = polyStarts[pi]!;
      const r1 = polyStarts[pi + 1]!;
      const poly = new Array(r1 - r0);
      for (let ri = r0; ri < r1; ri++) {
        const v0 = ringStarts[ri]!;
        const v1 = ringStarts[ri + 1]!;
        const ring = new Array(v1 - v0);
        for (let vi = v0; vi < v1; vi++) {
          ring[vi - v0] = { x: coords[vi * 2]!, y: coords[vi * 2 + 1]! };
        }
        poly[ri - r0] = ring;
      }
      multi[pi - p0] = poly;
    }
    out[i] = multi;
  }
  exports.secao_oc_liberar();
  return out;
}

/**
 * Executa a oclusão de linha oculta completa em uma única travessia Wasm.
 * Retorna `null` se o módulo não estiver disponível ou se a entrada for recusada (ex.: não finita).
 */
export function visiveisSecaoWasm(items: readonly ItemOclusaoWasm[]): MultiPolygon[] | null {
  const inst = atual;
  if (!inst) return null;
  const nItems = items.length;
  if (nItems === 0) return [];

  let nVerts = 0;
  let nRings = 0;
  let nPolys = 0;
  for (let i = 0; i < nItems; i++) {
    const ms = items[i]!.polygons;
    nPolys += ms.length;
    for (let p = 0; p < ms.length; p++) {
      const poly = ms[p]!;
      nRings += poly.length;
      for (let r = 0; r < poly.length; r++) nVerts += poly[r]!.length;
    }
  }

  const coords = new Float64Array(nVerts * 2);
  const ringStarts = new Uint32Array(nRings + 1);
  const polyStarts = new Uint32Array(nPolys + 1);
  const itemStarts = new Uint32Array(nItems + 1);
  const depths = new Float64Array(nItems);
  const ranks = new Uint32Array(nItems);
  const flags = new Uint8Array(nItems);
  const cotas = new Float64Array(nItems * 2);
  const planes = new Float64Array(nItems * 3);

  let vc = 0;
  let rc = 0;
  let pc = 0;
  for (let i = 0; i < nItems; i++) {
    itemStarts[i] = pc;
    const it = items[i]!;
    depths[i] = it.depth;
    ranks[i] = it.rank;
    let fl = it.passive ? 1 : 0;
    if (it.cota) {
      fl |= 2;
      if (it.cota.wall) fl |= 4;
      cotas[i * 2] = it.cota.bottom;
      cotas[i * 2 + 1] = it.cota.top;
    }
    if (it.plane) {
      fl |= 8;
      planes[i * 3] = it.plane.c;
      planes[i * 3 + 1] = it.plane.a;
      planes[i * 3 + 2] = it.plane.b;
    }
    flags[i] = fl;
    const ms = it.polygons;
    for (let p = 0; p < ms.length; p++) {
      polyStarts[pc++] = rc;
      const poly = ms[p]!;
      for (let r = 0; r < poly.length; r++) {
        ringStarts[rc++] = vc;
        const ring = poly[r]!;
        for (let v = 0; v < ring.length; v++) {
          const pt = ring[v]!;
          coords[vc * 2] = pt.x;
          coords[vc * 2 + 1] = pt.y;
          vc++;
        }
      }
    }
  }
  ringStarts[rc] = vc;
  polyStarts[pc] = rc;
  itemStarts[nItems] = pc;

  const allocs: Array<[number, number]> = [];
  const push = (ptr: number, bytes: number): number => {
    if (ptr !== 0 && bytes > 0) allocs.push([ptr, bytes]);
    return ptr;
  };
  try {
    const pCoords = push(alocarEscreverF64(inst, coords), coords.byteLength);
    const pRings = push(alocarEscreverU32(inst, ringStarts), ringStarts.byteLength);
    const pPolys = push(alocarEscreverU32(inst, polyStarts), polyStarts.byteLength);
    const pItems = push(alocarEscreverU32(inst, itemStarts), itemStarts.byteLength);
    const pDepths = push(alocarEscreverF64(inst, depths), depths.byteLength);
    const pRanks = push(alocarEscreverU32(inst, ranks), ranks.byteLength);
    const pFlags = push(alocarEscreverU8(inst, flags), flags.byteLength);
    const pCotas = push(alocarEscreverF64(inst, cotas), cotas.byteLength);
    const pPlanes = push(alocarEscreverF64(inst, planes), planes.byteLength);

    const code = inst.exports.secao_oc_visiveis(
      pCoords, coords.length,
      pRings, ringStarts.length,
      pPolys, polyStarts.length,
      pItems, itemStarts.length,
      pDepths, pRanks, pFlags, pCotas, pPlanes,
    );
    if (code !== 0) {
      inst.exports.secao_oc_liberar();
      return null;
    }
    return lerSaida(inst);
  } catch {
    inst.exports.secao_oc_liberar();
    return null;
  } finally {
    for (const [ptr, bytes] of allocs) inst.exports.abi2_liberar(ptr, bytes);
  }
}

/**
 * Une N grupos independentes de multipolígonos em uma única travessia Wasm.
 * Retorna `null` se o módulo não estiver disponível ou se a entrada for recusada.
 */
export function unirGruposSecaoWasm(grupos: readonly (readonly MultiPolygon[])[]): MultiPolygon[] | null {
  const inst = atual;
  if (!inst) return null;
  const nGrupos = grupos.length;
  if (nGrupos === 0) return [];

  let nOps = 0;
  let nPolys = 0;
  let nRings = 0;
  let nVerts = 0;
  for (let g = 0; g < nGrupos; g++) {
    const ops = grupos[g]!;
    nOps += ops.length;
    for (let o = 0; o < ops.length; o++) {
      const ms = ops[o]!;
      nPolys += ms.length;
      for (let p = 0; p < ms.length; p++) {
        const poly = ms[p]!;
        nRings += poly.length;
        for (let r = 0; r < poly.length; r++) nVerts += poly[r]!.length;
      }
    }
  }

  const coords = new Float64Array(nVerts * 2);
  const ringStarts = new Uint32Array(nRings + 1);
  const polyStarts = new Uint32Array(nPolys + 1);
  const opStarts = new Uint32Array(nOps + 1);
  const groupStarts = new Uint32Array(nGrupos + 1);

  let vc = 0;
  let rc = 0;
  let pc = 0;
  let oc = 0;
  for (let g = 0; g < nGrupos; g++) {
    groupStarts[g] = oc;
    const ops = grupos[g]!;
    for (let o = 0; o < ops.length; o++) {
      opStarts[oc++] = pc;
      const ms = ops[o]!;
      for (let p = 0; p < ms.length; p++) {
        polyStarts[pc++] = rc;
        const poly = ms[p]!;
        for (let r = 0; r < poly.length; r++) {
          ringStarts[rc++] = vc;
          const ring = poly[r]!;
          for (let v = 0; v < ring.length; v++) {
            const pt = ring[v]!;
            coords[vc * 2] = pt.x;
            coords[vc * 2 + 1] = pt.y;
            vc++;
          }
        }
      }
    }
  }
  ringStarts[rc] = vc;
  polyStarts[pc] = rc;
  opStarts[oc] = pc;
  groupStarts[nGrupos] = oc;

  const allocs: Array<[number, number]> = [];
  const push = (ptr: number, bytes: number): number => {
    if (ptr !== 0 && bytes > 0) allocs.push([ptr, bytes]);
    return ptr;
  };
  try {
    const pCoords = push(alocarEscreverF64(inst, coords), coords.byteLength);
    const pRings = push(alocarEscreverU32(inst, ringStarts), ringStarts.byteLength);
    const pPolys = push(alocarEscreverU32(inst, polyStarts), polyStarts.byteLength);
    const pOps = push(alocarEscreverU32(inst, opStarts), opStarts.byteLength);
    const pGroups = push(alocarEscreverU32(inst, groupStarts), groupStarts.byteLength);

    const code = inst.exports.secao_oc_unir_grupos(
      pCoords, coords.length,
      pRings, ringStarts.length,
      pPolys, polyStarts.length,
      pOps, opStarts.length,
      pGroups, groupStarts.length,
    );
    if (code !== 0) {
      inst.exports.secao_oc_liberar();
      return null;
    }
    return lerSaida(inst);
  } catch {
    inst.exports.secao_oc_liberar();
    return null;
  } finally {
    for (const [ptr, bytes] of allocs) inst.exports.abi2_liberar(ptr, bytes);
  }
}
