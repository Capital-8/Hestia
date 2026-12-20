import type { ConexaoPonta, PontoRoteavelFiacao, RetExp } from './quadroFiacaoRoteadorTipos.ts';
import { idxIntervalo, normalizarFuga, segmentoCruzaRect } from './quadroFiacaoRoteadorGeometria.ts';

/*
 * Conexões de um terminal do quadro às pistas alcançáveis por um trecho reto curto na direção do borne (ficha
 * elet-quadro-fiacao). Puro, determinístico e em milímetros.
 */

export interface AmbienteConexoesFiacao {
  obstaculos: readonly RetExp[];
  hz: readonly number[];
  vx: readonly number[];
  hFreeX: ReadonlyArray<ReadonlyArray<[number, number]>>;
  vFreeZ: ReadonlyArray<ReadonlyArray<[number, number]>>;
  hInter: Int16Array;
  vInter: Int16Array;
  valido: Uint8Array;
  nx: number;
  nz: number;
  A: number;
}

export function criarConexoesDoPonto(
  ponto: PontoRoteavelFiacao,
  ignorar: readonly RetExp[],
  amb: AmbienteConexoesFiacao,
): ConexaoPonta[] {
  const { obstaculos, hz, vx, hFreeX, vFreeZ, hInter, vInter, valido, nx, nz, A } = amb;
  const x = ponto.posicao[0];
  const z = ponto.posicao[2];
  const fuga = normalizarFuga(ponto, A);
  const vertical = Math.abs(fuga.dz) >= Math.abs(fuga.dx) && Math.abs(fuga.dz) > 1e-9;
  const saida: ConexaoPonta[] = [];
  const stubLivre = (ex: number, ez: number): boolean => {
    for (const o of obstaculos) {
      if (ignorar.includes(o)) continue;
      if (segmentoCruzaRect(x, z, ex, ez, o)) return false;
    }
    return true;
  };
  if (vertical) {
    const sinal = fuga.dz > 0 ? 1 : -1;
    const ordem = hz.map((zT, id) => ({ id, zT, d: (zT - z) * sinal })).filter((q) => q.d >= -1e-6).sort((a, b) => a.d - b.d || a.id - b.id);
    for (const { id, zT, d } of ordem) {
      if (!stubLivre(x, zT)) break;
      const free = hFreeX[id]!;
      const int = idxIntervalo(free, x);
      if (int < 0) { continue; }
      const [a, b] = free[int]!;
      const nos: Array<{ id: number; custo: number }> = [];
      for (let ix = 0; ix < nx; ix++) {
        const xv = vx[ix]!;
        if (xv < a - 1e-6 || xv > b + 1e-6) continue;
        const nodeId = id * nx + ix;
        if (!valido[nodeId]) continue;
        if (hInter[nodeId] !== int) continue;
        nos.push({ id: nodeId, custo: Math.abs(xv - x) });
      }
      nos.sort((p, q) => p.custo - q.custo || p.id - q.id);
      if (nos.length > 0) {
        saida.push({ eixo: 'h', trackId: id, stubMm: d, entryX: x, entryZ: zT, nos: nos.slice(0, 2), intervalo: int });
      }
      if (saida.length >= 32) break;
    }
    return saida;
  }
  if (Math.abs(fuga.dx) > 1e-9) {
    const sinal = fuga.dx > 0 ? 1 : -1;
    const ordem = vx.map((xT, id) => ({ id, xT, d: (xT - x) * sinal })).filter((q) => q.d >= -1e-6).sort((a, b) => a.d - b.d || a.id - b.id);
    for (const { id, xT, d } of ordem) {
      if (!stubLivre(xT, z)) break;
      const free = vFreeZ[id]!;
      const int = idxIntervalo(free, z);
      if (int < 0) continue;
      const [a, b] = free[int]!;
      const nos: Array<{ id: number; custo: number }> = [];
      for (let iz = 0; iz < nz; iz++) {
        const zv = hz[iz]!;
        if (zv < a - 1e-6 || zv > b + 1e-6) continue;
        const nodeId = iz * nx + id;
        if (!valido[nodeId]) continue;
        if (vInter[nodeId] !== int) continue;
        nos.push({ id: nodeId, custo: Math.abs(zv - z) });
      }
      nos.sort((p, q) => p.custo - q.custo || p.id - q.id);
      if (nos.length > 0) {
        saida.push({ eixo: 'v', trackId: id, stubMm: d, entryX: xT, entryZ: z, nos: nos.slice(0, 2), intervalo: int });
      }
      if (saida.length >= 32) break;
    }
  }
  return saida;
}
