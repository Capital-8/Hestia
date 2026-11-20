/*
 * Arrasto de módulo aninhado (D1c): funções puras de eixo, passo e arredondamento. O visualizador só mostra a prévia; o
 * valor gravado sai daqui, então o preview e o commit usam o MESMO número (já arredondado em mm).
 */

export type EixoAninhado = 0 | 1 | 2;

const NOME_EIXO = ['X', 'Y', 'Z'] as const;

/** Eixo do mundo da família de cada eixo (Z para cima). */
export const EIXO_MUNDO: Readonly<Record<EixoAninhado, { x: number; y: number; z: number }>> = {
  0: { x: 1, y: 0, z: 0 },
  1: { x: 0, y: 1, z: 0 },
  2: { x: 0, y: 0, z: 1 },
};

/**
 * Eixo de cada alça de mover do gizmo do projeto (`mover_x` = X, `mover_y` = Y). Na família a rotação é 0 e não há
 * espelho, então o eixo é o do mundo direto (não `eixoDoGizmo`). O gizmo NÃO tem alça de Z, e `mover_xy` (pad central),
 * `girar` e as alças de medida ficam de fora: devolvem null e não iniciam arrasto.
 */
export function eixoDaAlca(alca: string): EixoAninhado | null {
  if (alca === 'mover_x') return 0;
  if (alca === 'mover_y') return 1;
  return null;
}

/** Passo do arrasto em mm: 10 mm; com Shift, 1 mm (mesma convenção do arrasto de componente do projeto). */
export function passoMm(shift: boolean): 10 | 1 {
  return shift ? 1 : 10;
}

/** Arredonda um delta em metros ao múltiplo mais próximo de `passo` (mm). Devolve mm sem `-0`. */
export function arredondarDeltaMm(dMetros: number, passo: number): number {
  const r = Math.round((dMetros * 1000) / passo) * passo;
  return r === 0 ? 0 : r;
}

/** Projeção (m) do deslocamento `atual − inicio` sobre o eixo unitário `eixo`. */
export function projetarNoEixoM(
  inicio: { x: number; y: number; z: number },
  atual: { x: number; y: number; z: number },
  eixo: { x: number; y: number; z: number },
): number {
  return (atual.x - inicio.x) * eixo.x + (atual.y - inicio.y) * eixo.y + (atual.z - inicio.z) * eixo.z;
}

/** Vetor com `valor` no eixo `eixo` (na unidade da entrada: mm para `moverAninhado`, m para o preview). */
export function vetorDoEixo(eixo: EixoAninhado, valor: number): [number, number, number] {
  if (eixo === 0) return [valor, 0, 0];
  if (eixo === 1) return [0, valor, 0];
  return [0, 0, valor];
}

/** Texto curto da faixa durante o arrasto, ex.: `Mover X: +10 mm`. */
export function rotuloDoArrasto(eixo: EixoAninhado, mm: number): string {
  const sinal = mm > 0 ? '+' : '';
  return `Mover ${NOME_EIXO[eixo]}: ${sinal}${mm} mm`;
}
