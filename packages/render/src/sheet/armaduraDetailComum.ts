import type { ArmaduraDetailKind, ArmaduraPapel } from '@hestia/model';
import {
  corDaPrimitivaArmadura,
  projetarArmadurasDeElementos,
  type CaixaVista,
  type PlanoDeVista,
  type PrimitivaPlantaArmadura,
} from '../armaduras/index.ts';

/*
 * Primitivas comuns do detalhe de armadura na prancha (apresentação, sem cálculo nem verificação): tipos, cores e
 * conversão das projeções/plantas de armadura para as linhas, pontos e contornos do desenho.
 */

export const INK = '#16181c';
export const PAD_M = 0.06;

export interface PontoDetalhe {
  x: number;
  y: number;
}

export type PrimitivaDetalhe =
  | { tipo: 'linha'; pontos: PontoDetalhe[]; fechada: boolean; bitolaMm: number; cor: string; papel: ArmaduraPapel; neutro?: boolean }
  | { tipo: 'dot'; x: number; y: number; bitolaMm: number; cor: string };

export interface DesenhoDetalhe {
  primitivas: PrimitivaDetalhe[];
  contornos: PontoDetalhe[][];
  chamadas: string[];
  caixa: { minX: number; minY: number; maxX: number; maxY: number };
}

export const corDaBarra = (papel: Parameters<typeof corDaPrimitivaArmadura>[0]['papel'], kind: ArmaduraDetailKind): string =>
  corDaPrimitivaArmadura({ papel, elementoKind: kind });

export function caixaDePontos(pontos: readonly PontoDetalhe[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (pontos.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pontos) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

export function daPrimitivaPlanta(p: PrimitivaPlantaArmadura, kind: ArmaduraDetailKind, out: PrimitivaDetalhe[]): void {
  if (p.tipo === 'dot') {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    out.push({ tipo: 'dot', x: p.x, y: p.y, bitolaMm: p.bitolaMm, cor: corDaBarra(p.papel, kind) });
    return;
  }
  if (p.traco === 'cota' || p.material === 'cota') return;
  if (p.pontos.length < 2) return;
  const neutro = p.contorno === true || p.traco === 'contorno' || p.material === 'contorno';
  out.push({
    tipo: 'linha',
    pontos: p.pontos.map((q) => ({ x: q.x, y: q.y })),
    fechada: p.fechada,
    bitolaMm: p.bitolaMm,
    cor: neutro ? INK : corDaBarra(p.papel, kind),
    papel: p.papel,
    ...(neutro ? { neutro: true } : {}),
  });
}

export function daProjecao(
  p: ReturnType<typeof projetarArmadurasDeElementos>,
  kind: ArmaduraDetailKind,
  out: PrimitivaDetalhe[],
): void {
  for (const prim of p.primitivas) {
    const cor = corDaBarra(prim.papel, kind);
    if (prim.tipo === 'dot') {
      out.push({ tipo: 'dot', x: prim.u, y: prim.v, bitolaMm: prim.bitolaMm, cor });
    } else {
      out.push({
        tipo: 'linha',
        pontos: [{ x: prim.a.u, y: prim.a.v }, { x: prim.b.u, y: prim.b.v }],
        fechada: false,
        bitolaMm: prim.bitolaMm,
        cor,
        papel: prim.papel,
      });
    }
  }
}

export function plano(
  origem: readonly [number, number, number],
  direcao: readonly [number, number, number],
  normal: readonly [number, number, number],
  janela: CaixaVista,
  modo: 'corte' | 'elevacao',
): PlanoDeVista {
  return { origem, direcao, normal, janela, modo };
}
