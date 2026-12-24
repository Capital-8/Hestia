import type { Project } from '@hestia/model';
import { type EtiquetaMep } from './planEtiquetasMep.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import type { FillOp, StrokeOp } from './types.ts';
/**
 * Ajusta as etiquetas de ponto elétrico ao ambiente do nível: desvio inicial em mm de papel para dentro da sala e
 * restrição de caixa dentro do polígono do ambiente com passos locais. Etiquetas sem ponto de origem (tubo, conexão)
 * passam intactas.
 */
export declare function ajustarEtiquetasAoAmbiente(p: Project, levelId: string, itens: readonly EtiquetaMep[]): EtiquetaMep[];
/** Caixa (m) das ops novas de um componente, se o desenho for pequeno o bastante para contar como símbolo. */
export declare function caixaDasOpsDoComponente(fills: readonly FillOp[], strokes: readonly StrokeOp[], inicioFills: number, inicioAereos: number, aereos: readonly FillOp[], inicioStrokes: number): CaixaRotulo | null;
