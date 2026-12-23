/**
 * Grade de passagem livre de um cômodo: componentes das entradas sem móveis e teste com os móveis já postos.
 */

import type { Ret } from '../tipos.ts';

/** Metade da passagem mínima (m). */
const MEIA_PASSAGEM = 0.3;
const MALHA = 0.1;

export interface BasePassagem {
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  livre: Uint8Array;
  celBase: number[];
  grupos: number[][];
}

export function prepararPassagem(rets: readonly Ret[], paredes: readonly Ret[], entradas: readonly { x: number; y: number }[]): BasePassagem {
  const x0 = Math.min(...rets.map((r) => r.x0));
  const y0 = Math.min(...rets.map((r) => r.y0));
  const nx = Math.ceil((Math.max(...rets.map((r) => r.x1)) - x0) / MALHA) + 1;
  const ny = Math.ceil((Math.max(...rets.map((r) => r.y1)) - y0) / MALHA) + 1;
  const livre = new Uint8Array(nx * ny);
  for (const r of rets) {
    for (let i = Math.max(0, Math.floor((r.x0 - x0) / MALHA)); i <= Math.min(nx - 1, Math.ceil((r.x1 - x0) / MALHA)); i++) {
      for (let j = Math.max(0, Math.floor((r.y0 - y0) / MALHA)); j <= Math.min(ny - 1, Math.ceil((r.y1 - y0) / MALHA)); j++) livre[j * nx + i] = 1;
    }
  }
  const fechar = (r: Ret, f: number): void => {
    const i0 = Math.max(0, Math.ceil((r.x0 - f - x0) / MALHA));
    const i1 = Math.min(nx - 1, Math.floor((r.x1 + f - x0) / MALHA));
    const j0 = Math.max(0, Math.ceil((r.y0 - f - y0) / MALHA));
    const j1 = Math.min(ny - 1, Math.floor((r.y1 + f - y0) / MALHA));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) livre[j * nx + i] = 0;
  };
  const acharCelula = (q: { x: number; y: number }): number => {
    const ci = Math.round((q.x - x0) / MALHA);
    const cj = Math.round((q.y - y0) / MALHA);
    let melhor = -1;
    let dist = 4.6;
    for (let j = Math.max(0, cj - 4); j <= Math.min(ny - 1, cj + 4); j++) {
      for (let i = Math.max(0, ci - 4); i <= Math.min(nx - 1, ci + 4); i++) {
        const d = Math.hypot(i - ci, j - cj);
        if (livre[j * nx + i] && d < dist) {
          dist = d;
          melhor = j * nx + i;
        }
      }
    }
    return melhor;
  };
  for (const p of paredes) fechar(p, MEIA_PASSAGEM - 0.02);
  const pontos = entradas;
  const celBase = pontos.map(acharCelula);
  const grupos = agruparPassagem(livre, nx, ny, pontos.length, celBase);
  return { nx, ny, x0, y0, livre, celBase, grupos };
}

function agruparPassagem(livre: Uint8Array, nx: number, ny: number, total: number, celBase: readonly number[]): number[][] {
  const vistosBase = new Uint8Array(livre.length);
  const agrupado = new Array<boolean>(total).fill(false);
  const grupos: number[][] = [];
  for (let i = 0; i < total; i++) {
    if (agrupado[i]) continue;
    const inicio = celBase[i]!;
    if (inicio >= 0 && !vistosBase[inicio]) {
      const fila = [inicio];
      vistosBase[inicio] = 1;
      while (fila.length) {
        const c = fila.pop()!;
        const ci = c % nx;
        for (const v of [ci > 0 ? c - 1 : -1, ci < nx - 1 ? c + 1 : -1, c - nx, c + nx]) {
          if (v >= 0 && v < livre.length && livre[v] === 1 && !vistosBase[v]) {
            vistosBase[v] = 1;
            fila.push(v);
          }
        }
      }
    }
    const grupo: number[] = [];
    for (let j = 0; j < total; j++) {
      if (agrupado[j]) continue;
      if (celBase[j] === inicio || (inicio >= 0 && celBase[j]! >= 0 && vistosBase[celBase[j]!])) {
        agrupado[j] = true;
        grupo.push(j);
      }
    }
    grupos.push(grupo);
  }
  return grupos;
}

