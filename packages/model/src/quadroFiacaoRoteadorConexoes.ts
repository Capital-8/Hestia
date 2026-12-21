import type { ConexaoPonta, LimitesBuscaFiacao, PontoRoteavelFiacao, RetExp } from './quadroFiacaoRoteadorTipos.ts';
import { idxIntervalo, normalizarFuga, pontoInteriorRect, segmentoCruzaRect } from './quadroFiacaoRoteadorGeometria.ts';

/*
 * Conexões de um terminal do quadro às pistas alcançáveis por um trecho reto curto (fichas elet-quadro-fiacao e
 * elet-quadro-fiacao-ortogonal). Puro, determinístico e em milímetros. A direção pedida pelo borne tem prioridade;
 * quando ela está bloqueada (por exemplo, um terminal de barramento junto ao corpo da barra ou um borne de canto),
 * as outras três direções ortogonais são tentadas para garantir que o fio sempre saia do terminal em linha reta,
 * sem cruzar módulo/barramento/trilho e sem diagonal.
 */

export interface AmbienteConexoesFiacao {
  obstaculos: readonly RetExp[];
  /** Os mesmos obstáculos sem a margem de roteamento, usados para conferir o trecho curto do terminal. */
  obstaculosReais: readonly RetExp[];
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

interface TentativaDirecao {
  eixo: 'h' | 'v';
  sinal: number;
}

function direcoesTentadas(ponto: PontoRoteavelFiacao, A: number): TentativaDirecao[] {
  const fuga = normalizarFuga(ponto, A);
  const vertical = Math.abs(fuga.dz) >= Math.abs(fuga.dx) && Math.abs(fuga.dz) > 1e-9;
  const pref = vertical
    ? { eixo: 'h' as const, sinal: fuga.dz > 0 ? 1 : -1 }
    : { eixo: 'v' as const, sinal: fuga.dx > 0 ? 1 : -1 };
  const oposto = { eixo: pref.eixo, sinal: -pref.sinal };
  const outroSinal = vertical ? (fuga.dx >= 0 ? 1 : -1) : (fuga.dz >= 0 ? 1 : -1);
  const perpA: TentativaDirecao = vertical
    ? { eixo: 'v', sinal: outroSinal }
    : { eixo: 'h', sinal: outroSinal };
  const perpB: TentativaDirecao = { eixo: perpA.eixo, sinal: -perpA.sinal };
  return [pref, oposto, perpA, perpB];
}

function indiceInicial(tracks: readonly number[], valor: number, sinal: number): number {
  let lo = 0;
  let hi = tracks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tracks[mid]! < valor) lo = mid + 1;
    else hi = mid;
  }
  if (sinal > 0) return lo;
  if (lo < tracks.length && Math.abs(tracks[lo]! - valor) <= 1e-6) return lo;
  return lo - 1;
}

function intervaloMaisProximo(intervalos: ReadonlyArray<[number, number]>, v: number): number {
  const exato = idxIntervalo(intervalos, v);
  if (exato >= 0) return exato;
  let melhor = -1;
  let dist = Infinity;
  for (let i = 0; i < intervalos.length; i++) {
    const [a, b] = intervalos[i]!;
    const d = v < a ? a - v : v > b ? v - b : 0;
    if (d < dist) { dist = d; melhor = i; }
  }
  return melhor;
}

