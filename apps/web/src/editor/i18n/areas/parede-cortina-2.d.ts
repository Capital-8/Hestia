/** Parede cortina, parte 2 (decisão 0056): textos em alemão e francês. Chaves pct_, as mesmas de PT_PAREDE_CORTINA (parede-cortina-1.ts). */
import type { PT_PAREDE_CORTINA } from './parede-cortina-1.ts';
type ChavePct = keyof typeof PT_PAREDE_CORTINA;
export declare const DE_PAREDE_CORTINA: Record<ChavePct, string>;
export declare const FR_PAREDE_CORTINA: Record<ChavePct, string>;
export {};
