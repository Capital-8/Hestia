import type { Espessura, PesoPapel, StrokeOp } from './types.ts';
/**
 * Espessura de traço em mm de papel: a conta que a GPU refaz no shader. `kPapel` é a espessura em "unidades de mundo
 * por zoom" (mm × escala ÷ 1000), e o shader põe `max(1, kPapel × zoom)` em pixels, a mesma regra de `paperMmToPx`.
 */
/** Espessura de papel em unidades de mundo por zoom: o shader multiplica pelo zoom corrente. */
export declare function kPapel(peso: PesoPapel): number;
/** Largura em pixels de tela de um traço no `zoom` dado: a do papel (piso de 1 px) se há `papel`, senão `widthPx`. */
export declare function larguraEmPx(s: Pick<StrokeOp, 'widthPx' | 'papel'>, zoom: number): number;
/** Espessura `e` multiplicada por `fator` (largura em px e peso de papel): a largura do símbolo é o peso vezes a da categoria. */
export declare function espessuraVezes(e: Espessura, fator: number): Espessura;
/** Espessura de papel de `mm` na escala 1:`escala`, com a largura em px já calculada para o `zoom` de construção. */
export declare function espessuraDePapel(mm: number, zoom: number, escala: number): Espessura;
