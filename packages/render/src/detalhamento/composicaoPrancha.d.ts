/**
 * O detalhamento na prancha é a MESMA composição da aba de detalhamento (formas por posição em verdadeira grandeza,
 * cores por família, penas do projeto): cada vista da prancha mostra um bloco da composição, em tamanho de papel fixo.
 */
import { type Id, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { type ViewportParts } from '../sheet/types.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
/** Detalhamento do elemento pelo gerador do seu tipo (todos com cache); `null` para o que não é detalhável. */
export declare function detalharElemento(project: Project, id: Id, opcoes?: OpcoesDetalhe): DetalheElemento | null;
/** Desenhos que vão numa mesma vista por serem um conjunto alinhado (lances do pilar com a seção ao lado). */
export interface BlocoDaPrancha {
    /** Ids dos desenhos, juntados com "+": é o que a vista grava. */
    desenho: string;
    desenhos: DesenhoDetalhe[];
    w: number;
    h: number;
    /** Escala do primeiro desenho (a da vista). */
    escala: number;
}
/** A composição dividida nos blocos que a prancha distribui entre as folhas, na ordem de leitura. */
export declare function blocosDaPrancha(det: DetalheElemento): BlocoDaPrancha[];
export interface FonteDaPrancha {
    elementId?: Id;
    desenho?: string;
}
/** Desenho de folha (não de uma peça): os ganchos típicos com todas as bitolas do projeto. */
export declare const DESENHO_GANCHOS_GERAIS = "ganchos-gerais";
/** Desenhos pedidos por uma vista, com as penas do projeto; vazio quando o elemento ou o desenho já não existem. */
export declare function desenhosDaVista(project: Project, fonte: FonteDaPrancha, lang: Lang): DesenhoDetalhe[];
/** Tamanho (mm de papel) da vista; independe da escala pedida (o desenho já vem na escala própria). */
export declare function tamanhoDaVista(project: Project, fonte: FonteDaPrancha, lang: Lang): {
    w: number;
    h: number;
} | null;
/** Partes da vista, em mm de papel, centradas em `centro`. */
export declare function partesDaVista(project: Project, fonte: FonteDaPrancha, lang: Lang, centro: {
    x: number;
    y: number;
}): ViewportParts | null;
