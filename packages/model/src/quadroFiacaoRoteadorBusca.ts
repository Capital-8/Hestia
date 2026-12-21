import type { ConexaoPonta, LimitesBuscaFiacao, PontoRoteavelFiacao } from './quadroFiacaoRoteadorTipos.ts';
import { r3 } from './quadroFiacaoRoteadorTipos.ts';
import { FilaFiacao, segmentosDe, simplificarPlan, type OccupiedInterval } from './quadroFiacaoRoteadorGeometria.ts';

/*
 * Busca de rota por fio no roteador da fiação do quadro (ficha elet-quadro-fiacao-ortogonal): rota direta na mesma
 * pista, busca A* na grade de pistas com estado de direção, penalidades de sobreposição/cruzamento/curva e conversão
 * da polilinha 2D em pontos 3D ortogonais com raios de curva. Puro, determinístico e em milímetros.
 */

export const TOL_SEG = 1e-5;
const PENALIDADE_SOBREPOSICAO = 300;
const PENALIDADE_CRUZAMENTO = 150;
const PENALIDADE_CURVA = 8;
const PENALIDADE_TRACK_FUNCAO = 70;

export function montarPontos3d(
  plan: ReadonlyArray<[number, number]>,
  pDe: [number, number, number],
  pPara: [number, number, number],
  yRota: number,
): Array<[number, number, number]> {
  const pts: Array<[number, number, number]> = [];
  const empilhar = (p: [number, number, number]): void => {
    const u = pts[pts.length - 1];
    if (u && Math.hypot(p[0] - u[0], p[1] - u[1], p[2] - u[2]) < TOL_SEG) return;
    pts.push(p);
  };
  if (plan.length === 0) return [];
  const inici = plan[0]!;
  const fim = plan[plan.length - 1]!;
  empilhar([pDe[0], pDe[1], pDe[2]]);
  void inici;
  empilhar([pDe[0], yRota, pDe[2]]);
  for (let i = 1; i < plan.length - 1; i++) {
    const p = plan[i]!;
    empilhar([p[0], yRota, p[1]]);
  }
  empilhar([fim[0], yRota, fim[1]]);
  empilhar([pPara[0], pPara[1], pPara[2]]);
  if (pts.length < 2) {
    return [
      [pDe[0], pDe[1], pDe[2]],
      [pPara[0], pPara[1], pPara[2]],
    ];
  }
  return pts;
}

export function raiosDosPontos3d(pontos: ReadonlyArray<readonly [number, number, number]>, raioPreferido: number): number[] {
  const raios: number[] = [];
  for (let i = 1; i < pontos.length - 1; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    const c = pontos[i + 1]!;
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const l2 = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
    const dot = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) + (b[2] - a[2]) * (c[2] - b[2])) / Math.max(1e-9, l1 * l2);
    if (Math.abs(dot) >= 0.999) { raios.push(0); continue; }
    const limite = Math.min(l1, l2) * 0.45;
    const r = Math.min(raioPreferido, limite);
    raios.push(r > 0.05 ? r3(r) : 0);
  }
  return raios;
}

export interface AmbienteBuscaFiacao {
  hz: readonly number[];
  vx: readonly number[];
  nx: number;
  nz: number;
  hInter: Int16Array;
  vInter: Int16Array;
  valido: Uint8Array;
  hNos: Uint16Array;
  vNos: Uint16Array;
  ocupH: OccupiedInterval[][];
  ocupV: OccupiedInterval[][];
  ocupHEdge: Uint16Array;
  ocupVEdge: Uint16Array;
  hTrackIndex: (z: number) => number;
  vTrackIndex: (x: number) => number;
  sobrepoe: (lista: readonly OccupiedInterval[], a: number, b: number) => boolean;
  limites?: LimitesBuscaFiacao;
  grupoAtual?: string;
  hGrupo?: ReadonlyArray<ReadonlySet<string>>;
  vGrupo?: ReadonlyArray<ReadonlySet<string>>;
}

export interface MotorBuscaFiacao {
  buscar(
    amb: AmbienteBuscaFiacao,
    pDe: PontoRoteavelFiacao,
    pPara: PontoRoteavelFiacao,
    conDe: readonly ConexaoPonta[],
    conPara: readonly ConexaoPonta[],
  ): Array<[number, number]> | null;
}

