/* eslint-disable max-lines -- posições, formas, tabela, resumo de aço e CSV da armadura no mesmo módulo puro. */
/**
 * Tabela de ferros (detalhamento sem cálculo): funções puras, sem DOM, que agrupam as barras paramétricas por posição,
 * medem o comprimento desenvolvido e a forma desdobrada (cotas em mm), montam a tabela por elemento/geral, o resumo de
 * aço por bitola e por aço e exportam CSV. Nada aqui dimensiona nem verifica norma: só organiza o que o usuário montou.
 */
import { GradeDeCaixas, boxOf, intersection, multiArea, union, type Box, type MultiPolygon } from '@hestia/geom';
import { grausDirecaoLaje } from './direcaoLaje.ts';
import { ESTILO_DETALHAMENTO, separadorDecimalDetalhamento } from './estiloDetalhamento.ts';
import { dependenciaDasEmendas } from './vigaEmendas.ts';
import { faixaEstrutural } from './wallType.ts';
import type { Lang } from './i18n.ts';
import { comprimentoImpressoM } from './formaTrechos.ts';
import {
  isBeam,
  isColumn,
  isFloor,
  isFooting,
  isSlab,
  isStair,
  isWall,
  type Beam,
  type BeamType,
  type Column,
  type ColumnType,
  type Element,
  type FloorType,
  type Id,
  type Project,
  type SlabType,
  type Stair,
  type StairType,
  type WallType,
} from './types.ts';
import { beamElevationSpan, beamLength, beamPolygon, beamSectionArea } from './beam.ts';
import { columnElevationSpan, columnPolygon, columnSectionArea, columnSectionPerimeter } from './column.ts';
import { findPileType, footingShapeDims, pileElevationSpan, type FootingType, type PileType } from './footing.ts';
import { footingProperties } from './structuralProps.ts';
import { floorArea } from './floor.ts';
import { slabArea } from './slab.ts';
import { levelElevation, wallHeight, wallLength } from './queries.ts';
import { wallThicknessOf } from './wallType.ts';
import { armaduraEfetiva, comprimentoPolilinha3D, gerarArmaduraEstrutural, pesoAcoKgPorMetro, type ArmaduraBarra, type ArmaduraTipo } from './armadura.ts';
import { atribuicoesDeMarcasEstruturais, isElementoEstrutural, type ElementoEstrutural, type MarcaEstruturalAtribuicao } from './camposEstruturais.ts';

type EstruturalOuEscada = ElementoEstrutural | Stair;
const ehComArmadura = (e: Element | null | undefined): e is EstruturalOuEscada => isElementoEstrutural(e) || (e !== null && isStair(e));
const marcaDeTabela = (e: EstruturalOuEscada): string => {
  const m = typeof (e as { marca?: unknown }).marca === 'string' ? (e as { marca: string }).marca.trim() : '';
  if (m !== '') return m;
  return isStair(e) && typeof e.mark === 'string' ? e.mark.trim() : '';
};

// ---------------------------------------------------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------------------------------------------------

/** Código simples da forma da barra desdobrada. */
export type FormaBarraCodigo =
  | 'reta'
  | 'L'
  | 'U'
  | 'estriboRetangular'
  | 'estriboCircular'
  | 'gancho90'
  | 'gancho135'
  | 'gancho180'
  | 'espiral'
  | 'poligonal';

/** Cota de um trecho reto da forma, em milímetros (A, B, C…). */
export interface CotaFormaBarra {
  rotulo: string;
  mm: number;
}

/** Forma da dobra com as cotas dos trechos (mm), pelo eixo da barra. */
export interface FormaBarra {
  codigo: FormaBarraCodigo;
  cotas: CotaFormaBarra[];
  /** Os mesmos valores de `cotas`, na ordem A, B, C… (mm). */
  cotasMm: number[];
}

/** Uma posição (N) da tabela de ferros, já agrupada por barras idênticas. */
export interface PosicaoBarra {
  numero: number;
  posicao: string;
  /** Chave estável da barra idêntica (usada em `armaduraPosicoes`). */
  chave: string;
  papel: ArmaduraBarra['papel'];
  bitolaMm: number;
  material: string;
  /** Quantidade por elemento (peça). */
  quantidade: number;
  /** Quantidade total somando todas as peças do grupo/elemento. */
  quantidadeTotal: number;
  comprimentoUnitarioM: number;
  /** Comprimento unitário em centímetros inteiros (convenção da chamada/tabela). */
  comprimentoUnitarioCm: number;
  /** Espaçamento da regra (cm), quando houver; entra na chamada como `c/…`. */
  espacamentoCm?: number;
  /** Comprimento total (m) de todas as peças do grupo. */
  comprimentoTotalM: number;
  pesoUnitarioKg: number;
  pesoTotalKg: number;
  forma: FormaBarra;
  chamada: string;
  /** Sobrescrita manual aplicada (`armaduraPosicoes`). */
  manual: boolean;
}

/** Total de uma bitola dentro de um grupo/elemento (linha TOTAL por bitola). */
export interface TotalBitolaGrupo {
  bitolaMm: number;
  quantidadeTotal: number;
  comprimentoTotalM: number;
  pesoKg: number;
}

/** Grupo da tabela de ferros: um elemento com marca (peças repetidas com a mesma marca contam uma vez). */
export interface GrupoTabelaFerros {
  marca: string;
  kind: ElementoEstrutural['kind'] | 'stair';
  /** Número de peças (elementos) com essa marca. */
  pecas: number;
  elementoIds: Id[];
  posicoes: PosicaoBarra[];
  totaisPorBitola: TotalBitolaGrupo[];
  volumeConcretoM3: number;
  areaFormaM2: number;
}

/** Linha achatada (por elemento/marca e posição) da tabela de ferros. */
export interface LinhaTabelaFerros {
  marca: string;
  kind: ElementoEstrutural['kind'] | 'stair';
  pecas: number;
  numero: number;
  posicao: string;
  chave: string;
  bitolaMm: number;
  material: string;
  quantidade: number;
  quantidadeTotal: number;
  comprimentoUnitarioM: number;
  comprimentoUnitarioCm: number;
  espacamentoCm?: number;
  comprimentoTotalM: number;
  pesoUnitarioKg: number;
  pesoTotalKg: number;
  forma: FormaBarra;
  chamada: string;
  manual: boolean;
}

export interface ResumoAcoBitola {
  bitolaMm: number;
  comprimentoTotalM: number;
  pesoBaseKg: number;
  perdaPct: number;
  pesoKg: number;
}

export interface ResumoAcoMaterial {
  material: string;
  comprimentoTotalM: number;
  pesoBaseKg: number;
  perdaPct: number;
  pesoKg: number;
}

export interface ResumoAcoTabelaFerros {
  perdaPct: number;
  porBitola: ResumoAcoBitola[];
  porAco: ResumoAcoMaterial[];
  total: { comprimentoTotalM: number; pesoBaseKg: number; pesoKg: number };
  volumeConcretoM3: number;
  areaFormaM2: number;
}

export interface TabelaFerros {
  grupos: GrupoTabelaFerros[];
  linhas: LinhaTabelaFerros[];
  resumo: ResumoAcoTabelaFerros;
  perdaPct: number;
  volumeConcretoM3: number;
  areaFormaM2: number;
}

export interface OpcoesTabelaFerros {
  /** Acréscimo/perda percentual informado pelo usuário (padrão 0). */
  perdaPct?: number;
  /** Inclui a forma/cotas no CSV (desligado por padrão; a tabela não tem coluna de forma). */
  incluirForma?: boolean;
  /** Idioma dos números das chamadas (padrão: o do projeto, ou português). */
  lang?: Lang;
  /** Restringe a tabela aos elementos estruturais escolhidos (ausente ou vazio = projeto inteiro). */
  elementoIds?: readonly Id[];
}

export interface OpcoesCsvTabelaFerros extends OpcoesTabelaFerros {
  lang?: Lang;
}

// ---------------------------------------------------------------------------------------------------------------------
// Comprimento desenvolvido e forma
// ---------------------------------------------------------------------------------------------------------------------

type Ponto3 = [number, number, number];

