import type { DominioLigacao } from '@hestia/model';
export declare const COR_DOMINIO: Readonly<Record<DominioLigacao, number>>;
/** Cor do domínio como 0xRRGGBB (para three.js). */
export declare function corDoDominio(dominio: DominioLigacao): number;
/** Mesma cor do domínio como "#rrggbb" (para o CSS do painel). */
export declare function corCssDoDominio(dominio: DominioLigacao): string;