/** De uma entrada do cômodo se chega a todas as outras. */
export function passagemLivre(base: BasePassagem, ocupado: readonly Ret[], pontos: readonly { x: number; y: number }[], usarGruposBase: boolean): boolean {
  const { nx, ny, x0, y0 } = base;
  const livre = base.livre.slice();
  const fechar = (r: Ret, f: number): void => {
    const i0 = Math.max(0, Math.ceil((r.x0 - f - x0) / MALHA));
    const i1 = Math.min(nx - 1, Math.floor((r.x1 + f - x0) / MALHA));
    const j0 = Math.max(0, Math.ceil((r.y0 - f - y0) / MALHA));
    const j1 = Math.min(ny - 1, Math.floor((r.y1 + f - y0) / MALHA));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) livre[j * nx + i] = 0;
  };
  const acharCelula = (q: { x: number; y: number }): number => {
    const ci = Math.round((q.x - x0) / MALHA);
    const cj = Math.round((q.y - y0) / MALHA);
    let melhor = -1;
    let dist = 4.6;
    for (let j = Math.max(0, cj - 4); j <= Math.min(ny - 1, cj + 4); j++) {
      for (let i = Math.max(0, ci - 4); i <= Math.min(nx - 1, ci + 4); i++) {
        const d = Math.hypot(i - ci, j - cj);
        if (livre[j * nx + i] && d < dist) {
          dist = d;
          melhor = j * nx + i;
        }
      }
    }
    return melhor;
  };
  for (const m of ocupado) fechar(m, MEIA_PASSAGEM - 0.02);
  const cel = pontos.map(acharCelula);
  if (cel.some((c) => c < 0)) return false;
  const grupos = usarGruposBase ? base.grupos : (() => {
    const celBase = pontos.map((q) => {
      const ci = Math.round((q.x - x0) / MALHA);
      const cj = Math.round((q.y - y0) / MALHA);
      let melhor = -1;
      let dist = 4.6;
      for (let j = Math.max(0, cj - 4); j <= Math.min(ny - 1, cj + 4); j++) {
        for (let i = Math.max(0, ci - 4); i <= Math.min(nx - 1, ci + 4); i++) {
          const d = Math.hypot(i - ci, j - cj);
          if (base.livre[j * nx + i] && d < dist) {
            dist = d;
            melhor = j * nx + i;
          }
        }
      }
      return melhor;
    });
    return agruparPassagem(base.livre, nx, ny, pontos.length, celBase);
  })();
  const marcas = new Uint32Array(livre.length);
  let geracao = 0;
  for (const grupo of grupos) {
    if (grupo.length < 2) continue;
    const alvosCel = new Set<number>();
    for (const k of grupo) alvosCel.add(cel[k]!);
    const marca = ++geracao;
    const inicio = cel[grupo[0]!]!;
    const fila = [inicio];
    marcas[inicio] = marca;
    let alcancados = alvosCel.has(inicio) ? 1 : 0;
    while (fila.length && alcancados < alvosCel.size) {
      const c = fila.pop()!;
      const ci = c % nx;
      for (const v of [ci > 0 ? c - 1 : -1, ci < nx - 1 ? c + 1 : -1, c - nx, c + nx]) {
        if (v >= 0 && v < livre.length && livre[v] === 1 && marcas[v] !== marca) {
          marcas[v] = marca;
          if (alvosCel.has(v)) alcancados++;
          fila.push(v);
        }
      }
    }
    if (alcancados < alvosCel.size) return false;
  }
  return true;
}
