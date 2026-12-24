import { type PerfilCor } from './estilo.ts';
import type { Lang } from '../i18n.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoViga } from './vigaContexto.ts';
/** Bitolas distintas usadas na viga, em ordem crescente. */
export declare function bitolasDaViga(c: ContextoViga): number[];
/** Detalhe típico dos ganchos de 90, 135 e 180 graus com a tabela de comprimentos retos por bitola usada na viga. */
export declare function desenharGanchos(c: ContextoViga): DesenhoDetalhe;
/** O mesmo detalhe para qualquer elemento: bitolas usadas, idioma, perfil de cor e, se pedido, a escala do detalhe. */
export declare function desenharGanchosDe(bitolas: readonly number[], c: {
    lang: Lang;
    perfil: PerfilCor;
    escala?: number;
}): DesenhoDetalhe;
