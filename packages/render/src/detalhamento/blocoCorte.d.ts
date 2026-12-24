import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoSapata } from './sapataContexto.ts';
/** Corte A (pelo eixo u) ou B (pelo eixo v) do bloco: bloco, cabeça e fuste das estacas, armadura do bloco, arrasamento e cotas. */
export declare function desenharCorteBloco(c: ContextoSapata, letra: 'A' | 'B'): DesenhoDetalhe;
