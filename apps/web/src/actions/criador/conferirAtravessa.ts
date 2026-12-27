/**
 * Helpers geométricos escalares e teste `atravessa(a, b)` extraídos de `conferir.ts`
 * para manter os arquivos enxutos (< 420 linhas) e sem alocações nos laços quentes.
 */

import type { Solido } from './geometria.ts';
import { dentroXYZ, pertoXYZ, temTriNaCaixa, type MalhaMm } from './malha.ts';

export interface ParteConferir {
  s: Solido;
  m: MalhaMm;
  nome: string;
  area: number;
  /** Peça da caixaria: o gerador já cuida das folgas (corrediça, dobradiça), então não se acusa como solta. */
  caixaria: boolean;
}

const SAIDA_MINIMA = 4;

export const pontoNaCaixaXYZ = (px: number, py: number, pz: number, b: Solido, folga: number): boolean =>
  px >= b.min[0] - folga && px <= b.max[0] + folga &&
  py >= b.min[1] - folga && py <= b.max[1] + folga &&
  pz >= b.min[2] - folga && pz <= b.max[2] + folga;

export const triIntersectaCaixa = (m: MalhaMm, n: number, b: Solido, folga: number): boolean =>
  m.tMinX[n]! <= b.max[0] + folga && m.tMaxX[n]! >= b.min[0] - folga &&
  m.tMinY[n]! <= b.max[1] + folga && m.tMaxY[n]! >= b.min[1] - folga &&
  m.tMinZ[n]! <= b.max[2] + folga && m.tMaxZ[n]! >= b.min[2] - folga;

export const areaXYZ = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): number => {
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
};

const distXYZ = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): number =>
  Math.hypot(ax - bx, ay - by, az - bz);

export const foraCaixaXYZ = (
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number,
  b: Solido, folga: number,
): boolean =>
  (Math.min(ax, bx, cx) > b.max[0] + folga || Math.max(ax, bx, cx) < b.min[0] - folga) ||
  (Math.min(ay, by, cy) > b.max[1] + folga || Math.max(ay, by, cy) < b.min[1] - folga) ||
  (Math.min(az, bz, cz) > b.max[2] + folga || Math.max(az, bz, cz) < b.min[2] - folga);

export const pertoSupXYZ = (
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number,
  bm: MalhaMm, folga: number,
): boolean =>
  temTriNaCaixa(
    bm,
    Math.min(ax, bx, cx) - folga, Math.max(ax, bx, cx) + folga,
    Math.min(ay, by, cy) - folga, Math.max(ay, by, cy) + folga,
    Math.min(az, bz, cz) - folga, Math.max(az, bz, cz) + folga,
  );

/** Mapa/conjunto de chave numérica exata de 51 bits (fallback string só para corpos > 6,5 m). */
export function criarChaveVertice(s: Solido): (x: number, y: number, z: number) => number | string {
  const ox = Math.floor(s.min[0] * 20) - 2048;
  const oy = Math.floor(s.min[1] * 20) - 2048;
  const oz = Math.floor(s.min[2] * 20) - 2048;
  return (x: number, y: number, z: number): number | string => {
    const ix = Math.round(x * 20) - ox;
    const iy = Math.round(y * 20) - oy;
    const iz = Math.round(z * 20) - oz;
    if (ix >= 0 && ix < 131072 && iy >= 0 && iy < 131072 && iz >= 0 && iz < 131072) {
      return (iz * 131072 + iy) * 131072 + ix;
    }
    return `${ix},${iy},${iz}`;
  };
}

