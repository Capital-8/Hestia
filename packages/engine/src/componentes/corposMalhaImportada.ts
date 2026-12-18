import { malhaVazia } from './corposMalhaApoio.ts';
import type { FormaCorpoResolvida } from './corposTipos.ts';
import type { Malha } from './malha.ts';

/*
 * Malha importada com estiramento em 27 zonas (ficha F6).
 * As extremidades `[0, fracMin * base]` e `[fracMax * base, base]` em cada eixo permanecem com geometria rígida para
 * preservar detalhes das pontas (bordas, conectores, molduras), enquanto apenas o miolo `[fracMin, fracMax]` estica.
 */

type FormaMalha = Extract<FormaCorpoResolvida, { tipo: 'malha' }>;

function clamp01(v: number | undefined, padrao: number): number {
  if (v === undefined || !Number.isFinite(v)) return padrao;
  return Math.max(0, Math.min(1, v));
}

/**
 * Mapeia uma coordenada `v` pertencente a `[0, base]` para `[0, alvo]` preservando as zonas rígidas
 * `[0, fracMin * base]` e `[fracMax * base, base]`. Quando não há miolo ou `alvo < pontas`, escala proporcionalmente.
 */
export function esticarCoordenadaPorZona(v: number, base: number, alvo: number, fracMin = 0, fracMax = 1): number {
  if (!(base > 1e-9)) return v;
  const f0 = clamp01(fracMin, 0);
  const f1 = Math.max(f0, clamp01(fracMax, 1));
  const p0 = f0 * base;
  const p1 = f1 * base;
  const mioloBase = p1 - p0;
  const esq = p0;
  const dir = base - p1;

  if (!(mioloBase > 1e-9)) {
    return (v / base) * alvo;
  }

  const pontas = esq + dir;
  if (alvo < pontas && pontas > 1e-9) {
    const k = alvo / pontas;
    if (v <= p0) return v * k;
    if (v >= p1) return alvo - (base - v) * k;
    return esq * k;
  }

  if (v <= p0) return v;
  if (v >= p1) return alvo - (base - v);
  const t = (v - p0) / mioloBase;
  return esq + t * (alvo - pontas);
}

/** Recalcula normais por vértice ponderadas pela área dos triângulos após o estiramento não uniforme. */
function normaisPorVertice(positions: readonly number[], indices: readonly number[]): number[] {
  const normals = new Array<number>(positions.length).fill(0);
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const ia = indices[i]! * 3;
    const ib = indices[i + 1]! * 3;
    const ic = indices[i + 2]! * 3;
    const ax = positions[ia] ?? 0, ay = positions[ia + 1] ?? 0, az = positions[ia + 2] ?? 0;
    const bx = positions[ib] ?? 0, by = positions[ib + 1] ?? 0, bz = positions[ib + 2] ?? 0;
    const cx = positions[ic] ?? 0, cy = positions[ic + 1] ?? 0, cz = positions[ic + 2] ?? 0;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    normals[ia] = (normals[ia] ?? 0) + nx; normals[ia + 1] = (normals[ia + 1] ?? 0) + ny; normals[ia + 2] = (normals[ia + 2] ?? 0) + nz;
    normals[ib] = (normals[ib] ?? 0) + nx; normals[ib + 1] = (normals[ib + 1] ?? 0) + ny; normals[ib + 2] = (normals[ib + 2] ?? 0) + nz;
    normals[ic] = (normals[ic] ?? 0) + nx; normals[ic + 1] = (normals[ic + 1] ?? 0) + ny; normals[ic + 2] = (normals[ic + 2] ?? 0) + nz;
  }
  for (let i = 0; i + 2 < normals.length; i += 3) {
    const nx = normals[i]!, ny = normals[i + 1]!, nz = normals[i + 2]!;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) {
      normals[i] = nx / len;
      normals[i + 1] = ny / len;
      normals[i + 2] = nz / len;
    } else {
      normals[i] = 0;
      normals[i + 1] = 0;
      normals[i + 2] = 1;
    }
  }
  return normals;
}

/*
 * Cache por (array de posições da biblioteca, índices, medidas e âncoras): um lençol de 88 mil triângulos seria refeito a
 * cada resolução (dezenas de ms) mesmo quando só mudam acabamentos. Os chamadores só leem a malha (quem monta o quadro
 * copia), por isso a mesma instância pode ser devolvida. Uma entrada por array de posições.
 */
const cacheMalha = new WeakMap<readonly number[], Map<readonly number[], { chave: string; malha: Malha }>>();

/** Gera a `Malha` esticada a partir de uma forma `'malha'` resolvida (medidas em metros). */
export function malhaImportada(f: FormaMalha): Malha {
  const chave = `${f.largura}|${f.profundidade}|${f.altura}|${f.dimensaoBase.join(',')}|${JSON.stringify(f.ancoras ?? null)}`;
  let porIndices = cacheMalha.get(f.posicoes);
  if (porIndices === undefined) {
    porIndices = new Map();
    cacheMalha.set(f.posicoes, porIndices);
  }
  const emCache = porIndices.get(f.indices);
  if (emCache && emCache.chave === chave) return emCache.malha;
  const malha = montarMalhaImportada(f);
  porIndices.set(f.indices, { chave, malha });
  return malha;
}

function montarMalhaImportada(f: FormaMalha): Malha {
  const [bx, by, bz] = f.dimensaoBase;
  const a = f.ancoras ?? {};
  const saida = malhaVazia();
  for (let i = 0; i + 2 < f.posicoes.length; i += 3) {
    saida.positions.push(
      esticarCoordenadaPorZona(f.posicoes[i]!, bx, f.largura, a.xMin, a.xMax),
      esticarCoordenadaPorZona(f.posicoes[i + 1]!, by, f.profundidade, a.yMin, a.yMax),
      esticarCoordenadaPorZona(f.posicoes[i + 2]!, bz, f.altura, a.zMin, a.zMax),
    );
  }
  saida.indices = f.indices.slice();
  saida.normals = f.normaisProntas === true && f.normais?.length === f.posicoes.length ? f.normais.slice() : normaisPorVertice(saida.positions, saida.indices);
  return saida;
}
