import type { BufferGeometry } from 'three';
import type { EixoVeio } from '../model3d/texturas3d.ts';

/*
 * Direção do veio da madeira no editor de móveis: por padrão no maior comprimento da peça ou do corpo (lateral e porta na
 * vertical, prateleira na horizontal, pé ao longo do pé). `veio` 'a'/'b' da peça escolhe o lado `tamanho[0]`/`tamanho[1]`.
 */
export function eixoDoVeio(
  geometria: BufferGeometry,
  peca?: { veio?: 'a' | 'b' | 'livre' | null; tamanho?: readonly number[] },
): EixoVeio {
  geometria.computeBoundingBox();
  const caixa = geometria.boundingBox;
  if (caixa === null || caixa.isEmpty()) return 0;
  const lados = [caixa.max.x - caixa.min.x, caixa.max.y - caixa.min.y, caixa.max.z - caixa.min.z];
  const indice = peca?.veio === 'a' ? 0 : peca?.veio === 'b' ? 1 : null;
  const pedido = indice === null ? undefined : peca?.tamanho?.[indice];
  // Geometria e tamanho da peça resolvida estão em metros: o eixo é o lado de comprimento mais próximo do pedido.
  const nota = (l: number): number => (pedido === undefined ? -l : Math.abs(l - pedido));
  let melhor: EixoVeio = 0;
  for (const eixo of [1, 2] as const) if (nota(lados[eixo]!) < nota(lados[melhor]!) - 1e-6) melhor = eixo;
  return melhor;
}
