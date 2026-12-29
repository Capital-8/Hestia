import type {
  ArmaduraBarra,
  ArmaduraFace,
  ArmaduraPapel,
  Id,
} from '@hestia/model';
import type { TipoElementoArmadura } from './paleta.ts';

/**
 * Tipos e geometria básica compartilhados pela projeção das armaduras na PLANTA (ver `planta.ts`).
 */

export interface PontoPlantaArmadura {
  x: number;
  y: number;
}

export interface PrimitivaPlantaBase {
  id: string;
  barraId?: string;
  elementoId: Id;
  elementoKind?: TipoElementoArmadura;
  papel: ArmaduraPapel;
  face?: ArmaduraFace;
  bitolaMm: number;
  material: string;
}

export interface PrimitivaPlantaLinha extends PrimitivaPlantaBase {
  tipo: 'linha';
  pontos: PontoPlantaArmadura[];
  fechada: boolean;
  /** Espessura nominal em metros na escala real (`bitolaMm / 1000`). */
  espessuraM: number;
  /** Contorno de peça (ex.: fuste da estaca) desenhado com traço neutro, não como barra. */
  contorno?: boolean;
  /** Papel especial do traço (cota de cobrimento neutra); ausente = barra colorida pela paleta. */
  traco?: 'barra' | 'contorno' | 'cota';
}

export interface PrimitivaPlantaDot extends PrimitivaPlantaBase {
  tipo: 'dot';
  x: number;
  y: number;
  /** Diâmetro nominal em metros na escala real (`bitolaMm / 1000`). */
  diametroM: number;
}

export type PrimitivaPlantaArmadura = PrimitivaPlantaLinha | PrimitivaPlantaDot;

export interface ChamadaPlantaArmadura {
  id: string;
  elementoId: Id;
  papel: ArmaduraPapel;
  at: PontoPlantaArmadura;
  texto: string;
}

export interface OpcoesProjecaoArmadurasPlanta {
  levelId: Id;
  /** Cota absoluta (m) do plano de corte da planta; ausente = nível + corte do intervalo de vista. */
  planoZ?: number;
  /** Teto de barras processadas (proteção contra modelos patológicos). */
  maxBarras?: number;
}

export interface ResultadoProjecaoArmadurasPlanta {
  primitivas: PrimitivaPlantaArmadura[];
  linhas: PrimitivaPlantaLinha[];
  dots: PrimitivaPlantaDot[];
  chamadas: ChamadaPlantaArmadura[];
  elementos: Id[];
  barrasProcessadas: number;
  avisos: string[];
  truncado: boolean;
}

export interface EstatisticasProjecaoPlantaArmadura {
  /** Geometrias montadas do zero. */
  geometrias: number;
  /** Chamadas que reaproveitaram a geometria da mesma vista. */
  geometriasReaproveitadas: number;
}

export const EPS = 1e-5;

export function limparPolilinha(pontos: readonly PontoPlantaArmadura[]): PontoPlantaArmadura[] {
  const out: PontoPlantaArmadura[] = [];
  for (const p of pontos) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const ult = out[out.length - 1];
    if (ult && Math.hypot(ult.x - p.x, ult.y - p.y) <= EPS) continue;
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

export function comprimento2D(pontos: readonly PontoPlantaArmadura[]): number {
  let total = 0;
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

export function projetarXY(barra: ArmaduraBarra): PontoPlantaArmadura[] {
  const pts: PontoPlantaArmadura[] = [];
  for (const p of barra.pontos ?? []) {
    if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    pts.push({ x: p[0]!, y: p[1]! });
  }
  return limparPolilinha(pts);
}

/** Eixo vertical da barra (segmento de maior variação em Z) e a cota média da barra. */
export function eixoVertical(barra: ArmaduraBarra): { x: number; y: number; zMin: number; zMax: number; zMedio: number } | null {
  const pontos = (barra.pontos ?? []).filter((p) => Array.isArray(p) && p.length >= 3 && p.every((v) => Number.isFinite(v)));
  if (pontos.length === 0) return null;
  let melhor = -1;
  let melhorDz = 0;
  let zMin = Infinity;
  let zMax = -Infinity;
  let somaZ = 0;
  for (let i = 0; i < pontos.length; i++) {
    const p = pontos[i]!;
    zMin = Math.min(zMin, p[2]!);
    zMax = Math.max(zMax, p[2]!);
    somaZ += p[2]!;
    if (i === 0) continue;
    const a = pontos[i - 1]!;
    const dz = Math.abs(p[2]! - a[2]!);
    if (dz > melhorDz) {
      melhorDz = dz;
      melhor = i;
    }
  }
  if (melhor > 0 && melhorDz > 1e-4) {
    const a = pontos[melhor - 1]!;
    const b = pontos[melhor]!;
    return {
      x: (a[0]! + b[0]!) / 2,
      y: (a[1]! + b[1]!) / 2,
      zMin,
      zMax,
      zMedio: somaZ / pontos.length,
    };
  }
  const p0 = pontos[0]!;
  return { x: p0[0]!, y: p0[1]!, zMin, zMax, zMedio: somaZ / pontos.length };
}

export function zMedioDaBarra(barra: ArmaduraBarra): number {
  const pontos = (barra.pontos ?? []).filter((p) => Array.isArray(p) && p.length >= 3 && Number.isFinite(p[2]));
  if (pontos.length === 0) return 0;
  let soma = 0;
  for (const p of pontos) soma += p[2]!;
  return soma / pontos.length;
}

export function barraMaisProximaDeZ(barras: readonly ArmaduraBarra[], z: number): ArmaduraBarra | null {
  let melhor: ArmaduraBarra | null = null;
  let melhorD = Infinity;
  for (const b of barras) {
    const d = Math.abs(zMedioDaBarra(b) - z);
    if (d < melhorD) {
      melhorD = d;
      melhor = b;
    }
  }
  return melhor;
}

export function extremosDoSegmento(pontos: readonly PontoPlantaArmadura[]): [PontoPlantaArmadura, PontoPlantaArmadura] | null {
  if (pontos.length < 2) return null;
  let a = pontos[0]!;
  let b = pontos[1]!;
  let melhor = -1;
  for (let i = 0; i < pontos.length; i++) {
    for (let j = i + 1; j < pontos.length; j++) {
      const p = pontos[i]!;
      const q = pontos[j]!;
      const d = (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y);
      if (d > melhor) {
        melhor = d;
        a = p;
        b = q;
      }
    }
  }
  return melhor > EPS * EPS ? [a, b] : null;
}

export function caixaDePontos(pontos: readonly PontoPlantaArmadura[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (pontos.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pontos) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

export function circulo(cx: number, cy: number, raio: number, lados = 24): PontoPlantaArmadura[] {
  return Array.from({ length: lados }, (_, i) => {
    const a = (2 * Math.PI * i) / lados;
    return { x: cx + raio * Math.cos(a), y: cy + raio * Math.sin(a) };
  });
}
