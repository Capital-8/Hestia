/**
 * Peças iguais: as que geram o mesmo desenho (mesmo tipo, armadura e geometria lida pelo gerador) viram um grupo só,
 * com as marcas juntas no título (P3=P4=P5). Só lê referências e a geometria das peças, sem gerar armadura, e guarda o
 * resultado por versão do projeto. Conservadora: na dúvida, as peças ficam separadas.
 */
import { type ElementoEstrutural, type Id, type Project, type Stair } from '@hestia/model';
export interface GrupoIguais {
    /** Peças do grupo, na ordem natural das marcas; a primeira é a representante. */
    ids: Id[];
    /** Marcas mostradas (sem repetição), em ordem natural. */
    marcas: string[];
}
export declare const compararMarcas: (a: string, b: string) => number;
/** Marca estrutural exibida: `marca`, depois `mark`, depois a automática do projeto (ou o id sem projeto). */
export declare function marcaDaPeca(e: ElementoEstrutural | Stair, project?: Project): string;
/** Marca da peça no título: no pilar de vários lances, a do lance mais baixo. */
export declare function marcaDeTitulo(project: Project, e: ElementoEstrutural | Stair): string;
/** Grupos de peças iguais do projeto inteiro (uma vez por versão do projeto). */
export declare function gruposDePecasIguais(project: Project): {
    lista: readonly GrupoIguais[];
    porId: ReadonlyMap<Id, GrupoIguais>;
};
/** Título de um desenho que vale para várias peças: "P3=P4=P5"; muitas peças viram "P3=P4=…=P19 (12x)". */
export declare function tituloDeIguais(marca: string, iguais: readonly string[] | undefined): string;
/** Marcas das OUTRAS peças iguais à dada (vazio quando é única). */
export declare function marcasIguaisDoElemento(project: Project, id: Id): string[];