const sub = (a: Ponto3, b: Ponto3): Ponto3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Ponto3, k: number): Ponto3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Ponto3, b: Ponto3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Ponto3, b: Ponto3): Ponto3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len3 = (a: Ponto3): number => Math.hypot(a[0], a[1], a[2]);
const dist3 = (a: Ponto3, b: Ponto3): number => len3(sub(a, b));
const norm3 = (a: Ponto3): Ponto3 => {
  const l = len3(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Pontos válidos e sem duplicatas consecutivas. */
function pontosLimpos(pontos: readonly (readonly number[])[] | undefined): Ponto3[] {
  const out: Ponto3[] = [];
  if (!Array.isArray(pontos)) return out;
  for (const p of pontos) {
    if (!p || p.length < 3) continue;
    const x = Number(p[0]);
    const y = Number(p[1]);
    const z = Number(p[2]);
    if (![x, y, z].every(Number.isFinite)) continue;
    const q: Ponto3 = [x, y, z];
    if (out.length === 0 || dist3(out[out.length - 1]!, q) > 1e-9) out.push(q);
  }
  return out;
}

/** Comprimento desenvolvido de uma barra (m): trechos retos + arcos de dobra/gancho pelo eixo já presentes na geometria. */
export function comprimentoDesenvolvidoM(barra: Pick<ArmaduraBarra, 'pontos' | 'comprimentoM' | 'comprimentoCorteM'>): number {
  const corte = barra.comprimentoCorteM;
  if (typeof corte === 'number' && Number.isFinite(corte) && corte > 0) return corte;
  const comp = barra.comprimentoM;
  if (typeof comp === 'number' && Number.isFinite(comp) && comp > 0) return comp;
  const pts = pontosLimpos(barra.pontos);
  return pts.length >= 2 ? comprimentoPolilinha3D(pts) : 0;
}

const mmInt = (metros: number): number => Math.max(0, Math.round(metros * 1000));

function nomeCota(indice: number): string {
  return String.fromCharCode(65 + (indice % 26)) + (indice >= 26 ? String(Math.floor(indice / 26)) : '');
}

function montarForma(codigo: FormaBarraCodigo, cotasMm: number[]): FormaBarra {
  const cotas = cotasMm.map((mm, i) => ({ rotulo: nomeCota(i), mm: Math.max(0, Math.round(mm)) }));
  return { codigo, cotas, cotasMm: cotas.map((c) => c.mm) };
}

interface Proj2D {
  x: number;
  y: number;
}

function basePlana(pts: readonly Ponto3[]): { u: Ponto3; v: Ponto3; n: Ponto3 } | null {
  let n: Ponto3 = [0, 0, 0];
  for (let i = 2; i < pts.length; i++) {
    const c = cross(sub(pts[i - 1]!, pts[0]!), sub(pts[i]!, pts[0]!));
    if (len3(c) > 1e-9) {
      n = c;
      break;
    }
  }
  if (len3(n) < 1e-9) {
    // Newell (polígono fechado pode ter primeiros pontos colineares).
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
    }
  }
  n = norm3(n);
  if (len3(n) < 1e-9) return null;
  let u: Ponto3 = [0, 0, 0];
  for (let i = 1; i < pts.length; i++) {
    const d = sub(pts[i]!, pts[0]!);
    const proj = sub(d, mul(n, dot(d, n)));
    if (len3(proj) > 1e-9) {
      u = norm3(proj);
      break;
    }
  }
  if (len3(u) < 1e-9) return null;
  const v = norm3(cross(n, u));
  return { u, v, n };
}

function projetar(pts: readonly Ponto3[], base: { u: Ponto3; v: Ponto3 }): Proj2D[] {
  const o = pts[0]!;
  return pts.map((p) => {
    const d = sub(p, o);
    return { x: dot(d, base.u), y: dot(d, base.v) };
  });
}

/** Comprimento coberto pelos segmentos da polilinha junto a uma aresta do retângulo orientado. */
function coberturaLado(pts2: readonly Proj2D[], eixo: 'x' | 'y', valor: number, outroMin: number, outroMax: number, tol: number): number {
  const intervals: Array<[number, number]> = [];
  for (let i = 1; i < pts2.length; i++) {
    const a = pts2[i - 1]!;
    const b = pts2[i]!;
    const va = eixo === 'x' ? a.x - valor : a.y - valor;
    const vb = eixo === 'x' ? b.x - valor : b.y - valor;
    if (Math.abs(va) > tol || Math.abs(vb) > tol) continue;
    const pa = eixo === 'x' ? a.y : a.x;
    const pb = eixo === 'x' ? b.y : b.x;
    const lo = clampNum(Math.min(pa, pb), outroMin, outroMax);
    const hi = clampNum(Math.max(pa, pb), outroMin, outroMax);
    if (hi - lo > 1e-6) intervals.push([lo, hi]);
  }
  if (intervals.length === 0) return 0;
  intervals.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curLo = intervals[0]![0];
  let curHi = intervals[0]![1];
  for (let i = 1; i < intervals.length; i++) {
    const [lo, hi] = intervals[i]!;
    if (lo <= curHi + 1e-6) curHi = Math.max(curHi, hi);
    else {
      total += curHi - curLo;
      curLo = lo;
      curHi = hi;
    }
  }
  total += curHi - curLo;
  return total;
}

interface Corrida {
  len: number;
  dir: Ponto3;
}

const COS_10 = Math.cos((10 * Math.PI) / 180);

function corridasRetas(pts: readonly Ponto3[]): Corrida[] {
  const out: Corrida[] = [];
  if (pts.length < 2) return out;
  let start = pts[0]!;
  let prev = pts[1]!;
  let dir = norm3(sub(prev, start));
  let accLen = dist3(prev, start);
  const fechar = (end: Ponto3): void => {
    if (accLen > 1e-9) out.push({ len: accLen, dir: norm3(sub(end, start)) });
  };
  for (let i = 2; i < pts.length; i++) {
    const cur = pts[i]!;
    const seg = sub(cur, prev);
    const sl = len3(seg);
    if (sl < 1e-9) continue;
    const sd = norm3(seg);
    if (dot(sd, dir) >= COS_10 && dot(sd, dir) > 0) {
      accLen += sl;
      prev = cur;
      // Direção média acumulada para não curvar demais em arcos suaves.
      const accDir = norm3(sub(cur, start));
      if (len3(accDir) > 0) dir = accDir;
    } else {
      fechar(prev);
      start = prev;
      dir = sd;
      accLen = sl;
      prev = cur;
    }
  }
  fechar(prev);
  return out;
}

function anguloGraus(a: Ponto3, b: Ponto3): number {
  return (Math.acos(clampNum(dot(a, b), -1, 1)) * 180) / Math.PI;
}

/** Forma da dobra da barra com as cotas dos trechos retos em milímetros e código simples. */
export function formaDaBarra(barra: Pick<ArmaduraBarra, 'pontos' | 'comprimentoM' | 'comprimentoCorteM' | 'bitolaMm' | 'material' | 'papel' | 'ganchos' | 'diametroM'>): FormaBarra {
  const pts = pontosLimpos(barra.pontos);
  const desenvolvido = comprimentoDesenvolvidoM(barra);
  const fallbackReta = (): FormaBarra => montarForma('reta', [mmInt(desenvolvido)]);
  if (pts.length < 2) return fallbackReta();

  const primeiro = pts[0]!;
  const ultimo = pts[pts.length - 1]!;
  const total = pts.reduce((s, p, i) => (i === 0 ? 0 : s + dist3(pts[i - 1]!, p)), 0);
  if (!(total > 1e-9)) return fallbackReta();

  const diag = (() => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
      minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
    }
    return Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
  })();

  // Barra reta: todos os pontos sobre a corda primeiro→último e caminho aproximadamente igual à corda.
  const comp = sub(ultimo, primeiro);
  const compLen = len3(comp);
  if (compLen > 1e-9) {
    const u = norm3(comp);
    let maxDesvio = 0;
    for (const p of pts) maxDesvio = Math.max(maxDesvio, len3(sub(sub(p, primeiro), mul(u, dot(sub(p, primeiro), u)))));
    const tolReta = Math.max(1e-4, Math.min(0.002, diag * 0.003));
    if (maxDesvio <= tolReta && total <= compLen * 1.02 + 1e-6) return fallbackReta();
  }

  const base = basePlana(pts);
  if (!base) return montarForma('poligonal', [mmInt(desenvolvido)]);
  const p2 = projetar(pts, base);
  const xs = p2.map((p) => p.x);
  const ys = p2.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const zs = pts.map((p) => p[2]);
  const minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const zRange = maxZ - minZ;

  const diametroM = typeof barra.diametroM === 'number' && Number.isFinite(barra.diametroM) && barra.diametroM > 0
    ? barra.diametroM
    : barra.bitolaMm / 1000;

  // Espiral: volta mais de uma vez em torno do eixo e sobe/desce ao longo dele.
  if (zRange > Math.max(0.02, total * 0.01)) {
    let somaAng = 0;
    let angAnt = Math.atan2(p2[0]!.y - cy, p2[0]!.x - cx);
    let voltasMinX = Infinity, voltasMaxX = -Infinity, voltasMinY = Infinity, voltasMaxY = -Infinity;
    for (const p of p2) { voltasMinX = Math.min(voltasMinX, p.x); voltasMaxX = Math.max(voltasMaxX, p.x); voltasMinY = Math.min(voltasMinY, p.y); voltasMaxY = Math.max(voltasMaxY, p.y); }
    let rMin = Infinity, rMax = 0;
    const cx2 = (voltasMinX + voltasMaxX) / 2, cy2 = (voltasMinY + voltasMaxY) / 2;
    for (const p of p2) {
      const a = Math.atan2(p.y - cy2, p.x - cx2);
      let d = a - angAnt;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      somaAng += d;
      angAnt = a;
      const r = Math.hypot(p.x - cx2, p.y - cy2);
      rMin = Math.min(rMin, r); rMax = Math.max(rMax, r);
    }
    if (Math.abs(somaAng) > 2 * Math.PI * 1.5 && rMax > 0.005 && rMin / rMax > 0.35) {
      return montarForma('espiral', [mmInt(rMax * 2), mmInt(zRange)]);
    }
  }

  // Anel circular (estribo circular completo, com ou sem gancho em U): maioria dos pontos a raio quase constante
  // em torno do centro da caixa, cobrindo os 360°.
  const radii = p2.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const raioMedio = [...radii].sort((a, b) => a - b)[Math.floor(radii.length / 2)] ?? 0;
  if (raioMedio > 0.005) {
    const tolR = Math.max(0.0005, raioMedio * 0.05);
    const near = radii.filter((r) => Math.abs(r - raioMedio) <= tolR).length;
    const setores = new Set<number>();
    for (let i = 0; i < p2.length; i++) {
      const p = p2[i]!;
      const r = radii[i]!;
      if (Math.abs(r - raioMedio) > tolR) continue;
      const ang = Math.atan2(p.y - cy, p.x - cx);
      setores.add(Math.floor(((ang + Math.PI) / (2 * Math.PI)) * 12) % 12);
    }
    if (near / p2.length >= 0.55 && setores.size >= 9 && total > raioMedio * 2.5) {
      // Estribo circular medido pelo diâmetro externo: diâmetro do eixo mais a bitola.
      return montarForma('estriboCircular', [mmInt(raioMedio * 2 + diametroM)]);
    }
  }

  // Estribo retangular/laço fechado: quatro lados com trechos retos paralelos às bordas da caixa orientada.
  {
    let longest = 0;
    let dirLong: Ponto3 = [1, 0, 0];
    for (let i = 1; i < pts.length; i++) {
      const l = dist3(pts[i - 1]!, pts[i]!);
      if (l > longest) {
        longest = l;
        dirLong = norm3(sub(pts[i]!, pts[i - 1]!));
      }
    }
    if (longest > 1e-6) {
      const u = dirLong;
      let v = cross(base.n, u);
      if (len3(v) < 1e-9) v = base.v;
      v = norm3(v);
      const o = pts[0]!;
      const q = pts.map((p) => {
        const d = sub(p, o);
        return { x: dot(d, u), y: dot(d, v) };
      });
      const qx = q.map((p) => p.x), qy = q.map((p) => p.y);
      const x0 = Math.min(...qx), x1 = Math.max(...qx), y0 = Math.min(...qy), y1 = Math.max(...qy);
      const wx = x1 - x0, wy = y1 - y0;
      if (wx > 0.005 && wy > 0.005) {
        const tolLado = Math.max(0.0015, Math.min(wx, wy) * 0.03);
        const cob = (eixo: 'x' | 'y', valor: number, a: number, b: number): number => coberturaLado(q, eixo, valor, a, b, tolLado);
        const c0 = cob('x', x0, y0, y1), c1 = cob('x', x1, y0, y1), c2 = cob('y', y0, x0, x1), c3 = cob('y', y1, x0, x1);
        const ok0 = c0 >= wy * 0.4, ok1 = c1 >= wy * 0.4, ok2 = c2 >= wx * 0.4, ok3 = c3 >= wx * 0.4;
        if (ok0 && ok1 && ok2 && ok3) {
          // Estribo/grampo retangular medido pela face externa: cada lado do eixo mais a bitola.
          const a = mmInt(wx + diametroM), b = mmInt(wy + diametroM);
          return montarForma('estriboRetangular', a <= b ? [a, b] : [b, a]);
        }
      }
    }
  }

  // Barras abertas (retas com gancho, L, U, Z, poligonais): corridas retas com comprimento acima do ruído dos arcos.
  const minCorrida = Math.max(0.002, 2.2 * diametroM);
  let corridas = corridasRetas(pts).filter((c) => c.len >= minCorrida);
  if (corridas.length === 0) corridas = corridasRetas(pts);
  if (corridas.length === 0) return fallbackReta();

  const ganchos = Array.isArray(barra.ganchos) ? barra.ganchos : [];
  const angulosGancho = new Set(ganchos.map((g) => g.anguloGraus));
  const temGancho = (a: number): boolean => angulosGancho.has(a as 90 | 135 | 180);
  const cotasDasCorridas = corridas.map((c) => mmInt(c.len));

  if (corridas.length === 1) return montarForma('reta', [mmInt(desenvolvido)]);
  if (corridas.length === 2) {
    const ang = anguloGraus(corridas[0]!.dir, corridas[1]!.dir);
    if (ang > 160 || temGancho(180)) return montarForma('gancho180', cotasDasCorridas);
    if (ang > 115 && ang < 150) return montarForma('gancho135', cotasDasCorridas);
    if (ang > 75 && ang < 105) {
      if (temGancho(90)) return montarForma('gancho90', cotasDasCorridas);
      return montarForma('L', cotasDasCorridas);
    }
    if (temGancho(135)) return montarForma('gancho135', cotasDasCorridas);
    if (temGancho(90)) return montarForma('gancho90', cotasDasCorridas);
    return montarForma('poligonal', cotasDasCorridas);
  }
  if (corridas.length === 3) {
    const d13 = dot(corridas[0]!.dir, corridas[2]!.dir);
    if (d13 < -0.6) return montarForma('U', cotasDasCorridas);
    if (temGancho(90)) return montarForma('gancho90', cotasDasCorridas);
    if (temGancho(135)) return montarForma('gancho135', cotasDasCorridas);
    if (temGancho(180)) return montarForma('gancho180', cotasDasCorridas);
    return montarForma('poligonal', cotasDasCorridas);
  }
  if (temGancho(135) && corridas.length <= 5) return montarForma('gancho135', cotasDasCorridas);
  if (temGancho(90) && corridas.length <= 4) return montarForma('gancho90', cotasDasCorridas);
  if (temGancho(180) && corridas.length <= 4) return montarForma('gancho180', cotasDasCorridas);
  return montarForma('poligonal', cotasDasCorridas);
}

