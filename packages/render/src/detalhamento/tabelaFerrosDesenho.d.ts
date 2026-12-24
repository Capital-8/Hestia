import { type ArmaduraBarra, type Id, type PosicaoBarra, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { type PerfilCor } from './estilo.ts';
import type { DesenhoDetalhe } from './tipos.ts';
/** Dados da tabela de ferros de um elemento, tirados da tabela de ferros do app (posições, volume e fôrma já calculados). */
export interface DadosTabelaElemento {
    marca: string;
    pecas: number;
    posicoes: PosicaoBarra[];
    volumeM3: number | null;
    areaFormaM2: number | null;
    /** Barra representativa de cada posição (chave), de onde sai a forma desdobrada com os trechos. */
    barras?: ReadonlyMap<string, ArmaduraBarra>;
    /** Posições (chave) que são armadura negativa (vigas). */
    negativas?: ReadonlySet<string>;
    /** Elemento é um bloco sobre estacas: a malha é o tirante e aparece na cor dele, como na planta. */
    bloco?: boolean;
    /** Título do quadro quando ele é de uma parte do elemento (a gaiola das estacas). */
    subtitulo?: string;
}
/**
 * Separa as posições do bloco das posições da gaiola das estacas (quantidade, comprimento e peso proporcionais às barras de
 * cada parte), para o peso das estacas não se misturar no do bloco.
 */
export declare function separarEstacas(project: Project, elementoId: Id, posicoes: readonly PosicaoBarra[]): {
    proprias: PosicaoBarra[];
    estacas: PosicaoBarra[];
};
export declare function dadosTabelaElemento(project: Project, elementoId: Id, marca: string, lang: Lang): DadosTabelaElemento;
/**
 * Tabela de ferros do elemento em grade de desenho: título, cabeçalho em dois níveis (comprimento unitário em cm e total em
 * m), uma linha por posição agrupada por bitola e a linha TOTAL de cada bitola. Os números vêm da tabela de ferros do app.
 */
export declare function desenharTabelaFerros(d: DadosTabelaElemento, lang: Lang, perfil: PerfilCor): DesenhoDetalhe;
/**
 * Tabela de pesos do elemento: uma linha por classe de aço e bitola (comprimento e peso, com o acréscimo percentual no
 * cabeçalho), a linha PESO TOTAL e, abaixo, o volume de concreto e a área de forma quando o app os calcula.
 */
export declare function desenharTabelaPesos(d: DadosTabelaElemento, lang: Lang, perfil: PerfilCor, perdaPct?: number, volumeAlternativoM3?: number): DesenhoDetalhe;
/** As tabelas do elemento (relação do aço e tabela de pesos) e o detalhe de ganchos por bitola, no fim do conjunto de desenhos. */
export declare function desenhosDasTabelas(project: Project, elementoId: Id, marca: string, lang: Lang, perfil: PerfilCor, perdaPct?: number, volumeAlternativoM3?: number, comGanchos?: boolean, negativas?: ReadonlySet<string>, marcaQuadro?: string, escalaGanchos?: number): DesenhoDetalhe[];