export function criarMotorBuscaFiacao(totalEstados: number): MotorBuscaFiacao {
  const gScore = new Float64Array(totalEstados);
  const fScore = new Float64Array(totalEstados);
  const parent = new Int32Array(totalEstados);
  const startOf = new Int16Array(totalEstados);
  const vis = new Uint32Array(totalEstados);
  // Arrays de apoio para a fila (reaproveitados).
  const fila = new FilaFiacao();
  let stamp = 0;

  const buscar = (
    amb: AmbienteBuscaFiacao,
    pDe: PontoRoteavelFiacao,
    pPara: PontoRoteavelFiacao,
    conDe: readonly ConexaoPonta[],
    conPara: readonly ConexaoPonta[],
  ): Array<[number, number]> | null => {
    const { hz, vx, nx, nz, hInter, vInter, valido, hNos, vNos, ocupH, ocupV, ocupHEdge, ocupVEdge, hTrackIndex, vTrackIndex, sobrepoe } = amb;
    const nxE = Math.max(0, nx - 1);
    const limites = amb.limites;
    const dentro = (id: number): boolean => {
      if (!limites) return true;
      const iz = Math.floor(id / nx);
      const ix = id - iz * nx;
      const x = vx[ix]!, z = hz[iz]!;
      return x >= limites.xMin - 1e-6 && x <= limites.xMax + 1e-6 && z >= limites.zMin - 1e-6 && z <= limites.zMax + 1e-6;
    };
    const planoDentro = (plano: ReadonlyArray<[number, number]>): boolean => {
      if (!limites) return true;
      for (let i = 1; i + 1 < plano.length; i++) {
        const [px, pz] = plano[i]!;
        if (px < limites.xMin - 1e-6 || px > limites.xMax + 1e-6 || pz < limites.zMin - 1e-6 || pz > limites.zMax + 1e-6) return false;
      }
      return true;
    };
    const grupoConflita = (set: ReadonlySet<string> | undefined): boolean => {
      if (!set || set.size === 0 || !amb.grupoAtual) return false;
      for (const g of set) if (g !== amb.grupoAtual) return true;
      return false;
    };
    const penalidadeTrecho = (a: [number, number], b: [number, number]): number => {
      const x1 = a[0], z1 = a[1], x2 = b[0], z2 = b[1];
      if (Math.abs(z1 - z2) < TOL_SEG) {
        const ti = hTrackIndex(z1);
        if (ti < 0) return 0;
        const lo = Math.min(x1, x2), hi = Math.max(x1, x2);
        let pen = sobrepoe(ocupH[ti]!, lo, hi) ? PENALIDADE_SOBREPOSICAO : 0;
        if (grupoConflita(amb.hGrupo?.[ti])) pen += PENALIDADE_TRACK_FUNCAO * Math.max(1, Math.round((hi - lo) / 20));
        let cruz = 0;
        for (let ix = 0; ix < nx; ix++) {
          const xv = vx[ix]!;
          if (xv < lo - 1e-5 || xv > hi + 1e-5) continue;
          cruz += vNos[ti * nx + ix]!;
        }
        if (cruz > 0) pen += PENALIDADE_CRUZAMENTO * cruz;
        return pen;
      }
      if (Math.abs(x1 - x2) < TOL_SEG) {
        const vi = vTrackIndex(x1);
        if (vi < 0) return 0;
        const lo = Math.min(z1, z2), hi = Math.max(z1, z2);
        let pen = sobrepoe(ocupV[vi]!, lo, hi) ? PENALIDADE_SOBREPOSICAO : 0;
        if (grupoConflita(amb.vGrupo?.[vi])) pen += PENALIDADE_TRACK_FUNCAO * Math.max(1, Math.round((hi - lo) / 20));
        let cruz = 0;
        for (let iz = 0; iz < nz; iz++) {
          const zv = hz[iz]!;
          if (zv < lo - 1e-5 || zv > hi + 1e-5) continue;
          cruz += hNos[iz * nx + vi]!;
        }
        if (cruz > 0) pen += PENALIDADE_CRUZAMENTO * cruz;
        return pen;
      }
      return 0;
    };

    // Rota direta na mesma pista (quando origem e destino entram na mesma pista e o trecho está livre).
    const conParaPorPista = new Map<string, ConexaoPonta[]>();
    for (const cp of conPara) {
      const k = `${cp.eixo}:${cp.trackId}:${cp.intervalo}`;
      const listaK = conParaPorPista.get(k);
      if (listaK) listaK.push(cp);
      else conParaPorPista.set(k, [cp]);
    }
    let melhorPlano: Array<[number, number]> | null = null;
    let melhorCusto = Infinity;
    let melhorCustoBaseDireto = Infinity;
    let melhorPenalidadeDireto = Infinity;
    for (const cd of conDe) {
      const listaCp = conParaPorPista.get(`${cd.eixo}:${cd.trackId}:${cd.intervalo}`);
      if (!listaCp) continue;
      const alongDe = cd.eixo === 'h' ? pDe.posicao[0] : pDe.posicao[2];
      for (const cp of listaCp) {
        const alongPara = cp.eixo === 'h' ? pPara.posicao[0] : pPara.posicao[2];
        const base = cd.stubMm + cp.stubMm + (cd.custoDirecao ?? 0) + (cp.custoDirecao ?? 0) + Math.abs(alongDe - alongPara);
        if (base >= melhorCusto - 1e-9) continue;
        const planoDireto: Array<[number, number]> = [
          [pDe.posicao[0], pDe.posicao[2]],
          [cd.entryX, cd.entryZ],
          [cp.entryX, cp.entryZ],
          [pPara.posicao[0], pPara.posicao[2]],
        ];
        if (!planoDentro(planoDireto)) continue;
        let pen = 0;
        for (const seg of segmentosDe(simplificarPlan(planoDireto))) {
          pen += penalidadeTrecho([seg.x1, seg.z1], [seg.x2, seg.z2]);
        }
        const custo = base + pen;
        if (custo < melhorCusto - 1e-9) {
          melhorCusto = custo;
          melhorPlano = planoDireto;
          melhorCustoBaseDireto = base;
          melhorPenalidadeDireto = pen;
        }
      }
    }

    const alvoMap = new Map<number, { custo: number; con: ConexaoPonta }>();
    for (const cp of conPara) {
      for (const no of cp.nos) {
        if (!dentro(no.id)) continue;
        const custo = cp.stubMm + (cp.custoDirecao ?? 0) + no.custo;
        const atual = alvoMap.get(no.id);
        if (!atual || custo < atual.custo - 1e-9) alvoMap.set(no.id, { custo, con: cp });
      }
    }

    // Busca A* na grade de pistas, com estado de direção para preferir trechos retos e penalizar sobreposição/cruzamento.
    while (!fila.vazia) fila.pop();
    stamp += 1;
    let melhorTotal = melhorCusto;
    let melhorEndState = -1;
    let melhorStart = -1;
    let melhorConPara: ConexaoPonta | null = null;
    let melhorPlanoAStar: Array<[number, number]> | null = null;
    const destX = pPara.posicao[0];
    const destZ = pPara.posicao[2];
    const hDeNo = (id: number): number => {
      const iz = Math.floor(id / nx);
      const ix = id - iz * nx;
      return Math.abs(vx[ix]! - destX) + Math.abs(hz[iz]! - destZ);
    };
    const manhattan = Math.abs(pDe.posicao[0] - pPara.posicao[0]) + Math.abs(pDe.posicao[2] - pPara.posicao[2]);
    const diretoOtimo = melhorPlano !== null && melhorPenalidadeDireto <= 1e-9 && melhorCustoBaseDireto <= manhattan + 1e-4;
    if (!diretoOtimo) for (let ci = 0; ci < conDe.length; ci++) {
      const cd = conDe[ci]!;
      let penPistaInicial = 0;
      if (amb.grupoAtual) {
        const set = cd.eixo === 'h' ? amb.hGrupo?.[cd.trackId] : amb.vGrupo?.[cd.trackId];
        if (grupoConflita(set)) penPistaInicial = PENALIDADE_TRACK_FUNCAO;
      }
      for (const no of cd.nos) {
        if (!valido[no.id] || !dentro(no.id)) continue;
        const g = cd.stubMm + (cd.custoDirecao ?? 0) + no.custo + penPistaInicial;
        const h = hDeNo(no.id);
        const f = g + h;
        if (f >= melhorTotal - 1e-9 && melhorPlano !== null) continue;
        for (const dir of [0, 1] as const) {
          const st = no.id * 2 + dir;
          if (vis[st] !== stamp || g < gScore[st]! - 1e-9) {
            vis[st] = stamp;
            gScore[st] = g;
            fScore[st] = f;
            parent[st] = -1;
            startOf[st] = ci;
            fila.push(f, st, h);
          }
        }
      }
    }
    while (!fila.vazia) {
      const top = fila.pop()!;
      const estado = top.valor;
      if (vis[estado] !== stamp || top.custo !== fScore[estado]!) continue;
      if (top.custo >= melhorTotal - 1e-9) break;
      const id = estado >> 1;
      const dirAtual = estado & 1;
      const gAtual = gScore[estado]!;
      const iz = Math.floor(id / nx);
      const ix = id - iz * nx;
      const alvo = alvoMap.get(id);
      if (alvo) {
        const total = gAtual + alvo.custo;
        if (total < melhorTotal - 1e-9) {
          melhorTotal = total;
          melhorEndState = estado;
          melhorStart = startOf[estado]!;
          melhorConPara = alvo.con;
          melhorPlanoAStar = [] as Array<[number, number]>;
        }
      }
      const relaxar = (id2: number, dir2: 0 | 1, baseCusto: number, pen: number): void => {
        if (!valido[id2] || !dentro(id2)) return;
        const iz2 = Math.floor(id2 / nx);
        const ix2 = id2 - iz2 * nx;
        let penGrupo = 0;
        if (amb.grupoAtual && dirAtual !== dir2) {
          const set = dir2 === 0 ? amb.hGrupo?.[iz2] : amb.vGrupo?.[ix2];
          if (grupoConflita(set)) penGrupo = PENALIDADE_TRACK_FUNCAO;
        }
        const g2 = gAtual + baseCusto + pen + penGrupo + (dirAtual === dir2 ? 0 : PENALIDADE_CURVA);
        if (g2 >= melhorTotal - 1e-9) return;
        const h2 = hDeNo(id2);
        const f2 = g2 + h2;
        if (f2 >= melhorTotal - 1e-9) return;
        const st2 = id2 * 2 + dir2;
        if (vis[st2] !== stamp || g2 < gScore[st2]! - 1e-9) {
          vis[st2] = stamp;
          gScore[st2] = g2;
          fScore[st2] = f2;
          parent[st2] = estado;
          startOf[st2] = startOf[estado]!;
          fila.push(f2, st2, h2);
        }
      };
      // Horizontal (direita / esquerda) na pista H iz.
      if (ix + 1 < nx) {
        const id2 = id + 1;
        if (valido[id2] && hInter[id2] === hInter[id] && hInter[id]! >= 0) {
          const x2 = vx[ix + 1]!;
          let pen = ocupHEdge[iz * nxE + ix] ? PENALIDADE_SOBREPOSICAO : 0;
          const cruz = vNos[id2]! + (ix === 0 ? vNos[id]! : 0);
          if (cruz > 0) pen += PENALIDADE_CRUZAMENTO * cruz;
          relaxar(id2, 0, x2 - vx[ix]!, pen);
        }
      }
      if (ix > 0) {
        const id2 = id - 1;
        if (valido[id2] && hInter[id2] === hInter[id] && hInter[id]! >= 0) {
          const x2 = vx[ix - 1]!;
          let pen = ocupHEdge[iz * nxE + ix - 1] ? PENALIDADE_SOBREPOSICAO : 0;
          const cruz = vNos[id2]!;
          if (cruz > 0) pen += PENALIDADE_CRUZAMENTO * cruz;
          relaxar(id2, 0, vx[ix]! - x2, pen);
        }
      }
      // Vertical (cima / baixo) na pista V ix.
      if (iz + 1 < nz) {
        const id2 = id + nx;
        if (valido[id2] && vInter[id2] === vInter[id] && vInter[id]! >= 0) {
          const z2 = hz[iz + 1]!;
          let pen = ocupVEdge[iz * nx + ix] ? PENALIDADE_SOBREPOSICAO : 0;
          const cruz = hNos[id2]!;
          if (cruz > 0) pen += PENALIDADE_CRUZAMENTO * cruz;
          relaxar(id2, 1, z2 - hz[iz]!, pen);
        }
      }
      if (iz > 0) {
        const id2 = id - nx;
        if (valido[id2] && vInter[id2] === vInter[id] && vInter[id]! >= 0) {
          const z2 = hz[iz - 1]!;
          let pen = ocupVEdge[(iz - 1) * nx + ix] ? PENALIDADE_SOBREPOSICAO : 0;
          const cruz = hNos[id2]!;
          if (cruz > 0) pen += PENALIDADE_CRUZAMENTO * cruz;
          relaxar(id2, 1, hz[iz]! - z2, pen);
        }
      }
    }
    if (melhorEndState >= 0 && melhorConPara && melhorStart >= 0) {
      const nos: Array<[number, number]> = [];
      let cur = melhorEndState;
      let guarda = 0;
      while (cur >= 0 && guarda <= totalEstados) {
        const id = cur >> 1;
        const iz = Math.floor(id / nx);
        const ix = id - iz * nx;
        nos.push([vx[ix]!, hz[iz]!]);
        cur = parent[cur]!;
        guarda += 1;
      }
      nos.reverse();
      const cd = conDe[melhorStart]!;
      const cp = melhorConPara;
      melhorPlanoAStar = [
        [pDe.posicao[0], pDe.posicao[2]],
        [cd.entryX, cd.entryZ],
        ...nos,
        [cp.entryX, cp.entryZ],
        [pPara.posicao[0], pPara.posicao[2]],
      ];
    }
    if (melhorPlanoAStar && melhorTotal < melhorCusto - 1e-9) {
      melhorPlano = melhorPlanoAStar;
    }
    return melhorPlano;
  };

  return { buscar };
}