// ---------------------------------------------------------------------------------------------------------------------
// Chamada de barra e chave de identidade
// ---------------------------------------------------------------------------------------------------------------------

const fmtBitola = (bitolaMm: number, lang: Lang = 'pt'): string => {
  const texto = Number.isFinite(bitolaMm) ? bitolaMm.toFixed(ESTILO_DETALHAMENTO.decimais.casasBitola) : '0.0';
  return separadorDecimalDetalhamento(lang) === ',' ? texto.replace('.', ',') : texto;
};

/** Bitola com ponto fixo para a chave estável da posição (não depende do idioma). */
const fmtBitolaChave = (bitolaMm: number): string => (Number.isFinite(bitolaMm) ? bitolaMm.toFixed(1) : '0.0');

/** Quantidade no formato curto com o separador decimal do idioma. */
const fmtNum = (v: number, casas = 2, lang: Lang = 'pt'): string => {
  const f = Number.isFinite(v) ? String(Math.round(v * 10 ** casas) / 10 ** casas) : '0';
  return separadorDecimalDetalhamento(lang) === ',' ? f.replace('.', ',') : f;
};

/**
 * Número decimal da tabela de ferros/resumo com o separador do idioma (vírgula em pt/es/de/fr/it/pl, ponto em en).
 * Mesma regra usada no painel, na prancha e no CSV.
 */
export function formatarNumeroTabelaFerros(v: number, casas = 2, lang: Lang = 'pt'): string {
  const f = (Number.isFinite(v) ? v : 0).toFixed(casas);
  return separadorDecimalDetalhamento(lang) === ',' ? f.replace('.', ',') : f;
}

export interface DadosChamadaBarra {
  quantidade: number;
  posicao: number;
  bitolaMm: number;
  /** Espaçamento em cm (`c/20`), quando houver. */
  espacamentoCm?: number;
  comprimentoM: number;
  /** Comprimento variável (`VAR`) em vez de `C=...`. */
  variavel?: boolean;
  /** Grupos simétricos (ex.: `2x10 N22 …`). */
  gruposSimetricos?: number;
  /** Camada explícita da posição (1 = `(1c)`, 2 = `(2c)`), quando o desenho precisar mostrar. */
  camada?: number;
  /** Idioma do separador decimal (padrão português, vírgula). */
  lang?: Lang;
}

/** Chamada de barra: `[qtd] N[pos] ø[bitola] [c/esp] C=[cm]` (comprimento em cm inteiro, sem unidade). */
export function formatarChamadaBarra(d: DadosChamadaBarra): string {
  const lang = d.lang ?? 'pt';
  const prefixo = d.gruposSimetricos && d.gruposSimetricos > 1 ? `${d.gruposSimetricos}x` : '';
  const partes: string[] = [`${prefixo}${d.quantidade}`, `N${d.posicao}`, `ø${fmtBitola(d.bitolaMm, lang)}`];
  if (d.espacamentoCm !== undefined && Number.isFinite(d.espacamentoCm) && d.espacamentoCm > 0) partes.push(`c/${fmtNum(d.espacamentoCm, 2, lang)}`);
  if (d.camada !== undefined && Number.isFinite(d.camada) && d.camada > 0) partes.push(`(${Math.round(d.camada)}c)`);
  if (d.variavel) partes.push('VAR');
  else partes.push(`C=${Math.round(Math.max(0, d.comprimentoM) * 100)}`);
  return partes.join(' ');
}

const arredondarComprimentoChave = (m: number): number => Math.round(m * 10000);

const CHAVES_DE_BARRA = new WeakMap<object, string>();

