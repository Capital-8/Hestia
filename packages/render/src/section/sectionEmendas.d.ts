import type { Ring } from '@hestia/geom';
import type { SectionBeyond } from '@hestia/engine';
/**
 * Emendas de facetas: numa parede curva (e inclinada) a face vista além do corte vem em uma faixa por faceta do arco, e a divisa
 * entre duas faixas da MESMA parede e camada é só a emenda da triangulação do arco, não uma aresta real. Devolve, por faixa, as
 * chaves dos segmentos que ela divide com outra faixa da mesma parede e camada (o contorno real de cada uma fica intacto).
 */
export declare function emendasDeFacetas(beyond: readonly SectionBeyond[]): Map<SectionBeyond, Set<string>>;
/** O anel como traços: com `emendas`, os segmentos que são emenda de faceta saem, e o resto vira polilinhas abertas. */
export declare function tracosSemEmendas(ring: Ring, grupo: string, emendas: ReadonlySet<string> | undefined): Array<{
    pts: Ring;
    closed: boolean;
}>;
