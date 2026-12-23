import type { Vec2 } from '@hestia/geom';
import type { StairLanding, StairRun, StairType } from '@hestia/model';

export const PATAMAR_IMPLICITO_M = 0.45;

export interface Tramo {
  tipo: 'run' | 'landing';
  s0: number;
  s1: number;
  z0: number;
  z1: number;
  risers: number;
  tread: number;
  rise: number;
  axis: Vec2;
  origin: Vec2;
}

export interface DadosComponente {
  comp: StairRun | StairLanding;
  tipo: 'run' | 'landing';
  risers: number;
  zA: number;
  zB: number;
}

export interface CorteMontado {
  tramos: Tramo[];
  runIndex: number;
  letra: string;
  origin: Vec2;
  axis: Vec2;
}

export function espessuraDaEscada(tipo: StairType): number {
  return tipo.structuralDepth > 0 ? tipo.structuralDepth : tipo.treadThickness > 0 ? tipo.treadThickness : 0.15;
}

export function espessuraDoPatamar(tipo: StairType): number {
  return tipo.landingThickness > 0 ? tipo.landingThickness : espessuraDaEscada(tipo);
}

export function pontosDasCurvas(curves: StairLanding['boundary']): Vec2[] {
  const out: Vec2[] = [];
  for (const c of curves) {
    for (const p of [c.a, c.b]) {
      const last = out[out.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-9) out.push({ x: p.x, y: p.y });
    }
  }
  if (out.length > 1 && Math.hypot(out[0]!.x - out[out.length - 1]!.x, out[0]!.y - out[out.length - 1]!.y) <= 1e-9) out.pop();
  return out;
}

export function frameDoLance(run: StairRun): { origin: Vec2; leftEnd: Vec2; rightStart: Vec2; rightEnd: Vec2; length: number; axis: Vec2 } | null {
  const l0 = run.boundaryLeft[0];
  const l1 = run.boundaryLeft[run.boundaryLeft.length - 1];
  const r0 = run.boundaryRight[0];
  const r1 = run.boundaryRight[run.boundaryRight.length - 1];
  const origin = l0?.a;
  const leftEnd = l1 ? l1.b ?? l1.a : undefined;
  const rightStart = r0?.a;
  const rightEnd = r1 ? r1.b ?? r1.a : undefined;
  if (!origin || !leftEnd || !rightStart || !rightEnd) return null;
  const dx = leftEnd.x - origin.x;
  const dy = leftEnd.y - origin.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-6)) return null;
  return { origin, leftEnd, rightStart, rightEnd, length, axis: { x: dx / length, y: dy / length } };
}
