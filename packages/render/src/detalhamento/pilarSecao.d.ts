import type { Vec2 } from '@hestia/geom';
import type { DesenhoDetalhe } from './tipos.ts';
import { type ContextoPilar } from './pilarContexto.ts';
import type { BarraLocal } from './baseElemento.ts';
/** Ponto (u, v) em que a barra cruza o plano horizontal de altura `z`; `null` se não passa por ele. */
export declare function cruzaEmZ(b: BarraLocal, z: number): Vec2 | null;
export interface OpcoesSecaoPilar {
    /** Título `SEÇÃO P1` + escala acima da seção (padrão). Falso nos blocos por lance, que não levam título. */
    titulo?: boolean;
    /** Pontos (u, v) das barras que vêm do lance de baixo: ganham um anel cinza ao redor (aço de continuação). */
    deBaixo?: readonly Vec2[];
    /** Marca as direções das vistas H (à direita) e B (abaixo) ao lado da seção. */
    setasVista?: boolean;
}
/**
 * Seção horizontal do pilar (1:20): concreto sólido cinza, contorno azul, barras em círculos cheios, estribo fino, cotas dos
 * dois lados, as legendas `n Nx ø` abaixo e o estribo desdobrado com a chamada completa embaixo.
 */
export declare function desenharSecaoPilar(c: ContextoPilar, opts?: OpcoesSecaoPilar): DesenhoDetalhe;
