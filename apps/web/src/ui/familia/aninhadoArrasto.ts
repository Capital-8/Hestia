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

/** Alça de arrasto: um eixo (`mover_x`, `mover_y`) ou o plano XY (pad central `mover_xy`, D1e). */
export type AlcaArrasto = { tipo: 'eixo'; eixo: EixoAninhado } | { tipo: 'plano' };

/**
 * Alça de mover do gizmo do projeto: `mover_x` = eixo X, `mover_y` = eixo Y, `mover_xy` = plano XY. Na família a rotação é 0
 * e não há espelho, então o eixo é o do mundo direto (não `eixoDoGizmo`). O gizmo NÃO tem alça de Z; `girar` e as alças de
 * medida ficam de fora: devolvem null e não iniciam arrasto.
 */
export function eixoDaAlca(alca: string): AlcaArrasto | null {
  if (alca === 'mover_x') return { tipo: 'eixo', eixo: 0 };
  if (alca === 'mover_y') return { tipo: 'eixo', eixo: 1 };
  if (alca === 'mover_xy') return { tipo: 'plano' };
  return null;
}

/** Eixos que o arrasto move: só eles podem receber encaixe (no pad, X e Y; Z nunca). */
export function eixosDoModo(modo: AlcaArrasto): readonly EixoAninhado[] {
  return modo.tipo === 'eixo' ? [modo.eixo] : [0, 1];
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

/** Texto curto da faixa durante o arrasto, ex.: `Mover X: +10 mm`. O valor exibido é arredondado (mm inteiros). */
export function rotuloDoArrasto(eixo: EixoAninhado, mm: number): string {
  const r = Math.round(mm);
  return `Mover ${NOME_EIXO[eixo]}: ${r > 0 ? '+' : ''}${r} mm`;
}

/** Texto dos eixos com deslocamento, ex.: `X +10 mm, Y -20 mm`; sem deslocamento → `0 mm`. */
export function textoDoDeslocamento(deltaMm: readonly [number, number, number]): string {
  const partes: string[] = [];
  for (const eixo of [0, 1, 2] as const) {
    const v = deltaMm[eixo];
    if (v !== 0) partes.push(`${NOME_EIXO[eixo]} ${v > 0 ? '+' : ''}${Math.round(v)} mm`);
  }
  return partes.length === 0 ? '0 mm' : partes.join(', ');
}

/** Texto da faixa durante o arrasto do pad (plano XY), ex.: `Mover XY: X +10 mm, Y -20 mm`. */
export function rotuloDoPlano(deltaMm: readonly [number, number, number]): string {
  return `Mover XY: ${textoDoDeslocamento(deltaMm)}`;
}
