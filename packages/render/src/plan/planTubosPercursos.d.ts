import { type Id, type Project } from '@hestia/model';
/** Contadores para os testes de fluidez: cálculos do percurso e acertos do cache por conteúdo do pavimento. */
export declare function estatisticasTrechosSemRotulo(): {
    calculos: number;
    acertos: number;
};
export declare function zerarEstatisticasTrechosSemRotulo(): void;
/**
 * Ids dos tubos/conexões que NÃO recebem a anotação do percurso no pavimento. Cache pelo conteúdo do pavimento
 * (elementos relevantes, estado de ocultação e famílias): 60 quadros seguidos calculam uma vez; só quando um tubo muda
 * o conjunto é refeito.
 */
export declare function trechosSemRotuloDoPercurso(p: Project, levelId: Id, hidden: ReadonlySet<string> | undefined): Set<Id>;
