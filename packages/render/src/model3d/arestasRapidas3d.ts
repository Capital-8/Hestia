/**
 * Arestas de uma malha de triângulos pelo ângulo entre faces: o mesmo critério e a mesma saída do `THREE.EdgesGeometry`, sem as cadeias
 * de texto e os objetos por triângulo dele. O `EdgesGeometry` gasta ~10 µs por triângulo (hash em texto por vértice e por aresta); um guarda-corpo
 * de balaústres tem ~9 mil triângulos, então ligar as arestas num projeto com dezenas de escadas com guarda-corpo levava segundos. Aqui o vértice
 * é identificado por um inteiro (posição arredondada a 1e-4, como lá) e a aresta por um número, e a ordem das arestas é a mesma (ordem de inserção).
 *
 * Igual ao do three (conferido em `arestasRapidas3d.test.ts`): triângulo degenerado (dois vértices no mesmo ponto arredondado) é ignorado; a aresta
 * compartilhada em sentido oposto sai se o cosseno entre as normais das faces é <= cos(limiar); aresta sem par sai ao final.
 */

const PRECISAO = 1e4;
/** Até este ângulo, faces com as mesmas normais nos vértices são facetas de uma superfície curva (8 lados = 45°). */
const COS_CURVA = Math.cos((Math.PI / 180) * 46);

/**
 * Arestas (pares de pontos, `x y z x y z ...`) da malha. `posicoes` são `x y z` por vértice; `indices` (opcional) lista os triângulos, e sem eles
 * cada três vértices seguidos são um triângulo. `limiarGraus`: a aresta só sai se o ângulo entre as faces passa disso.
 */