/** `b` corta `a` em dois: o que sobra de `a` fora de `b` fica em pedaços separados (escalar, zero alocação). */
export function atravessa(a: ParteConferir, b: ParteConferir): boolean {
  const bs = b.s;
  const am = a.m;
  const bm = b.m;
  const coords = am.coords;
  const espessura = Math.min(bs.max[0] - bs.min[0], bs.max[1] - bs.min[1], bs.max[2] - bs.min[2]);
  const area = a.area;
  const h = Math.max(2.5, Math.min(10, espessura / 2), Math.sqrt(area / 12000));
  const hSq = h * h;

  const cruzamIdx: number[] = [];
  const foraIdx: number[] = [];
  for (let n = 0; n < am.tris.length; n++) {
    if (triIntersectaCaixa(am, n, bs, 0.5)) cruzamIdx.push(n);
    else foraIdx.push(n);
  }
  if (cruzamIdx.length === 0) return false;

  // Fase 1: leitura pura escalar — retorna no primeiro ponto realmente cortado.
  const temCortado = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): boolean => {
    if (foraCaixaXYZ(ax, ay, az, bx, by, bz, cx, cy, cz, bs, 0.3)) return false;
    if (!pertoSupXYZ(ax, ay, az, bx, by, bz, cx, cy, cz, bm, 0.3)) {
      return dentroXYZ(bm, (ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3);
    }
    const l0 = (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2 > hSq;
    const l1 = (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2 > hSq;
    const l2 = (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2 > hSq;
    const quantos = (l0 ? 1 : 0) + (l1 ? 1 : 0) + (l2 ? 1 : 0);
    if (quantos === 0) {
      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
      return pontoNaCaixaXYZ(mx, my, mz, bs, 0.3) && dentroXYZ(bm, mx, my, mz) && !pertoXYZ(bm, mx, my, mz, 0.3);
    }
    if (quantos === 3) {
      const abx = (ax + bx) * 0.5, aby = (ay + by) * 0.5, abz = (az + bz) * 0.5;
      const bcx = (bx + cx) * 0.5, bcy = (by + cy) * 0.5, bcz = (bz + cz) * 0.5;
      const cax = (cx + ax) * 0.5, cay = (cy + ay) * 0.5, caz = (cz + az) * 0.5;
      return temCortado(ax, ay, az, abx, aby, abz, cax, cay, caz) ||
        temCortado(abx, aby, abz, bx, by, bz, bcx, bcy, bcz) ||
        temCortado(cax, cay, caz, bcx, bcy, bcz, cx, cy, cz) ||
        temCortado(abx, aby, abz, bcx, bcy, bcz, cax, cay, caz);
    }
    const i = quantos === 1 ? (l0 ? 0 : l1 ? 1 : 2) : ((!l0 ? 0 : !l1 ? 1 : 2) + 1) % 3;
    const vax = i === 0 ? ax : i === 1 ? bx : cx, vay = i === 0 ? ay : i === 1 ? by : cy, vaz = i === 0 ? az : i === 1 ? bz : cz;
    const vbx = i === 0 ? bx : i === 1 ? cx : ax, vby = i === 0 ? by : i === 1 ? cy : ay, vbz = i === 0 ? bz : i === 1 ? cz : az;
    const vcx = i === 0 ? cx : i === 1 ? ax : bx, vcy = i === 0 ? cy : i === 1 ? ay : by, vcz = i === 0 ? cz : i === 1 ? az : bz;
    const abx = (vax + vbx) * 0.5, aby = (vay + vby) * 0.5, abz = (vaz + vbz) * 0.5;
    if (quantos === 1) return temCortado(vax, vay, vaz, abx, aby, abz, vcx, vcy, vcz) || temCortado(abx, aby, abz, vbx, vby, vbz, vcx, vcy, vcz);
    const bcx = (vbx + vcx) * 0.5, bcy = (vby + vcy) * 0.5, bcz = (vbz + vcz) * 0.5;
    return temCortado(abx, aby, abz, vbx, vby, vbz, bcx, bcy, bcz) || temCortado(vax, vay, vaz, abx, aby, abz, bcx, bcy, bcz) || temCortado(vax, vay, vaz, bcx, bcy, bcz, vcx, vcy, vcz);
  };
  let achouCorte = false;
  for (let idx = 0; idx < cruzamIdx.length; idx++) {
    const o = cruzamIdx[idx]! * 9;
    if (temCortado(coords[o]!, coords[o + 1]!, coords[o + 2]!, coords[o + 3]!, coords[o + 4]!, coords[o + 5]!, coords[o + 6]!, coords[o + 7]!, coords[o + 8]!)) {
      achouCorte = true;
      break;
    }
  }
  if (!achouCorte) return false;

  // Fase 2: union-find com chave numérica exata e subdivisão escalar (zero alocação de {a,b,c}).
  const chave = criarChaveVertice(a.s);
  const ids = new Map<number | string, number>();
  const pai: number[] = [];
  const raiz = (i: number): number => {
    let r = i;
    while (pai[r] !== r) r = pai[r]!;
    let cur = i;
    while (pai[cur] !== r) { const next = pai[cur]!; pai[cur] = r; cur = next; }
    return r;
  };
  const vertice = (x: number, y: number, z: number): number => {
    const k = chave(x, y, z);
    let i = ids.get(k);
    if (i === undefined) { ids.set(k, (i = pai.length)); pai.push(i); }
    return i;
  };
  const unir = (i: number, j: number): void => {
    const ri = raiz(i), rj = raiz(j);
    if (ri !== rj) pai[rj] = ri;
  };

  const sobrasV: number[] = [];
  const sobrasA: number[] = [];
  const amostraV: number[] = [];
  const amostraX: number[] = [];
  const amostraY: number[] = [];
  const amostraZ: number[] = [];
  const naoDiv: number[] = [];

  const emitSobra = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, guardar: boolean): void => {
    if (guardar) { naoDiv.push(ax, ay, az, bx, by, bz, cx, cy, cz); return; }
    const i = vertice(ax, ay, az), j = vertice(bx, by, bz), k = vertice(cx, cy, cz);
    unir(i, j); unir(i, k);
    sobrasV.push(i); sobrasA.push(areaXYZ(ax, ay, az, bx, by, bz, cx, cy, cz));
    amostraV.push(i, j, k);
    amostraX.push(ax, bx, cx); amostraY.push(ay, by, cy); amostraZ.push(az, bz, cz);
  };

  const dividirFronteira = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void => {
    if (foraCaixaXYZ(ax, ay, az, bx, by, bz, cx, cy, cz, bs, 0.3)) {
      emitSobra(ax, ay, az, bx, by, bz, cx, cy, cz, true);
      return;
    }
    if (!pertoSupXYZ(ax, ay, az, bx, by, bz, cx, cy, cz, bm, 0.3)) {
      if (!dentroXYZ(bm, (ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3)) {
        emitSobra(ax, ay, az, bx, by, bz, cx, cy, cz, true);
      }
      return;
    }
    const l0 = (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2 > hSq;
    const l1 = (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2 > hSq;
    const l2 = (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2 > hSq;
    const quantos = (l0 ? 1 : 0) + (l1 ? 1 : 0) + (l2 ? 1 : 0);
    if (quantos === 0) {
      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3;
      if (pontoNaCaixaXYZ(mx, my, mz, bs, 0.3) && dentroXYZ(bm, mx, my, mz) && !pertoXYZ(bm, mx, my, mz, 0.3)) return;
      emitSobra(ax, ay, az, bx, by, bz, cx, cy, cz, false);
      return;
    }
    if (quantos === 3) {
      const abx = (ax + bx) * 0.5, aby = (ay + by) * 0.5, abz = (az + bz) * 0.5;
      const bcx = (bx + cx) * 0.5, bcy = (by + cy) * 0.5, bcz = (bz + cz) * 0.5;
      const cax = (cx + ax) * 0.5, cay = (cy + ay) * 0.5, caz = (cz + az) * 0.5;
      dividirFronteira(ax, ay, az, abx, aby, abz, cax, cay, caz);
      dividirFronteira(abx, aby, abz, bx, by, bz, bcx, bcy, bcz);
      dividirFronteira(cax, cay, caz, bcx, bcy, bcz, cx, cy, cz);
      dividirFronteira(abx, aby, abz, bcx, bcy, bcz, cax, cay, caz);
      return;
    }
    const i = quantos === 1 ? (l0 ? 0 : l1 ? 1 : 2) : ((!l0 ? 0 : !l1 ? 1 : 2) + 1) % 3;
    const vax = i === 0 ? ax : i === 1 ? bx : cx, vay = i === 0 ? ay : i === 1 ? by : cy, vaz = i === 0 ? az : i === 1 ? bz : cz;
    const vbx = i === 0 ? bx : i === 1 ? cx : ax, vby = i === 0 ? by : i === 1 ? cy : ay, vbz = i === 0 ? bz : i === 1 ? cz : az;
    const vcx = i === 0 ? cx : i === 1 ? ax : bx, vcy = i === 0 ? cy : i === 1 ? ay : by, vcz = i === 0 ? cz : i === 1 ? az : bz;
    const abx = (vax + vbx) * 0.5, aby = (vay + vby) * 0.5, abz = (vaz + vbz) * 0.5;
    if (quantos === 1) {
      dividirFronteira(vax, vay, vaz, abx, aby, abz, vcx, vcy, vcz);
      dividirFronteira(abx, aby, abz, vbx, vby, vbz, vcx, vcy, vcz);
      return;
    }
    const bcx = (vbx + vcx) * 0.5, bcy = (vby + vcy) * 0.5, bcz = (vbz + vcz) * 0.5;
    dividirFronteira(abx, aby, abz, vbx, vby, vbz, bcx, bcy, bcz);
    dividirFronteira(vax, vay, vaz, abx, aby, abz, bcx, bcy, bcz);
    dividirFronteira(vax, vay, vaz, bcx, bcy, bcz, vcx, vcy, vcz);
  };

  const areaMin = Math.max(15, area * 0.004);
  const cruzAtivos: number[] = [];
  let areaAtivos = 0;
  let caMinX = Infinity, caMaxX = -Infinity, caMinY = Infinity, caMaxY = -Infinity, caMinZ = Infinity, caMaxZ = -Infinity;

  // Pré-checagem topológica exata: une triângulos intactos antes de subdividir `cruzAtivos`.
  for (let idx = 0; idx < foraIdx.length; idx++) {
    const o = foraIdx[idx]! * 9;
    const ax = coords[o]!, ay = coords[o + 1]!, az = coords[o + 2]!;
    const bx = coords[o + 3]!, by = coords[o + 4]!, bz = coords[o + 5]!;
    const cx = coords[o + 6]!, cy = coords[o + 7]!, cz = coords[o + 8]!;
    const i = vertice(ax, ay, az), j = vertice(bx, by, bz), k = vertice(cx, cy, cz);
    unir(i, j); unir(i, k);
    sobrasV.push(i); sobrasA.push(areaXYZ(ax, ay, az, bx, by, bz, cx, cy, cz));
    amostraV.push(i, j, k);
    amostraX.push(ax, bx, cx); amostraY.push(ay, by, cy); amostraZ.push(az, bz, cz);
    naoDiv.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  }
  for (let idx = 0; idx < cruzamIdx.length; idx++) {
    const n = cruzamIdx[idx]!;
    const o = n * 9;
    const ax = coords[o]!, ay = coords[o + 1]!, az = coords[o + 2]!;
    const bx = coords[o + 3]!, by = coords[o + 4]!, bz = coords[o + 5]!;
    const cx = coords[o + 6]!, cy = coords[o + 7]!, cz = coords[o + 8]!;
    if (!pertoSupXYZ(ax, ay, az, bx, by, bz, cx, cy, cz, bm, 0.3) &&
        !dentroXYZ(bm, (ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3)) {
      const i = vertice(ax, ay, az), j = vertice(bx, by, bz), k = vertice(cx, cy, cz);
      unir(i, j); unir(i, k);
      sobrasV.push(i); sobrasA.push(areaXYZ(ax, ay, az, bx, by, bz, cx, cy, cz));
      amostraV.push(i, j, k);
      amostraX.push(ax, bx, cx); amostraY.push(ay, by, cy); amostraZ.push(az, bz, cz);
      naoDiv.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    } else {
      cruzAtivos.push(n);
      areaAtivos += areaXYZ(ax, ay, az, bx, by, bz, cx, cy, cz);
      if (am.tMinX[n]! < caMinX) caMinX = am.tMinX[n]!;
      if (am.tMaxX[n]! > caMaxX) caMaxX = am.tMaxX[n]!;
      if (am.tMinY[n]! < caMinY) caMinY = am.tMinY[n]!;
      if (am.tMaxY[n]! > caMaxY) caMaxY = am.tMaxY[n]!;
      if (am.tMinZ[n]! < caMinZ) caMinZ = am.tMinZ[n]!;
      if (am.tMaxZ[n]! > caMaxZ) caMaxZ = am.tMaxZ[n]!;
    }
  }
  if (areaAtivos <= areaMin) {
    const gPre = new Map<number, number>();
    let nGrandesPre = 0;
    for (let s = 0; s < sobrasV.length; s++) {
      const r = raiz(sobrasV[s]!);
      const prev = gPre.get(r) ?? 0;
      const nxt = prev + sobrasA[s]!;
      gPre.set(r, nxt);
      if (prev <= areaMin && nxt > areaMin) nGrandesPre += 1;
    }
    if (nGrandesPre <= 1) return false;
  }

  const naoDivBase = naoDiv.length;
  for (let idx = 0; idx < cruzAtivos.length; idx++) {
    const o = cruzAtivos[idx]! * 9;
    dividirFronteira(coords[o]!, coords[o + 1]!, coords[o + 2]!, coords[o + 3]!, coords[o + 4]!, coords[o + 5]!, coords[o + 6]!, coords[o + 7]!, coords[o + 8]!);
  }

  const ligarAresta = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, iv: number, jv: number, prof: number): void => {
    if (prof > 10 || distXYZ(ax, ay, az, bx, by, bz) <= h) return;
    const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5, mz = (az + bz) * 0.5;
    const idm = ids.get(chave(mx, my, mz));
    if (idm !== undefined) {
      unir(iv, idm); unir(jv, idm);
      ligarAresta(ax, ay, az, mx, my, mz, iv, idm, prof + 1);
      ligarAresta(mx, my, mz, bx, by, bz, idm, jv, prof + 1);
    }
  };
  for (let q = 0; q < naoDivBase; q += 9) {
    const ax = naoDiv[q]!, ay = naoDiv[q + 1]!, az = naoDiv[q + 2]!;
    const bx = naoDiv[q + 3]!, by = naoDiv[q + 4]!, bz = naoDiv[q + 5]!;
    const cx = naoDiv[q + 6]!, cy = naoDiv[q + 7]!, cz = naoDiv[q + 8]!;
    if (Math.max(ax, bx, cx) < caMinX - 0.5 || Math.min(ax, bx, cx) > caMaxX + 0.5 ||
        Math.max(ay, by, cy) < caMinY - 0.5 || Math.min(ay, by, cy) > caMaxY + 0.5 ||
        Math.max(az, bz, cz) < caMinZ - 0.5 || Math.min(az, bz, cz) > caMaxZ + 0.5) continue;
    const i = vertice(ax, ay, az), j = vertice(bx, by, bz), k = vertice(cx, cy, cz);
    ligarAresta(ax, ay, az, bx, by, bz, i, j, 0);
    ligarAresta(bx, by, bz, cx, cy, cz, j, k, 0);
    ligarAresta(cx, cy, cz, ax, ay, az, k, i, 0);
  }
  for (let q = naoDivBase; q < naoDiv.length; q += 9) {
    const ax = naoDiv[q]!, ay = naoDiv[q + 1]!, az = naoDiv[q + 2]!;
    const bx = naoDiv[q + 3]!, by = naoDiv[q + 4]!, bz = naoDiv[q + 5]!;
    const cx = naoDiv[q + 6]!, cy = naoDiv[q + 7]!, cz = naoDiv[q + 8]!;
    const i = vertice(ax, ay, az), j = vertice(bx, by, bz), k = vertice(cx, cy, cz);
    unir(i, j); unir(i, k);
    ligarAresta(ax, ay, az, bx, by, bz, i, j, 0);
    ligarAresta(bx, by, bz, cx, cy, cz, j, k, 0);
    ligarAresta(cx, cy, cz, ax, ay, az, k, i, 0);
    sobrasV.push(i); sobrasA.push(areaXYZ(ax, ay, az, bx, by, bz, cx, cy, cz));
    amostraV.push(i, j, k);
    amostraX.push(ax, bx, cx); amostraY.push(ay, by, cy); amostraZ.push(az, bz, cz);
  }

  const grupos = new Map<number, number>();
  for (let s = 0; s < sobrasV.length; s++) {
    const r = raiz(sobrasV[s]!);
    grupos.set(r, (grupos.get(r) ?? 0) + sobrasA[s]!);
  }
  const grandes = new Set<number>();
  for (const [g, tamanho] of grupos) if (tamanho > areaMin) grandes.add(g);
  if (grandes.size < 2) return false;

  const comSaida = new Set<number>();
  for (let k = 0; k < amostraV.length; k++) {
    const r = raiz(amostraV[k]!);
    if (!grandes.has(r) || comSaida.has(r)) continue;
    const px = amostraX[k]!, py = amostraY[k]!, pz = amostraZ[k]!;
    if (!pontoNaCaixaXYZ(px, py, pz, bs, SAIDA_MINIMA) || !pertoXYZ(bm, px, py, pz, SAIDA_MINIMA)) {
      comSaida.add(r);
      if (comSaida.size >= 2) return true;
    }
  }
  return false;
}
