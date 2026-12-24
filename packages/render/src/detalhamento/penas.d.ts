import { type PenKey, type PenTable } from '@hestia/model';
import type { PapelTraco, PerfilCor } from './estilo.ts';
import type { DetalheElemento } from './tipos.ts';
/** Ajuste de uma pena do detalhamento: espessura (mm de papel) e cor (só no perfil colorido). */
export interface AjustePena {
    mm?: number;
    cor?: string;
}
export type AjustesPenas = Partial<Record<PapelTraco, AjustePena>>;
/** Pena (linha da tabela de penas do projeto) de cada papel de traço do detalhamento. */
export declare const PENA_DO_PAPEL: Partial<Record<PapelTraco, PenKey>>;
/**
 * Ajustes que a tabela de penas do projeto pede para o detalhamento. Só entra o que o usuário mudou em relação ao
 * padrão (espessura diferente do valor inicial; cor definida): projeto sem tabela ou com a tabela padrão não muda nada.
 */
export declare function ajustesDePenas(tabela: PenTable | undefined, perfil: PerfilCor): AjustesPenas;
/** Cores efetivas das penas ajustadas (para a legenda reconhecer famílias que ficaram da mesma cor). */
export declare function coresDasPenas(a: AjustesPenas): Partial<Record<PapelTraco, string>>;
/** Aplica os ajustes de pena aos traços do detalhe (cópia; os desenhos do cache do gerador não mudam). */
export declare function aplicarPenas(d: DetalheElemento, aj: AjustesPenas): DetalheElemento;
