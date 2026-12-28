import { create } from 'zustand';
import type { Contorno } from '@hestia/tools';

/** Arrasto de peça em andamento na 3D: de onde saiu, quanto andou e a distância que a pessoa digitou. */
export interface EstadoDoArrasto {
  /** Contornos e cursor no começo do gesto; null fora de um arrasto. */
  originais: readonly Contorno[] | null;
  inicio: { x: number; y: number };
  delta: { x: number; y: number } | null;
  digitado: string;
  /** Reaplica o último passo (depois de digitar). */
  reaplicar: (() => void) | null;
}

const VAZIO: EstadoDoArrasto = { originais: null, inicio: { x: 0, y: 0 }, delta: null, digitado: '', reaplicar: null };

export const useArrastoDaPeca = create<EstadoDoArrasto>(() => VAZIO);

export const encerrarArrastoDaPeca = (): void => useArrastoDaPeca.setState(VAZIO);

/** Distância digitada em metros, na unidade dada por `ler`; null enquanto não há número válido. */
export const distanciaDigitada = (ler: (t: string) => number | null): number | null => {
  const t = useArrastoDaPeca.getState().digitado;
  const v = t ? ler(t) : null;
  return v !== null && v > 0 ? v : null;
};

/** Ponto do cursor corrigido para a distância digitada, na mesma direção a partir do início. */
export function pontoComDistancia(p: { x: number; y: number }, inicio: { x: number; y: number }, v: number): { x: number; y: number } {
  const d = Math.hypot(p.x - inicio.x, p.y - inicio.y);
  return d < 1e-9 ? p : { x: inicio.x + ((p.x - inicio.x) * v) / d, y: inicio.y + ((p.y - inicio.y) * v) / d };
}
