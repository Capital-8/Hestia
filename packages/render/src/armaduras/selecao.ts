import { pontoNaCaixa, recortarSegmentoNaCaixa } from './plano.ts';
import type {
  CaixaVista,
  OpcoesPickingArmadura,
  PrimitivaArmadura,
  PrimitivaDot,
  PrimitivaLinha,
  PontoVista,
} from './tipos.ts';

function distanciaAoSegmento(p: PontoVista, a: PontoVista, b: PontoVista): number {
  const du = b.u - a.u;
  const dv = b.v - a.v;
  const len2 = du * du + dv * dv;
  if (len2 <= 1e-18) return Math.hypot(p.u - a.u, p.v - a.v);
  const t = Math.max(0, Math.min(1, ((p.u - a.u) * du + (p.v - a.v) * dv) / len2));
  return Math.hypot(p.u - (a.u + du * t), p.v - (a.v + dv * t));
}

function distanciaAtePrimitiva(p: PontoVista, prim: PrimitivaArmadura): number {
  if (prim.tipo === 'dot') {
    return Math.max(0, Math.hypot(p.u - prim.u, p.v - prim.v) - prim.diametroM / 2);
  }
  return Math.max(0, distanciaAoSegmento(p, prim.a, prim.b) - prim.espessuraM / 2);
}

/** Recorta uma lista de primitivas para uma janela (detalhe/zoom), preservando ids e ordem. */
export function recortarPrimitivas(primitivas: readonly PrimitivaArmadura[], caixa: CaixaVista): PrimitivaArmadura[] {
  const out: PrimitivaArmadura[] = [];
  for (const p of primitivas) {
    if (p.tipo === 'dot') {
      if (pontoNaCaixa({ u: p.u, v: p.v }, caixa)) out.push({ ...p } satisfies PrimitivaDot);
      continue;
    }
    const clip = recortarSegmentoNaCaixa(p.a, p.b, caixa);
    if (clip) out.push({ ...p, a: clip[0], b: clip[1] } satisfies PrimitivaLinha);
  }
  return out;
}

/**
 * Picking simples por proximidade em metros de modelo: retorna a primitiva mais próxima dentro da tolerância
 * (padrão 2 cm). Considera o raio da bitola (dot) e a espessura (linha). Em empate, prefere a visível e a primeira
 * na ordem determinística da lista.
 */
export function primitivaNoPonto(
  primitivas: readonly PrimitivaArmadura[],
  ponto: PontoVista,
  opts: OpcoesPickingArmadura = {},
): PrimitivaArmadura | null {
  const tol = typeof opts.toleranciaM === 'number' && Number.isFinite(opts.toleranciaM) && opts.toleranciaM >= 0 ? opts.toleranciaM : 0.02;
  const incluirOcultas = opts.incluirOcultas !== false;
  let melhor: PrimitivaArmadura | null = null;
  let melhorDist = Number.POSITIVE_INFINITY;
  for (const p of primitivas) {
    if (!incluirOcultas && p.estado === 'oculta') continue;
    const dist = distanciaAtePrimitiva(ponto, p);
    if (dist > tol) continue;
    if (dist < melhorDist - 1e-12) {
      melhor = p;
      melhorDist = dist;
      continue;
    }
    if (Math.abs(dist - melhorDist) <= 1e-12 && melhor && melhor.estado === 'oculta' && p.estado === 'visivel') {
      melhor = p;
      melhorDist = dist;
    }
  }
  return melhor;
}