export function criarConexoesDoPonto(
  ponto: PontoRoteavelFiacao,
  amb: AmbienteConexoesFiacao,
  ignorarAdicionais: readonly RetExp[] = [],
  limites?: LimitesBuscaFiacao,
  todasDirecoes = false,
): ConexaoPonta[] {
  const { obstaculosReais, hz, vx, hFreeX, vFreeZ, hInter, vInter, valido, nx, nz, A } = amb;
  const x = ponto.posicao[0];
  const z = ponto.posicao[2];
  const dentroDosLimites = (px: number, pz: number): boolean => !limites ||
    (px >= limites.xMin - 1e-6 && px <= limites.xMax + 1e-6 && pz >= limites.zMin - 1e-6 && pz <= limites.zMax + 1e-6);
  const ignorar = new Set<RetExp>(ignorarAdicionais);
  for (let i = 0; i < obstaculosReais.length; i++) {
    const o = obstaculosReais[i]!;
    if (o.tipo !== 'barramento') continue;
    const expandido = amb.obstaculos[i];
    if (pontoInteriorRect(x, z, o, 1e-4) || (expandido && expandido.tipo === 'barramento' && pontoInteriorRect(x, z, expandido, 0.01))) ignorar.add(o);
  }
  const stubLivre = (ex: number, ez: number): boolean => {
    for (const o of obstaculosReais) {
      if (ignorar.has(o)) continue;
      if (segmentoCruzaRect(x, z, ex, ez, o)) return false;
    }
    return true;
  };
  const entradaForaDaBarra = (ex: number, ez: number): boolean => {
    for (const o of ignorar) {
      if (o.tipo === 'barramento' && pontoInteriorRect(ex, ez, o, 1e-4)) return false;
    }
    return true;
  };

  const maxCurto = Math.max(30, A * 0.12);
  const direcoes = direcoesTentadas(ponto, A);
  const coletar = (comCap: boolean): ConexaoPonta[] => {
    const limite = comCap ? maxCurto : Infinity;
    const porDirecao = comCap ? 4 : 2;
    const vistos = new Set<string>();
    const adicionarEm = (lista: ConexaoPonta[], c: ConexaoPonta): void => {
      const chave = `${c.eixo}:${c.trackId}:${c.intervalo}:${c.entryX.toFixed(3)}:${c.entryZ.toFixed(3)}`;
      if (vistos.has(chave)) return;
      vistos.add(chave);
      lista.push(c);
    };
    const porEixo = (dir: TentativaDirecao, saida: ConexaoPonta[], custoDirecao: number): void => {
      let achadosDir = 0;
      if (dir.eixo === 'h') {
        let id = indiceInicial(hz, z, dir.sinal);
        const passo = dir.sinal;
        while (id >= 0 && id < hz.length && achadosDir < porDirecao) {
          const zT = hz[id]!;
          if (limites && (zT < limites.zMin - 1e-6 || zT > limites.zMax + 1e-6)) { id += passo; continue; }
          const d = (zT - z) * dir.sinal;
          if (d < -1e-6) break;
          if (d > limite + 1e-6) break;
          if (!stubLivre(x, zT)) break;
          if (!entradaForaDaBarra(x, zT)) { id += passo; continue; }
          const free = hFreeX[id]!;
          const intExato = idxIntervalo(free, x);
          const int = intExato >= 0 ? intExato : intervaloMaisProximo(free, x);
          if (int >= 0) {
            const [a, b] = free[int]!;
            const nos: Array<{ id: number; custo: number }> = [];
            for (let ix = 0; ix < nx; ix++) {
              const xv = vx[ix]!;
              if (xv < a - 1e-6 || xv > b + 1e-6) continue;
              const nodeId = id * nx + ix;
              if (!valido[nodeId] || hInter[nodeId] !== int) continue;
              if (!dentroDosLimites(xv, zT)) continue;
              if (intExato < 0) {
                let bloqueado = false;
                for (const o of obstaculosReais) {
                  if (ignorar.has(o)) continue;
                  if (segmentoCruzaRect(x, zT, xv, zT, o)) { bloqueado = true; break; }
                }
                if (bloqueado) continue;
              }
              nos.push({ id: nodeId, custo: Math.abs(xv - x) });
            }
            if (nos.length > 0) {
              nos.sort((p, q) => p.custo - q.custo || p.id - q.id);
              adicionarEm(saida, { eixo: 'h', trackId: id, stubMm: d, ...(custoDirecao > 0 ? { custoDirecao } : {}), entryX: x, entryZ: zT, nos: nos.slice(0, 2), intervalo: int });
              achadosDir += 1;
            }
          }
          id += passo;
        }
      } else {
        let id = indiceInicial(vx, x, dir.sinal);
        const passo = dir.sinal;
        while (id >= 0 && id < vx.length && achadosDir < porDirecao) {
          const xT = vx[id]!;
          if (limites && (xT < limites.xMin - 1e-6 || xT > limites.xMax + 1e-6)) { id += passo; continue; }
          const d = (xT - x) * dir.sinal;
          if (d < -1e-6) break;
          if (d > limite + 1e-6) break;
          if (!stubLivre(xT, z)) break;
          if (!entradaForaDaBarra(xT, z)) { id += passo; continue; }
          const free = vFreeZ[id]!;
          const intExato = idxIntervalo(free, z);
          const int = intExato >= 0 ? intExato : intervaloMaisProximo(free, z);
          if (int >= 0) {
            const [a, b] = free[int]!;
            const nos: Array<{ id: number; custo: number }> = [];
            for (let iz = 0; iz < nz; iz++) {
              const zv = hz[iz]!;
              if (zv < a - 1e-6 || zv > b + 1e-6) continue;
              const nodeId = iz * nx + id;
              if (!valido[nodeId] || vInter[nodeId] !== int) continue;
              if (!dentroDosLimites(xT, zv)) continue;
              if (intExato < 0) {
                let bloqueado = false;
                for (const o of obstaculosReais) {
                  if (ignorar.has(o)) continue;
                  if (segmentoCruzaRect(xT, z, xT, zv, o)) { bloqueado = true; break; }
                }
                if (bloqueado) continue;
              }
              nos.push({ id: nodeId, custo: Math.abs(zv - z) });
            }
            if (nos.length > 0) {
              nos.sort((p, q) => p.custo - q.custo || p.id - q.id);
              adicionarEm(saida, { eixo: 'v', trackId: id, stubMm: d, ...(custoDirecao > 0 ? { custoDirecao } : {}), entryX: xT, entryZ: z, nos: nos.slice(0, 2), intervalo: int });
              achadosDir += 1;
            }
          }
          id += passo;
        }
      }
    };
    const todas: ConexaoPonta[] = [];
    const penalidadeDesvio = Math.max(180, A * 1.2);
    if (todasDirecoes) {
      for (let k = 0; k < direcoes.length; k += 1) porEixo(direcoes[k]!, todas, k === 0 ? 0 : penalidadeDesvio);
    } else {
      const pref: ConexaoPonta[] = [];
      porEixo(direcoes[0]!, pref, 0);
      if (pref.length > 0) todas.push(...pref);
      else {
        const oposto: ConexaoPonta[] = [];
        porEixo(direcoes[1]!, oposto, 0);
        if (oposto.length > 0) todas.push(...oposto);
        else for (let k = 2; k < direcoes.length; k += 1) porEixo(direcoes[k]!, todas, 0);
      }
    }
    todas.sort((a, b) => (a.stubMm + (a.custoDirecao ?? 0)) - (b.stubMm + (b.custoDirecao ?? 0)));
    return todas;
  };
  const saida = coletar(true);
  if (saida.length > 0) return saida;
  return coletar(false);
}