/** Chave estável de identidade da barra (bitola, aço, forma/dobras, comprimento desenvolvido). */
export function chavePosicaoBarra(
  barra: Pick<ArmaduraBarra, 'pontos' | 'comprimentoM' | 'comprimentoCorteM' | 'bitolaMm' | 'material' | 'papel' | 'ganchos'>,
  forma?: FormaBarra,
): string {
  // Sem forma pronta a chave é memorizada por barra (as barras geradas são as mesmas enquanto o elemento não muda).
  const pronta = forma ? undefined : CHAVES_DE_BARRA.get(barra);
  if (pronta !== undefined) return pronta;
  const f = forma ?? formaDaBarra(barra);
  const c = arredondarComprimentoChave(comprimentoDesenvolvidoM(barra));
  const material = typeof barra.material === 'string' ? barra.material.trim() : '';
  const chave = `${fmtBitolaChave(barra.bitolaMm)}|${material}|${f.codigo}|${f.cotasMm.join('/')}|${c}`;
  if (!forma) CHAVES_DE_BARRA.set(barra, chave);
  return chave;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cache por elemento (fluidez) e geração
// ---------------------------------------------------------------------------------------------------------------------

/** Ordem natural das posições N1..: longitudinais primeiro, depois estribos, malhas, arranques e demais papéis. */
export const ORDEM_PAPEIS_POSICAO: readonly ArmaduraBarra['papel'][] = [
  'longitudinal',
  'estribo',
  'estriboVertical',
  'diagonalX',
  'malha',
  'arranque',
  'borda',
  'abertura',
  'conector',
  'pele',
];

const rankPapel = (papel: ArmaduraBarra['papel']): number => {
  const i = ORDEM_PAPEIS_POSICAO.indexOf(papel);
  return i >= 0 ? i : ORDEM_PAPEIS_POSICAO.length;
};

interface ItemElemento {
  chave: string;
  papel: ArmaduraBarra['papel'];
  bitolaMm: number;
  material: string;
  forma: FormaBarra;
  comprimentoM: number;
  quantidade: number;
  espacamentoCm?: number;
}

interface ResultadoElemento {
  itens: ItemElemento[];
  /** Primeira barra de cada chave (amostra para ancorar chamadas e formas no desenho). */
  barrasPorChave: Map<string, ArmaduraBarra>;
  /** Todas as barras geradas do elemento (cache compartilhado com a tabela, para cotas e âncoras). */
  barrasTodas: ArmaduraBarra[];
  totalBarras: number;
  volumeConcretoM3: number;
  areaFormaM2: number;
}

interface EntradaCache {
  deps: readonly unknown[];
  valor: ResultadoElemento;
}

const cacheElementos = new WeakMap<object, EntradaCache>();
const estatisticas = { geracoes: 0, reusos: 0 };

/** Contadores do cálculo da tabela de ferros: gerações efetivas por elemento e reaproveitamentos por cache. */
export function estatisticasTabelaFerros(): { geracoes: number; reusos: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasTabelaFerros(): void {
  estatisticas.geracoes = 0;
  estatisticas.reusos = 0;
}

function tipoDoElemento(project: Project, element: EstruturalOuEscada): ArmaduraTipo | undefined {
  switch (element.kind) {
    case 'column': return project.columnTypes?.[element.typeId];
    case 'beam': return project.beamTypes?.[element.typeId];
    case 'footing': return project.footingTypes?.[element.typeId];
    case 'pile': return project.pileTypes?.[element.typeId] ?? findPileType(project, element.typeId);
    case 'wall': return project.wallTypes[element.typeId] as WallType | undefined;
    case 'slab': return project.slabTypes[element.typeId] as SlabType | undefined;
    case 'floor': return project.floorTypes[element.typeId] as FloorType | undefined;
    case 'stair': return project.stairTypes?.[element.typeId] as StairType | undefined;
  }
}

function areaFormaFooting(t: FootingType): number {
  const d = footingShapeDims(t);
  const perimBase = 2 * (d.width + d.length);
  if (d.shape !== 'piramidal') return perimBase * d.thickness;
  const lateralPrisma = perimBase * d.baseHeight;
  if (!(d.slopedHeight > 1e-9)) return lateralPrisma;
  const dx = Math.max(0, (d.width - d.topWidth) / 2);
  const dy = Math.max(0, (d.length - d.topLength) / 2);
  const hx = Math.hypot(d.slopedHeight, dx);
  const hy = Math.hypot(d.slopedHeight, dy);
  const facesX = 2 * ((d.length + d.topLength) / 2) * hx;
  const facesY = 2 * ((d.width + d.topWidth) / 2) * hy;
  return lateralPrisma + facesX + facesY;
}

// ---------------------------------------------------------------------------------------------------------------------
// Interseção de concreto entre elementos (viga × laje/piso, viga × pilar e laje/piso × pilar)
// ---------------------------------------------------------------------------------------------------------------------

const EPS_Z = 1e-9;
const EPS_AREA = 1e-12;

interface Sobreposicao {
  poly: MultiPolygon;
  z0: number;
  z1: number;
}

interface CaixaViga {
  element: Beam;
  tipo: BeamType;
  poly: MultiPolygon;
  box: Box;
  z0: number;
  z1: number;
}

interface CaixaPilar {
  element: Column;
  tipo: ColumnType;
  poly: MultiPolygon;
  box: Box;
  z0: number;
  z1: number;
}

interface CaixaSuperficie {
  element: Slab | Floor;
  tipo: SlabType | FloorType;
  poly: MultiPolygon;
  box: Box;
  z0: number;
  z1: number;
}

interface IndiceGeometrico {
  stamp: number;
  contagem: number;
  cotas: string;
  beams: CaixaViga[];
  columns: CaixaPilar[];
  surfaces: CaixaSuperficie[];
  gradeBeams: GradeDeCaixas;
  gradeColumns: GradeDeCaixas;
  gradeSurfaces: GradeDeCaixas;
}

const indicesGeometricos = new WeakMap<Project, IndiceGeometrico>();

const cotasDosNiveis = (project: Project): string => project.levels.map((l) => `${l.id}:${l.elevation}`).join('|');

function ordenarCaixas<T extends { element: { order: number; id: Id } }>(lista: T[]): T[] {
  return lista.sort((a, b) => a.element.order - b.element.order || (a.element.id < b.element.id ? -1 : a.element.id > b.element.id ? 1 : 0));
}

function construirIndiceGeometrico(project: Project): IndiceGeometrico {
  const beams: CaixaViga[] = [];
  const columns: CaixaPilar[] = [];
  const surfaces: CaixaSuperficie[] = [];
  for (const e of Object.values(project.elements)) {
    if (isBeam(e)) {
      const tipo = project.beamTypes?.[e.typeId];
      if (!tipo) continue;
      const ring = beamPolygon(e, tipo);
      const span = beamElevationSpan(project, e, tipo);
      beams.push({ element: e, tipo, poly: [[ring]], box: boxOf(ring), z0: span.z0, z1: span.z1 });
    } else if (isColumn(e)) {
      const tipo = project.columnTypes?.[e.typeId];
      if (!tipo) continue;
      const ring = columnPolygon(e, tipo);
      const span = columnElevationSpan(project, e);
      columns.push({ element: e, tipo, poly: [[ring]], box: boxOf(ring), z0: span.z0, z1: span.z1 });
    } else if (isSlab(e) || isFloor(e)) {
      const tipo = e.kind === 'slab' ? project.slabTypes[e.typeId] : project.floorTypes[e.typeId];
      if (!tipo) continue;
      // Piso só entra como concreto estrutural quando o tipo é marcado como estrutural; a laje é sempre considerada.
      if (e.kind === 'floor' && tipo.estrutural !== true) continue;
      const faixa = faixaEstrutural(tipo);
      if (!(faixa.espessura > 0)) continue;
      const z1 = levelElevation(project, e.levelId) + e.heightOffset - faixa.recuo;
      surfaces.push({
        element: e,
        tipo,
        poly: [[e.boundary, ...(e.holes ?? [])]],
        box: boxOf(e.boundary),
        z0: z1 - faixa.espessura,
        z1,
      });
    }
  }
  ordenarCaixas(beams);
  ordenarCaixas(columns);
  ordenarCaixas(surfaces);
  return {
    stamp: project.nextOrder,
    contagem: Object.keys(project.elements).length,
    cotas: cotasDosNiveis(project),
    beams,
    columns,
    surfaces,
    gradeBeams: new GradeDeCaixas(beams.map((c) => c.box)),
    gradeColumns: new GradeDeCaixas(columns.map((c) => c.box)),
    gradeSurfaces: new GradeDeCaixas(surfaces.map((c) => c.box)),
  };
}

function obterIndiceGeometrico(project: Project): IndiceGeometrico {
  const hit = indicesGeometricos.get(project);
  if (
    hit &&
    hit.stamp === project.nextOrder &&
    hit.contagem === Object.keys(project.elements).length &&
    hit.cotas === cotasDosNiveis(project) &&
    hit.beams.every((c) => project.elements[c.element.id] === c.element && project.beamTypes?.[c.element.typeId] === c.tipo) &&
    hit.columns.every((c) => project.elements[c.element.id] === c.element && project.columnTypes?.[c.element.typeId] === c.tipo) &&
    hit.surfaces.every((c) =>
      project.elements[c.element.id] === c.element &&
      (c.element.kind === 'slab' ? project.slabTypes[c.element.typeId] === c.tipo : project.floorTypes[c.element.typeId] === c.tipo),
    )
  ) {
    return hit;
  }
  const novo = construirIndiceGeometrico(project);
  indicesGeometricos.set(project, novo);
  return novo;
}

const areaPositiva = (poly: MultiPolygon): number => {
  const a = multiArea(poly);
  return Number.isFinite(a) && a > EPS_AREA ? a : 0;
};

const unirPoligonos = (polys: readonly MultiPolygon[]): MultiPolygon =>
  polys.length === 0 ? [] : polys.length === 1 ? polys[0]! : union(...polys);

const areaDaUniao = (polys: readonly MultiPolygon[]): number => areaPositiva(unirPoligonos(polys));

/** Integra `medir(polígonos ativos)` nas fatias de altura em que ao menos uma sobreposição existe. */
function integrarPorFaixaDeAltura(itens: readonly Sobreposicao[], medir: (polys: MultiPolygon[]) => number): number {
  if (itens.length === 0) return 0;
  const cotas = new Set<number>();
  for (const it of itens) {
    cotas.add(it.z0);
    cotas.add(it.z1);
  }
  const niveis = [...cotas].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < niveis.length - 1; i++) {
    const za = niveis[i]!;
    const zb = niveis[i + 1]!;
    if (zb - za <= EPS_Z) continue;
    const meio = (za + zb) / 2;
    const ativas: MultiPolygon[] = [];
    for (const it of itens) if (it.z0 < meio && it.z1 > meio) ativas.push(it.poly);
    if (ativas.length === 0) continue;
    total += medir(ativas) * (zb - za);
  }
  return total;
}

/** Comprimento, na direção da viga, da união em planta dos trechos em contato. */
function comprimentoProjetado(poly: MultiPolygon, ux: number, uy: number): number {
  let total = 0;
  for (const p of poly) {
    const anel = p[0];
    if (!anel || anel.length === 0) continue;
    let lo = Infinity;
    let hi = -Infinity;
    for (const q of anel) {
      const t = q.x * ux + q.y * uy;
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
    if (hi > lo) total += hi - lo;
  }
  return total;
}

function candidatosDaCaixa<T extends { box: Box; z0: number; z1: number }>(
  entradas: readonly T[],
  grade: GradeDeCaixas,
  box: Box,
  z0: number,
  z1: number,
): T[] {
  const out: T[] = [];
  for (const i of grade.consulta(box)) {
    const c = entradas[i]!;
    if (Math.min(z1, c.z1) - Math.max(z0, c.z0) <= EPS_Z) continue;
    out.push(c);
  }
  return out;
}

function sobreposicoesDaSuperficie(
  poly: MultiPolygon,
  box: Box,
  z0: number,
  z1: number,
  idx: IndiceGeometrico,
): Sobreposicao[] {
  const out: Sobreposicao[] = [];
  const candidatos: Array<CaixaViga | CaixaPilar> = [
    ...candidatosDaCaixa(idx.beams, idx.gradeBeams, box, z0, z1),
    ...candidatosDaCaixa(idx.columns, idx.gradeColumns, box, z0, z1),
  ];
  for (const c of candidatos) {
    const lo = Math.max(z0, c.z0);
    const hi = Math.min(z1, c.z1);
    if (hi - lo <= EPS_Z) continue;
    const recorte = intersection(poly, c.poly);
    if (areaPositiva(recorte) <= 0) continue;
    out.push({ poly: recorte, z0: lo, z1: hi });
  }
  return out;
}

/**
 * Laje/piso estrutural × viga/pilar: a viga e o pilar contam inteiros; a laje/piso desconta a união em planta
 * (recortada pelo contorno/furos) multiplicada pela altura comum em cada faixa de altura, sem descontar duas vezes
 * uma área coberta por mais de uma viga ou pilar. A fôrma desconta essa mesma área em planta.
 */
function geometriaDaSuperficie(
  project: Project,
  element: Slab | Floor,
  tipo: SlabType | FloorType,
  area: number,
  idx: IndiceGeometrico,
): { volume: number; forma: number } {
  const faixa = faixaEstrutural(tipo);
  const th = faixa.espessura;
  const volumeCheio = area * th;
  if (!(th > 0) || (element.kind === 'floor' && tipo.estrutural !== true)) return { volume: volumeCheio, forma: area };
  const poly: MultiPolygon = [[element.boundary, ...(element.holes ?? [])]];
  const box = boxOf(element.boundary);
  const z1 = levelElevation(project, element.levelId) + element.heightOffset - faixa.recuo;
  const z0 = z1 - th;
  const sobreposicoes = sobreposicoesDaSuperficie(poly, box, z0, z1, idx);
  if (sobreposicoes.length === 0) return { volume: volumeCheio, forma: area };
  const volumeDescontado = integrarPorFaixaDeAltura(sobreposicoes, areaDaUniao);
  const areaDescontada = areaDaUniao(sobreposicoes.map((s) => s.poly));
  return {
    volume: Math.max(0, volumeCheio - volumeDescontado),
    forma: Math.max(0, area - areaDescontada),
  };
}

/**
 * Viga × pilar: o pilar conta inteiro, então a viga desconta o volume comum (união em planta por faixa de altura).
 * Viga × laje: a viga também conta inteira; a laje desconta a viga. Só a forma da viga desconta, de cada lado
 * (2 lados), a altura em contato com a laje ao longo do trecho coberto em planta.
 */
function geometriaDaViga(project: Project, element: Beam, tipo: BeamType, idx: IndiceGeometrico): { volume: number; forma: number } {
  const len = beamLength(element);
  const volumeCheio = beamSectionArea(tipo) * len;
  const formaCheia = (tipo.width + 2 * tipo.depth) * len;
  const ring = beamPolygon(element, tipo);
  const poly: MultiPolygon = [[ring]];
  const box = boxOf(ring);
  const span = beamElevationSpan(project, element, tipo);

  const sobreposicoesPilares: Sobreposicao[] = [];
  for (const c of candidatosDaCaixa(idx.columns, idx.gradeColumns, box, span.z0, span.z1)) {
    const lo = Math.max(span.z0, c.z0);
    const hi = Math.min(span.z1, c.z1);
    if (hi - lo <= EPS_Z) continue;
    const recorte = intersection(poly, c.poly);
    if (areaPositiva(recorte) <= 0) continue;
    sobreposicoesPilares.push({ poly: recorte, z0: lo, z1: hi });
  }
  const volumeDescontado = integrarPorFaixaDeAltura(sobreposicoesPilares, areaDaUniao);

  const contatosLaje: Sobreposicao[] = [];
  for (const s of candidatosDaCaixa(idx.surfaces, idx.gradeSurfaces, box, span.z0, span.z1)) {
    const lo = Math.max(span.z0, s.z0);
    const hi = Math.min(span.z1, s.z1);
    if (hi - lo <= EPS_Z) continue;
    const recorte = intersection(poly, s.poly);
    if (areaPositiva(recorte) <= 0) continue;
    contatosLaje.push({ poly: recorte, z0: lo, z1: hi });
  }
  let alturaEncostada = 0;
  if (contatosLaje.length > 0) {
    const dx = element.b.x - element.a.x;
    const dy = element.b.y - element.a.y;
    const comp = Math.hypot(dx, dy);
    if (comp > 0) {
      const ux = dx / comp;
      const uy = dy / comp;
      alturaEncostada = integrarPorFaixaDeAltura(contatosLaje, (polys) =>
        comprimentoProjetado(unirPoligonos(polys), ux, uy),
      );
    }
  }
  return {
    volume: Math.max(0, volumeCheio - volumeDescontado),
    forma: Math.max(0, formaCheia - 2 * alturaEncostada),
  };
}

function depsDaSuperficie(project: Project, element: Slab | Floor, tipo: SlabType | FloorType, idx: IndiceGeometrico): unknown[] {
  if (element.kind === 'floor' && tipo.estrutural !== true) return [];
  const faixa = faixaEstrutural(tipo);
  if (!(faixa.espessura > 0)) return [];
  const box = boxOf(element.boundary);
  const z1 = levelElevation(project, element.levelId) + element.heightOffset - faixa.recuo;
  const z0 = z1 - faixa.espessura;
  const deps: unknown[] = [];
  for (const c of candidatosDaCaixa(idx.beams, idx.gradeBeams, box, z0, z1)) deps.push(c.element);
  for (const c of candidatosDaCaixa(idx.columns, idx.gradeColumns, box, z0, z1)) deps.push(c.element);
  return deps;
}

function depsDaViga(project: Project, element: Beam, tipo: BeamType, idx: IndiceGeometrico): unknown[] {
  const ring = beamPolygon(element, tipo);
  const box = boxOf(ring);
  const span = beamElevationSpan(project, element, tipo);
  const deps: unknown[] = [];
  for (const c of candidatosDaCaixa(idx.columns, idx.gradeColumns, box, span.z0, span.z1)) deps.push(c.element);
  for (const c of candidatosDaCaixa(idx.surfaces, idx.gradeSurfaces, box, span.z0, span.z1)) deps.push(c.element);
  return deps;
}

function geometriaDoElemento(project: Project, element: EstruturalOuEscada, tipo: ArmaduraTipo | undefined): { volume: number; forma: number } {
  if (!tipo) return { volume: 0, forma: 0 };
  if (isColumn(element)) {
    const t = tipo as ColumnType;
    const span = columnElevationSpan(project, element);
    return { volume: columnSectionArea(t) * span.height, forma: columnSectionPerimeter(t) * span.height };
  }
  if (isBeam(element)) return geometriaDaViga(project, element, tipo as BeamType, obterIndiceGeometrico(project));
  if (isFooting(element)) {
    const t = tipo as FootingType;
    const props = footingProperties(t);
    return { volume: props.volume, forma: areaFormaFooting(t) };
  }
  if (element.kind === 'pile') {
    const t = tipo as PileType;
    const len = pileElevationSpan(project, element).length;
    const area = Math.PI * t.radiusM * t.radiusM;
    return { volume: area * len, forma: 2 * Math.PI * t.radiusM * len };
  }
  if (isWall(element)) {
    const t = tipo as WallType;
    const len = wallLength(element);
    const h = wallHeight(project, element);
    const th = wallThicknessOf(t);
    return { volume: len * h * th, forma: 2 * len * h };
  }
  if (isFloor(element)) return geometriaDaSuperficie(project, element, tipo as FloorType, floorArea(element), obterIndiceGeometrico(project));
  if (isSlab(element)) return geometriaDaSuperficie(project, element, tipo as SlabType, slabArea(element), obterIndiceGeometrico(project));
  if (isStair(element)) {
    const t = tipo as StairType;
    let area = 0;
    for (const c of element.components) {
      if (c.kind === 'run') {
        const pts = c.boundaryLeft.flatMap((q) => [q.a, q.b]);
        const ptsD = c.boundaryRight.flatMap((q) => [q.a, q.b]);
        if (pts.length < 2 || ptsD.length < 2) continue;
        const len = Math.hypot(c.boundaryLeft[0]!.b.x - c.boundaryLeft[0]!.a.x, c.boundaryLeft[0]!.b.y - c.boundaryLeft[0]!.a.y);
        const width = Math.hypot(c.boundaryRight[0]!.a.x - c.boundaryLeft[0]!.a.x, c.boundaryRight[0]!.a.y - c.boundaryLeft[0]!.a.y);
        area += Math.max(0, len) * Math.max(0, width);
      } else {
        const pts = c.boundary.flatMap((q) => [q.a, q.b]);
        if (pts.length < 3) continue;
        const xs = pts.map((q) => q.x);
        const ys = pts.map((q) => q.y);
        area += Math.max(0, Math.max(...xs) - Math.min(...xs)) * Math.max(0, Math.max(...ys) - Math.min(...ys));
      }
    }
    const th = t.structuralDepth > 0 ? t.structuralDepth : t.treadThickness > 0 ? t.treadThickness : 0.15;
    return { volume: area * th, forma: area * 2 };
  }
  return { volume: 0, forma: 0 };
}

function elemComArmadura(element: EstruturalOuEscada, project: Project, tipo: ArmaduraTipo | undefined): boolean {
  if (!tipo) return false;
  if (isStair(element)) return true;
  if ((element.kind === 'wall' || element.kind === 'slab' || element.kind === 'floor') && (tipo as { estrutural?: boolean }).estrutural !== true) return false;
  const regras = armaduraEfetiva(element, tipo);
  if (Array.isArray(regras) && regras.length > 0) return true;
  if (element.kind !== 'footing') return false;
  const ft = tipo as FootingType;
  if (ft.shape !== 'blocoEstaca') return false;
  return (ft.piles ?? []).some((pl) => (findPileType(project, pl.pileTypeId).armadura?.length ?? 0) > 0);
}

function depsDoElemento(project: Project, element: EstruturalOuEscada, tipo: ArmaduraTipo | undefined): readonly unknown[] {
  // Depende só do que a geração lê dos níveis (id + cota), não do array `levels` inteiro: acrescentar uma etiqueta ou
  // uma cota na vista cria um novo array de níveis e não pode invalidar o cache de armadura de todos os elementos.
  const deps: unknown[] = [element, tipo, cotasDosNiveis(project), project.columnTypes, project.beamTypes, project.footingTypes, project.pileTypes, project.stairTypes];
  if (element.kind === 'footing' && element.columnId) deps.push(project.elements[element.columnId]);
  if (element.kind === 'slab') deps.push(grausDirecaoLaje(project, element));
  if (element.kind === 'stair') deps.push(element.components, (element as Stair).freePath ?? null);
  if (element.kind === 'beam' && tipo) deps.push(dependenciaDasEmendas(project, element, armaduraEfetiva(element, tipo)));
  if ((element.kind === 'slab' || element.kind === 'floor') && tipo) {
    deps.push(...depsDaSuperficie(project, element, tipo as SlabType | FloorType, obterIndiceGeometrico(project)));
  } else if (element.kind === 'beam' && tipo) {
    deps.push(...depsDaViga(project, element, tipo as BeamType, obterIndiceGeometrico(project)));
  }
  return deps;
}

function mesmasDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

function calcularElemento(project: Project, element: EstruturalOuEscada): ResultadoElemento {
  const tipo = tipoDoElemento(project, element);
  const deps = depsDoElemento(project, element, tipo);
  const cache = cacheElementos.get(element);
  if (cache && mesmasDeps(cache.deps, deps)) {
    estatisticas.reusos += 1;
    return cache.valor;
  }
  let barras: ArmaduraBarra[] = [];
  if (elemComArmadura(element, project, tipo)) {
    estatisticas.geracoes += 1;
    const gerado = gerarArmaduraEstrutural(project, element, tipo);
    barras = gerado.barras;
  }
  const porChave = new Map<string, ItemElemento>();
  const barrasPorChave = new Map<string, ArmaduraBarra>();
  for (const barra of barras) {
    const forma = formaDaBarra(barra);
    const chave = chavePosicaoBarra(barra, forma);
    // soma das cotas impressas (ver `formaTrechos.ts`): a tabela e o peso fecham com o desenho
    const comprimentoM = comprimentoImpressoM(barra, comprimentoDesenvolvidoM(barra));
    const existente = porChave.get(chave);
    if (existente) {
      existente.quantidade += 1;
      // A barra representativa dá a cor da posição: se ela está nas duas faces, vale a de baixo (negativa = só em cima).
      if (barra.papel === 'malha' && barra.face !== 'superior' && barrasPorChave.get(chave)?.face === 'superior') barrasPorChave.set(chave, barra);
    } else {
      porChave.set(chave, {
        chave,
        papel: barra.papel,
        bitolaMm: barra.bitolaMm,
        material: typeof barra.material === 'string' ? barra.material.trim() : '',
        forma,
        comprimentoM,
        quantidade: 1,
        ...(typeof (barra as { espacamentoCm?: number }).espacamentoCm === 'number'
          ? { espacamentoCm: (barra as { espacamentoCm: number }).espacamentoCm }
          : {}),
      });
      barrasPorChave.set(chave, barra);
    }
  }
  const geo = geometriaDoElemento(project, element, tipo);
  const valor: ResultadoElemento = {
    itens: [...porChave.values()],
    barrasPorChave,
    barrasTodas: barras,
    totalBarras: barras.length,
    volumeConcretoM3: geo.volume,
    areaFormaM2: geo.forma,
  };
  cacheElementos.set(element, { deps, valor });
  return valor;
}

// ---------------------------------------------------------------------------------------------------------------------
// Numeração das posições
// ---------------------------------------------------------------------------------------------------------------------

interface ItemAgregado extends ItemElemento {
  quantidadeTotal: number;
}

function compararNaturais(a: ItemAgregado, b: ItemAgregado): number {
  const ra = rankPapel(a.papel) - rankPapel(b.papel);
  if (ra !== 0) return ra;
  const rb = a.bitolaMm - b.bitolaMm;
  if (Math.abs(rb) > 1e-9) return rb;
  const rm = a.material < b.material ? -1 : a.material > b.material ? 1 : 0;
  if (rm !== 0) return rm;
  const rc = a.comprimentoM - b.comprimentoM;
  if (Math.abs(rc) > 1e-12) return rc;
  return a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0;
}

const overrideValido = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v >= 1 && v <= 9999;

function construirPosicoes(itens: readonly ItemAgregado[], overrides?: Record<string, number>, lang: Lang = 'pt', inicio = 1): PosicaoBarra[] {
  const ordenados = [...itens].sort(compararNaturais);
  const mapaOver = new Map<string, number>();
  if (overrides && typeof overrides === 'object' && !Array.isArray(overrides)) {
    for (const item of ordenados) {
      const n = (overrides as Record<string, unknown>)[item.chave];
      if (overrideValido(n)) mapaOver.set(item.chave, n);
    }
  }
  const numeros = new Map<string, number>();
  const manual = new Set<string>();
  const usados = new Set<number>();
  for (const item of ordenados) {
    const n = mapaOver.get(item.chave);
    if (n === undefined || usados.has(n)) continue;
    numeros.set(item.chave, n);
    manual.add(item.chave);
    usados.add(n);
  }
  let proximo = inicio;
  for (const item of ordenados) {
    if (numeros.has(item.chave)) continue;
    while (usados.has(proximo)) proximo += 1;
    numeros.set(item.chave, proximo);
    usados.add(proximo);
  }
  const out: PosicaoBarra[] = ordenados.map((item) => {
    const numero = numeros.get(item.chave)!;
    const quantidade = item.quantidade;
    const quantidadeTotal = item.quantidadeTotal;
    const comprimentoUnitarioM = item.comprimentoM;
    const comprimentoUnitarioCm = Math.round(comprimentoUnitarioM * 100);
    const espacamentoCm = item.espacamentoCm;
    const pesoLinear = pesoAcoKgPorMetro(item.bitolaMm);
    const pesoUnitarioKg = comprimentoUnitarioM * pesoLinear;
    return {
      numero,
      posicao: `N${numero}`,
      chave: item.chave,
      papel: item.papel,
      bitolaMm: item.bitolaMm,
      material: item.material,
      quantidade,
      quantidadeTotal,
      comprimentoUnitarioM,
      comprimentoUnitarioCm,
      ...(espacamentoCm !== undefined ? { espacamentoCm } : {}),
      comprimentoTotalM: comprimentoUnitarioM * quantidadeTotal,
      pesoUnitarioKg,
      pesoTotalKg: pesoUnitarioKg * quantidadeTotal,
      forma: item.forma,
      chamada: formatarChamadaBarra({
        quantidade,
        posicao: numero,
        bitolaMm: item.bitolaMm,
        ...(espacamentoCm !== undefined ? { espacamentoCm } : {}),
        comprimentoM: comprimentoUnitarioM,
        lang,
      }),
      manual: manual.has(item.chave),
    };
  });
  out.sort((a, b) => a.numero - b.numero);
  return out;
}

const INICIO_DAS_SAPATAS = new WeakMap<Project, Map<string, number>>();

/**
 * Primeiro número automático das posições do elemento. O pilar e a sapata dele formam um conjunto com numeração única
 * (o arranque da sapata aparece no desenho do pilar): a sapata/bloco começa depois da última posição do pilar; sapatas de
 * mesma marca começam no mesmo número. Sobrescritas manuais continuam valendo.
 */
function inicioDaNumeracao(project: Project, element: EstruturalOuEscada): number {
  if (element.kind !== 'footing') return 1;
  const marca = typeof element.marca === 'string' ? element.marca.trim() : '';
  const chave = marca !== '' ? `m|${marca}` : `e|${element.id}`;
  let mapa = INICIO_DAS_SAPATAS.get(project);
  if (!mapa) INICIO_DAS_SAPATAS.set(project, (mapa = new Map()));
  const pronto = mapa.get(chave);
  if (pronto !== undefined) return pronto;
  if (mapa.size === 0) {
    // Uma varredura só por versão do projeto: todas as sapatas e o pilar de cada uma.
    for (const f of Object.values(project.elements)) {
      if (!f || !isElementoEstrutural(f) || f.kind !== 'footing' || !f.columnId) continue;
      const pilar = project.elements[f.columnId];
      if (!pilar || !isElementoEstrutural(pilar)) continue;
      const calc = calcularElemento(project, pilar);
      if (calc.itens.length === 0) continue;
      const posicoes = construirPosicoes(calc.itens.map((i) => ({ ...i, quantidadeTotal: i.quantidade })), pilar.armaduraPosicoes, 'pt');
      const depois = posicoes.reduce((m, p) => Math.max(m, p.numero), 0) + 1;
      const m = typeof f.marca === 'string' ? f.marca.trim() : '';
      const k = m !== '' ? `m|${m}` : `e|${f.id}`;
      mapa.set(k, Math.max(mapa.get(k) ?? 1, depois));
    }
    mapa.set('', 1);
  }
  const inicio = mapa.get(chave) ?? 1;
  mapa.set(chave, inicio);
  return inicio;
}

/** Posições (N1..) de um elemento com marca, na ordem natural, respeitando `armaduraPosicoes`. */
export function posicoesDoElemento(project: Project, elemento: EstruturalOuEscada | Id, overrides?: Record<string, number>): PosicaoBarra[] {
  const element = typeof elemento === 'string' ? project.elements[elemento] : elemento;
  if (!element || !ehComArmadura(element)) return [];
  const calc = calcularElemento(project, element);
  if (calc.itens.length === 0) return [];
  const itens: ItemAgregado[] = calc.itens.map((i) => ({ ...i, quantidadeTotal: i.quantidade }));
  const over = overrides ?? (element as { armaduraPosicoes?: Record<string, number> }).armaduraPosicoes;
  return construirPosicoes(itens, over, project.lang ?? 'pt', inicioDaNumeracao(project, element));
}

/** Posição da barra + uma barra representativa (para ancorar chamadas e desdobrar a forma no desenho). */
export interface PosicaoComBarra {
  posicao: PosicaoBarra;
  barra: ArmaduraBarra | undefined;
}

/**
 * Posições do elemento com a barra representativa de cada chave. Reaproveita o mesmo cache por elemento da tabela de
 * ferros: consultar chamadas no desenho não força geração extra de armadura.
 */
export function posicoesComBarrasDoElemento(project: Project, elemento: EstruturalOuEscada | Id, overrides?: Record<string, number>): PosicaoComBarra[] {
  const element = typeof elemento === 'string' ? project.elements[elemento] : elemento;
  if (!element || !ehComArmadura(element)) return [];
  const calc = calcularElemento(project, element);
  if (calc.itens.length === 0) return [];
  const itens: ItemAgregado[] = calc.itens.map((i) => ({ ...i, quantidadeTotal: i.quantidade }));
  const over = overrides ?? (element as { armaduraPosicoes?: Record<string, number> }).armaduraPosicoes;
  const posicoes = construirPosicoes(itens, over, project.lang ?? 'pt', inicioDaNumeracao(project, element));
  return posicoes.map((posicao) => ({ posicao, barra: calc.barrasPorChave.get(posicao.chave) }));
}

/** Todas as barras geradas do elemento, pelo mesmo cache da tabela (sem regenerar em cada desenho). */
export function barrasDoElemento(project: Project, elemento: EstruturalOuEscada | Id): ArmaduraBarra[] {
  const element = typeof elemento === 'string' ? project.elements[elemento] : elemento;
  if (!element || !ehComArmadura(element)) return [];
  return calcularElemento(project, element).barrasTodas;
}

/** Posição (N) de uma chave de barra no elemento; `null` quando o elemento/chave não existe ou não tem armadura. */
export function posicaoDaChaveDoElemento(project: Project, elemento: EstruturalOuEscada | Id, chave: string): PosicaoBarra | null {
  const element = typeof elemento === 'string' ? project.elements[elemento] : elemento;
  if (!element || !ehComArmadura(element)) return null;
  const calc = calcularElemento(project, element);
  if (calc.itens.length === 0) return null;
  const itens: ItemAgregado[] = calc.itens.map((i) => ({ ...i, quantidadeTotal: i.quantidade }));
  return construirPosicoes(itens, (element as { armaduraPosicoes?: Record<string, number> }).armaduraPosicoes, project.lang ?? 'pt', inicioDaNumeracao(project, element)).find((p) => p.chave === chave) ?? null;
}

function ordenarElementos(a: EstruturalOuEscada, b: EstruturalOuEscada): number {
  const oa = (a as { order?: number }).order ?? 0;
  const ob = (b as { order?: number }).order ?? 0;
  if (oa !== ob) return oa - ob;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Elementos estruturais que contribuem com barras para a tabela de ferros (com armadura efetiva definida, na ordem
 * natural). Mover/editar outro elemento não altera esta lista nem gera armadura dos demais.
 */
export function elementosEstruturaisComArmadura(project: Project): ElementoEstrutural[] {
  return (Object.values(project.elements)
    .filter(ehComArmadura)
    .filter((e) => elemComArmadura(e, project, tipoDoElemento(project, e)))
    .sort(ordenarElementos) as unknown as ElementoEstrutural[]);
}

/**
 * Marcas estruturais a atribuir automaticamente ao abrir a tabela de ferros: só elementos com armadura e sem marca
 * (P1.., V1.., S1.., B1.., LJ1.. etc.), numa atribuição única que vira um passo de desfazer.
 */
export function atribuicoesDeMarcasTabelaFerros(project: Project): MarcaEstruturalAtribuicao[] {
  const semMarca = elementosEstruturaisComArmadura(project).filter((e) => !(typeof e.marca === 'string' && e.marca.trim() !== ''));
  if (semMarca.length === 0) return [];
  return atribuicoesDeMarcasEstruturais(project, { ids: new Set(semMarca.map((e) => e.id)) });
}

/** Indica se o projeto tem algum elemento estrutural com marca e regras (para oferecer a tabela de ferros na prancha). */
export function temTabelaFerros(project: Project): boolean {
  for (const e of Object.values(project.elements)) {
    if (!ehComArmadura(e)) continue;
    if (marcaDeTabela(e) === '') continue;
    const tipo = tipoDoElemento(project, e);
    if (elemComArmadura(e, project, tipo)) return true;
  }
  return false;
}

/** Tabela de ferros do projeto: grupos por elemento/marca, linhas gerais, resumo de aço e volume/fôrma. */
export function tabelaFerrosDoProjeto(project: Project, opts: OpcoesTabelaFerros = {}): TabelaFerros {
  const perdaPct = typeof opts.perdaPct === 'number' && Number.isFinite(opts.perdaPct) && opts.perdaPct > 0 ? opts.perdaPct : 0;
  const escopo = Array.isArray(opts.elementoIds) ? new Set(opts.elementoIds) : null;
  const elementos = Object.values(project.elements)
    .filter(ehComArmadura)
    .filter((e) => escopo === null || escopo.has(e.id))
    .filter((e) => marcaDeTabela(e) !== '')
    .sort(ordenarElementos);

  interface AcumuladorGrupo {
    marca: string;
    kind: ElementoEstrutural['kind'] | 'stair';
    pecas: number;
    elementoIds: Id[];
    itens: Map<string, ItemAgregado>;
    overrides: Record<string, number>;
    temOverrides: boolean;
    volumeConcretoM3: number;
    areaFormaM2: number;
  }
  const gruposMap = new Map<string, AcumuladorGrupo>();
  for (const e of elementos) {
    const calc = calcularElemento(project, e);
    if (calc.itens.length === 0) continue;
    const marca = marcaDeTabela(e);
    const chaveGrupo = `${e.kind}|${marca}`;
    let g = gruposMap.get(chaveGrupo);
    if (!g) {
      g = {
        marca,
        kind: e.kind,
        pecas: 0,
        elementoIds: [],
        itens: new Map(),
        overrides: {},
        temOverrides: false,
        volumeConcretoM3: 0,
        areaFormaM2: 0,
      };
      gruposMap.set(chaveGrupo, g);
    }
    g.pecas += 1;
    g.elementoIds.push(e.id);
    g.volumeConcretoM3 += calc.volumeConcretoM3;
    g.areaFormaM2 += calc.areaFormaM2;
    const posicoesElemento = isElementoEstrutural(e) ? e.armaduraPosicoes : undefined;
    if (posicoesElemento && typeof posicoesElemento === 'object' && !Array.isArray(posicoesElemento)) {
      g.temOverrides = true;
      for (const [k, v] of Object.entries(posicoesElemento)) {
        if (!(k in g.overrides) && overrideValido(v)) g.overrides[k] = v;
      }
    }
    for (const item of calc.itens) {
      const atual = g.itens.get(item.chave);
      if (!atual) {
        g.itens.set(item.chave, { ...item, quantidade: item.quantidade, quantidadeTotal: item.quantidade });
      } else {
        atual.quantidade = Math.max(atual.quantidade, item.quantidade);
        atual.quantidadeTotal += item.quantidade;
      }
    }
  }

  const grupos: GrupoTabelaFerros[] = [];
  const linhas: LinhaTabelaFerros[] = [];
  const porBitola = new Map<number, { comprimentoTotalM: number; pesoBaseKg: number }>();
  const porAco = new Map<string, { comprimentoTotalM: number; pesoBaseKg: number }>();
  let comprimentoTotal = 0;
  let pesoBaseTotal = 0;
  let volumeConcretoM3 = 0;
  let areaFormaM2 = 0;

  for (const g of gruposMap.values()) {
    const primeiro = project.elements[g.elementoIds[0]!] as EstruturalOuEscada;
    const posicoes = construirPosicoes([...g.itens.values()], g.temOverrides ? g.overrides : undefined, opts.lang ?? project.lang ?? 'pt', inicioDaNumeracao(project, primeiro));
    const totaisMap = new Map<number, TotalBitolaGrupo>();
    for (const p of posicoes) {
      const t = totaisMap.get(p.bitolaMm) ?? { bitolaMm: p.bitolaMm, quantidadeTotal: 0, comprimentoTotalM: 0, pesoKg: 0 };
      t.quantidadeTotal += p.quantidadeTotal;
      t.comprimentoTotalM += p.comprimentoTotalM;
      t.pesoKg += p.pesoTotalKg;
      totaisMap.set(p.bitolaMm, t);

      linhas.push({
        marca: g.marca,
        kind: g.kind,
        pecas: g.pecas,
        numero: p.numero,
        posicao: p.posicao,
        chave: p.chave,
        bitolaMm: p.bitolaMm,
        material: p.material,
        quantidade: p.quantidade,
        quantidadeTotal: p.quantidadeTotal,
        comprimentoUnitarioM: p.comprimentoUnitarioM,
        comprimentoUnitarioCm: p.comprimentoUnitarioCm,
        ...(p.espacamentoCm !== undefined ? { espacamentoCm: p.espacamentoCm } : {}),
        comprimentoTotalM: p.comprimentoTotalM,
        pesoUnitarioKg: p.pesoUnitarioKg,
        pesoTotalKg: p.pesoTotalKg,
        forma: p.forma,
        chamada: p.chamada,
        manual: p.manual,
      });
      comprimentoTotal += p.comprimentoTotalM;
      pesoBaseTotal += p.pesoTotalKg;
      const b = porBitola.get(p.bitolaMm) ?? { comprimentoTotalM: 0, pesoBaseKg: 0 };
      b.comprimentoTotalM += p.comprimentoTotalM;
      b.pesoBaseKg += p.pesoTotalKg;
      porBitola.set(p.bitolaMm, b);
      const a = porAco.get(p.material) ?? { comprimentoTotalM: 0, pesoBaseKg: 0 };
      a.comprimentoTotalM += p.comprimentoTotalM;
      a.pesoBaseKg += p.pesoTotalKg;
      porAco.set(p.material, a);
    }
    volumeConcretoM3 += g.volumeConcretoM3;
    areaFormaM2 += g.areaFormaM2;
    grupos.push({
      marca: g.marca,
      kind: g.kind,
      pecas: g.pecas,
      elementoIds: g.elementoIds,
      posicoes,
      totaisPorBitola: [...totaisMap.values()].sort((a, b) => a.bitolaMm - b.bitolaMm),
      volumeConcretoM3: g.volumeConcretoM3,
      areaFormaM2: g.areaFormaM2,
    });
  }

  const fator = 1 + perdaPct / 100;
  const resumo: ResumoAcoTabelaFerros = {
    perdaPct,
    porBitola: [...porBitola.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([bitolaMm, v]) => ({
        bitolaMm,
        comprimentoTotalM: v.comprimentoTotalM,
        pesoBaseKg: v.pesoBaseKg,
        perdaPct,
        pesoKg: v.pesoBaseKg * fator,
      })),
    porAco: [...porAco.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([material, v]) => ({
        material,
        comprimentoTotalM: v.comprimentoTotalM,
        pesoBaseKg: v.pesoBaseKg,
        perdaPct,
        pesoKg: v.pesoBaseKg * fator,
      })),
    total: { comprimentoTotalM: comprimentoTotal, pesoBaseKg: pesoBaseTotal, pesoKg: pesoBaseTotal * fator },
    volumeConcretoM3,
    areaFormaM2,
  };

  return { grupos, linhas, resumo, perdaPct, volumeConcretoM3, areaFormaM2 };
}

// ---------------------------------------------------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------------------------------------------------

const CSV_TEXTOS: Record<Lang, {
  mark: string; pieces: string; position: string; diameter: string; steel: string; quantity: string;
  unitCm: string; totalM: string; weight: string; form: string; dims: string; total: string;
}> = {
  pt: { mark: 'Marca', pieces: 'Peças', position: 'Posição', diameter: 'Ø (mm)', steel: 'Aço', quantity: 'Qtd', unitCm: 'Comp. unitário (cm)', totalM: 'Comp. total (m)', weight: 'Peso por elemento (kg)', form: 'Forma', dims: 'Cotas (mm)', total: 'TOTAL' },
  en: { mark: 'Mark', pieces: 'Pieces', position: 'Position', diameter: 'Ø (mm)', steel: 'Steel', quantity: 'Qty', unitCm: 'Unit length (cm)', totalM: 'Total length (m)', weight: 'Weight per element (kg)', form: 'Shape', dims: 'Dims (mm)', total: 'TOTAL' },
  es: { mark: 'Marca', pieces: 'Piezas', position: 'Posición', diameter: 'Ø (mm)', steel: 'Acero', quantity: 'Cant.', unitCm: 'Long. unitaria (cm)', totalM: 'Long. total (m)', weight: 'Peso por elemento (kg)', form: 'Forma', dims: 'Cotas (mm)', total: 'TOTAL' },
  de: { mark: 'Bezeichnung', pieces: 'Stücke', position: 'Position', diameter: 'Ø (mm)', steel: 'Stahl', quantity: 'Menge', unitCm: 'Einzellänge (cm)', totalM: 'Gesamtlänge (m)', weight: 'Gewicht pro Element (kg)', form: 'Form', dims: 'Maße (mm)', total: 'GESAMT' },
  fr: { mark: 'Repère', pieces: 'Pièces', position: 'Position', diameter: 'Ø (mm)', steel: 'Acier', quantity: 'Qté', unitCm: 'Long. unitaire (cm)', totalM: 'Long. totale (m)', weight: 'Poids par élément (kg)', form: 'Forme', dims: 'Cotes (mm)', total: 'TOTAL' },
  it: { mark: 'Marca', pieces: 'Pezzi', position: 'Posizione', diameter: 'Ø (mm)', steel: 'Acciaio', quantity: 'Qtà', unitCm: 'Lung. unitaria (cm)', totalM: 'Lung. totale (m)', weight: 'Peso per elemento (kg)', form: 'Forma', dims: 'Quote (mm)', total: 'TOTALE' },
  pl: { mark: 'Oznaczenie', pieces: 'Sztuki', position: 'Pozycja', diameter: 'Ø (mm)', steel: 'Stal', quantity: 'Ilość', unitCm: 'Dług. jednostkowa (cm)', totalM: 'Dług. całkowita (m)', weight: 'Masa na element (kg)', form: 'Kształt', dims: 'Wymiary (mm)', total: 'RAZEM' },
};

const campoCsv = (valor: string): string => (/[;"\n\r]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor);
const numeroCsv = (n: number, casas = 3, lang: Lang = 'pt'): string => {
  const f = String(Math.round(n * 10 ** casas) / 10 ** casas);
  return separadorDecimalDetalhamento(lang) === ',' ? f.replace('.', ',') : f;
};

/** CSV da tabela de ferros: separador `;`, decimal com vírgula, cabeçalho no idioma pedido e TOTAL por bitola. */
export function csvTabelaFerros(project: Project, opts: OpcoesCsvTabelaFerros = {}): string {
  const lang: Lang = opts.lang ?? 'pt';
  const txt = CSV_TEXTOS[lang] ?? CSV_TEXTOS.pt;
  const tabela = tabelaFerrosDoProjeto(project, opts);
  const cab = [txt.position, txt.diameter, txt.steel, txt.quantity, txt.unitCm, txt.totalM, txt.weight, txt.mark, txt.pieces];
  if (opts.incluirForma) cab.push(txt.form, txt.dims);
  const linhas: string[] = [cab.map(campoCsv).join(';')];
  for (const l of tabela.linhas) {
    const cols = [
      l.posicao,
      fmtBitola(l.bitolaMm, lang),
      l.material,
      String(l.quantidade),
      String(l.comprimentoUnitarioCm),
      numeroCsv(l.comprimentoTotalM, 3, lang),
      numeroCsv(l.pesoTotalKg, 3, lang),
      l.marca,
      String(l.pecas),
    ];
    if (opts.incluirForma) cols.push(l.forma.codigo, l.forma.cotasMm.join('/'));
    linhas.push(cols.map(campoCsv).join(';'));
  }
  for (const b of tabela.resumo.porBitola) {
    const cols = [txt.total, fmtBitola(b.bitolaMm, lang), '', '', '', numeroCsv(b.comprimentoTotalM, 3, lang), numeroCsv(b.pesoKg, 3, lang), '', ''];
    if (opts.incluirForma) cols.push('', '');
    linhas.push(cols.map(campoCsv).join(';'));
  }
  return linhas.join('\n');
}
