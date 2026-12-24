import { type ArmaduraBarra, type Id, type PosicaoBarra, type Project } from '@hestia/model';
import type { PapelTraco } from './estilo.ts';
import type { Lang } from '../i18n.ts';
/**
 * Chamada de barra `qtd N pos ø bitola c/esp C=cm` montada pelo formatador único da tabela de ferros, no idioma do
 * desenho (o símbolo decimal acompanha o idioma, igual ao da tabela). `quantidade` troca a do grupo (estribos de uma zona).
 */
export declare function chamadaDaPosicao(posicao: PosicaoBarra, lang: Lang, quantidade?: number, espacamentoCm?: number | null | undefined): string;
/**
 * Papel de traço (cor de família) de uma posição: a MESMA cor na tabela de ferros, no detalhe de dobramento e nas
 * plantas. Malha da face superior é negativa; nas vigas, quem sabe se a posição é negativa passa `negativa`.
 */
export declare function papelDaPosicao(posicao: PosicaoBarra, barra?: ArmaduraBarra, negativa?: boolean): PapelTraco;
/** Cor de uma posição de malha, a mesma na tabela, no dobramento, nas plantas e nos cortes: negativa só quando ela fica toda em cima. */
export declare function corDaMalha(g: {
    posicao: PosicaoBarra;
    representante?: ArmaduraBarra;
    barras: readonly {
        barra: ArmaduraBarra;
    }[];
}): 'barra' | 'barra-negativa';
/** As barras da posição têm mais de um passo (zonas)? Então a chamada geral não escreve "c/", que valeria só para uma zona. */
export declare function temVariosPassos(barras: readonly ArmaduraBarra[]): boolean;
/** Bloco sobre estacas: nele a malha é o tirante (cor própria) e a gaiola das estacas vai em quadro separado. */
export declare function ehBloco(project: Project, id: Id): boolean;