export function arestasPorAngulo(posicoes: ArrayLike<number>, indices: ArrayLike<number> | null, limiarGraus: number, normaisVertice?: ArrayLike<number>): number[] {
  const limiarDot = Math.cos((Math.PI / 180) * limiarGraus);
  /** Os dois vértices têm a mesma normal de sombreado: a superfície passa lisa por eles. */
  const lisos = (u: number, v: number): boolean => {
    const n = normaisVertice!;
    return n[3 * u]! * n[3 * v]! + n[3 * u + 1]! * n[3 * v + 1]! + n[3 * u + 2]! * n[3 * v + 2]! > 0.999;
  };
  const nIndices = indices ? indices.length : Math.floor(posicoes.length / 3);
  const nTri = Math.floor(nIndices / 3);
  // Posições como no buffer do three (Float32): o hash e o resultado partem dos mesmos valores.
  const pos = posicoes instanceof Float32Array ? posicoes : Float32Array.from(posicoes);

  // Identificação de vértices por posição arredondada: UM id por vértice do buffer (calculado uma vez, não a cada canto de triângulo).
  const nVert = Math.floor(pos.length / 3);
  let capacidade = 1024;
  while (capacidade < nVert * 2) capacidade *= 2;
  const mascara = capacidade - 1;
  const tabela = new Int32Array(capacidade).fill(-1);
  const rx = new Float64Array(nVert);
  const ry = new Float64Array(nVert);
  const rz = new Float64Array(nVert);
  const idVert = new Int32Array(nVert).fill(-1);
  let nIds = 0;
  const idDe = (v: number): number => {
    const memo = idVert[v]!;
    if (memo >= 0) return memo;
    const ax = Math.round(pos[3 * v]! * PRECISAO);
    const ay = Math.round(pos[3 * v + 1]! * PRECISAO);
    const az = Math.round(pos[3 * v + 2]! * PRECISAO);
    let h = (Math.imul(ax | 0, 73856093) ^ Math.imul(ay | 0, 19349663) ^ Math.imul(az | 0, 83492791)) & mascara;
    for (;;) {
      const id = tabela[h]!;
      if (id === -1) break;
      if (rx[id] === ax && ry[id] === ay && rz[id] === az) return (idVert[v] = id);
      h = (h + 1) & mascara;
    }
    rx[nIds] = ax;
    ry[nIds] = ay;
    rz[nIds] = az;
    tabela[h] = nIds;
    return (idVert[v] = nIds++);
  };

  // Arestas orientadas (id0, id1) numa tabela de endereçamento aberto sobre typed arrays -> registro. A ordem dos registros é a de inserção (a de saída).
  const maxArestas = nTri * 3;
  let capE = 1024;
  while (capE < maxArestas * 2) capE *= 2;
  const mascE = capE - 1;
  const tabE = new Int32Array(capE).fill(-1);
  const k0 = new Int32Array(maxArestas);
  const k1 = new Int32Array(maxArestas);
  const idx0 = new Int32Array(maxArestas);
  const idx1 = new Int32Array(maxArestas);
  const vivo = new Uint8Array(maxArestas);
  const normais = new Float64Array(maxArestas * 3);
  let nReg = 0;
  /** Registro da aresta orientada (h0 -> h1), ou -1. */
  const achar = (h0: number, h1: number): number => {
    let h = (Math.imul(h0, 0x9e3779b1) ^ Math.imul(h1 + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
    h = (h ^ (h >>> 15)) & mascE;
    for (;;) {
      const r = tabE[h]!;
      if (r === -1) return -1 - h; // < 0: slot livre (-1 - slot)
      if (k0[r] === h0 && k1[r] === h1) return r;
      h = (h + 1) & mascE;
    }
  };
  const saida: number[] = [];
  const empurrar = (v: number): void => {
    saida.push(pos[3 * v]!, pos[3 * v + 1]!, pos[3 * v + 2]!);
  };
  for (let i = 0; i + 2 < nIndices; i += 3) {
    const a = indices ? indices[i]! : i;
    const b = indices ? indices[i + 1]! : i + 1;
    const c = indices ? indices[i + 2]! : i + 2;
    // Normal da face, como `Triangle.getNormal`: (c − b) × (a − b), normalizada (zero se degenerada).
    const bx = pos[3 * b]!;
    const by = pos[3 * b + 1]!;
    const bz = pos[3 * b + 2]!;
    const e1x = pos[3 * c]! - bx;
    const e1y = pos[3 * c + 1]! - by;
    const e1z = pos[3 * c + 2]! - bz;
    const e2x = pos[3 * a]! - bx;
    const e2y = pos[3 * a + 1]! - by;
    const e2z = pos[3 * a + 2]! - bz;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const l2 = nx * nx + ny * ny + nz * nz;
    if (l2 > 0) {
      const inv = 1 / Math.sqrt(l2);
      nx *= inv;
      ny *= inv;
      nz *= inv;
    } else {
      nx = ny = nz = 0;
    }
    const ia = idDe(a);
    const ib = idDe(b);
    const ic = idDe(c);
    if (ia === ib || ib === ic || ic === ia) continue;
    for (let j = 0; j < 3; j++) {
      const h0 = j === 0 ? ia : j === 1 ? ib : ic;
      const h1 = j === 0 ? ib : j === 1 ? ic : ia;
      const v0 = j === 0 ? a : j === 1 ? b : c;
      const v1 = j === 0 ? b : j === 1 ? c : a;
      const par = achar(h1, h0);
      if (par >= 0 && vivo[par]) {
        // Aresta irmã: sai se as faces passam do limiar; em qualquer caso, a irmã deixa de valer.
        const cos = nx * normais[3 * par]! + ny * normais[3 * par + 1]! + nz * normais[3 * par + 2]!;
        // A irmã corre no sentido contrário: o começo desta casa com o fim dela.
        const curva = normaisVertice !== undefined && cos >= COS_CURVA && lisos(v0, idx1[par]!) && lisos(v1, idx0[par]!);
        if (cos <= limiarDot && !curva) {
          empurrar(v0);
          empurrar(v1);
        }
        vivo[par] = 0;
      } else {
        const r = achar(h0, h1);
        if (r < 0) {
          const reg = nReg++;
          tabE[-1 - r] = reg;
          k0[reg] = h0;
          k1[reg] = h1;
          idx0[reg] = v0;
          idx1[reg] = v1;
          vivo[reg] = 1;
          normais[3 * reg] = nx;
          normais[3 * reg + 1] = ny;
          normais[3 * reg + 2] = nz;
        }
      }
    }
  }
  for (let r = 0; r < nReg; r++) {
    if (!vivo[r]) continue;
    empurrar(idx0[r]!);
    empurrar(idx1[r]!);
  }
  return saida;
}

/**
 * Arestas de uma malha de PAREDE: só as vincadas de verdade. Difere de `arestasPorAngulo` em dois pontos: (1) a aresta
 * compartilhada por três ou mais triângulos (a malha do furo e as camadas de mesmo material encostadas deixam faces sobrepostas
 * e leques de triangulação, que viravam linhas soltas sobre a parede) sai só se algum par de faces vizinhas se separa por mais
 * do limiar; (2) o ângulo entre faces ignora o sentido da normal (duas folhas sobrepostas ao contrário são a mesma superfície,
 * não um vinco de 180°). Aresta de um triângulo só (borda aberta) sai, como no `EdgesGeometry`.
 */
export function arestasDeParede(posicoes: ArrayLike<number>, indices: ArrayLike<number> | null, limiarGraus: number): number[] {
  const limiarDot = Math.cos((Math.PI / 180) * limiarGraus);
  const n = indices ? indices.length : Math.floor(posicoes.length / 3);
  const nTri = Math.floor(n / 3);
  if (nTri === 0) return [];

  // Identificação de vértices por posição arredondada em tabelas tipadas (zero strings por canto).
  const nVert = Math.floor(posicoes.length / 3);
  let capV = 1024;
  while (capV < nVert * 2) capV *= 2;
  const mascV = capV - 1;
  const tabV = new Int32Array(capV).fill(-1);
  const rx = new Float64Array(nVert);
  const ry = new Float64Array(nVert);
  const rz = new Float64Array(nVert);
  const idVert = new Int32Array(nVert).fill(-1);
  let nIds = 0;
  const idDe = (v: number): number => {
    const memo = idVert[v]!;
    if (memo >= 0) return memo;
    const ax = Math.round(posicoes[3 * v]! * PRECISAO);
    const ay = Math.round(posicoes[3 * v + 1]! * PRECISAO);
    const az = Math.round(posicoes[3 * v + 2]! * PRECISAO);
    let h = (Math.imul(ax | 0, 73856093) ^ Math.imul(ay | 0, 19349663) ^ Math.imul(az | 0, 83492791)) & mascV;
    for (;;) {
      const id = tabV[h]!;
      if (id === -1) break;
      if (rx[id] === ax && ry[id] === ay && rz[id] === az) return (idVert[v] = id);
      h = (h + 1) & mascV;
    }
    rx[nIds] = ax;
    ry[nIds] = ay;
    rz[nIds] = az;
    tabV[h] = nIds;
    return (idVert[v] = nIds++);
  };

  // Arestas não orientadas (lo, hi) com lista encadeada de triângulos incidentes em arrays planos.
  const maxInc = nTri * 3;
  let capE = 1024;
  while (capE < maxInc * 2) capE *= 2;
  const mascE = capE - 1;
  const tabE = new Int32Array(capE).fill(-1);
  const eLo = new Int32Array(maxInc);
  const eHi = new Int32Array(maxInc);
  const eVa = new Int32Array(maxInc);
  const eVb = new Int32Array(maxInc);
  const eHead = new Int32Array(maxInc).fill(-1);
  const eCount = new Int32Array(maxInc);
  const nodeTri = new Int32Array(maxInc);
  const nodeNext = new Int32Array(maxInc);
  const normais = new Float64Array(nTri * 3);
  let nEdges = 0;
  let nNodes = 0;

  for (let t = 0; t < nTri; t++) {
    const base = 3 * t;
    const v0 = indices ? indices[base]! : base;
    const v1 = indices ? indices[base + 1]! : base + 1;
    const v2 = indices ? indices[base + 2]! : base + 2;
    const p0x = posicoes[3 * v0]!, p0y = posicoes[3 * v0 + 1]!, p0z = posicoes[3 * v0 + 2]!;
    const ux = posicoes[3 * v1]! - p0x, uy = posicoes[3 * v1 + 1]! - p0y, uz = posicoes[3 * v1 + 2]! - p0z;
    const wx = posicoes[3 * v2]! - p0x, wy = posicoes[3 * v2 + 1]! - p0y, wz = posicoes[3 * v2 + 2]! - p0z;
    const nx = uy * wz - uz * wy;
    const ny = uz * wx - ux * wz;
    const nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz);
    const id0 = idDe(v0);
    const id1 = idDe(v1);
    const id2 = idDe(v2);
    if (l < 1e-12 || id0 === id1 || id1 === id2 || id0 === id2) continue;
    const inv = 1 / l;
    normais[base] = nx * inv;
    normais[base + 1] = ny * inv;
    normais[base + 2] = nz * inv;

    for (let k = 0; k < 3; k++) {
      const a = k === 0 ? id0 : k === 1 ? id1 : id2;
      const b = k === 0 ? id1 : k === 1 ? id2 : id0;
      const vaRaw = k === 0 ? v0 : k === 1 ? v1 : v2;
      const vbRaw = k === 0 ? v1 : k === 1 ? v2 : v0;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      let h = (Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
      h = (h ^ (h >>> 15)) & mascE;
      let reg = tabE[h]!;
      while (reg !== -1 && (eLo[reg] !== lo || eHi[reg] !== hi)) {
        h = (h + 1) & mascE;
        reg = tabE[h]!;
      }
      if (reg === -1) {
        reg = nEdges++;
        tabE[h] = reg;
        eLo[reg] = lo;
        eHi[reg] = hi;
        eVa[reg] = a === lo ? vaRaw : vbRaw;
        eVb[reg] = a === lo ? vbRaw : vaRaw;
      }
      const node = nNodes++;
      nodeTri[node] = t;
      nodeNext[node] = eHead[reg]!;
      eHead[reg] = node;
      eCount[reg] = eCount[reg]! + 1;
    }
  }

  const out: number[] = [];
  for (let reg = 0; reg < nEdges; reg++) {
    let sai = eCount[reg] === 1;
    if (!sai) {
      let ni = eHead[reg]!;
      while (!sai && ni !== -1) {
        const ti = nodeTri[ni]! * 3;
        const xi = normais[ti]!, yi = normais[ti + 1]!, zi = normais[ti + 2]!;
        let nj = nodeNext[ni]!;
        while (nj !== -1) {
          const tj = nodeTri[nj]! * 3;
          if (Math.abs(xi * normais[tj]! + yi * normais[tj + 1]! + zi * normais[tj + 2]!) <= limiarDot) {
            sai = true;
            break;
          }
          nj = nodeNext[nj]!;
        }
        ni = nodeNext[ni]!;
      }
    }
    if (sai) {
      const va = eVa[reg]! * 3;
      const vb = eVb[reg]! * 3;
      out.push(posicoes[va]!, posicoes[va + 1]!, posicoes[va + 2]!, posicoes[vb]!, posicoes[vb + 1]!, posicoes[vb + 2]!);
    }
  }
  return out;
}
