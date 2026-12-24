import type { Familia } from '@hestia/model';
/** Acima deste número de triângulos por instância a família participa do LOD simples. */
export declare const TRIANGULOS_MINIMOS_LOD = 400;
/** Acima deste número de instâncias iguais visíveis a versão simples substitui a detalhada. */
export declare const INSTANCIAS_LIMITE_LOD = 16;
/** Até esta projeção (maior lado da caixa em px) a peça é pequena demais para o detalhe aparecer. */
export declare const PIXELS_PEQUENOS_LOD = 24;
/** A partir desta projeção (px) a peça está em zoom: volta sempre a malha detalhada. */
export declare const PIXELS_DETALHE_LOD = 96;
/** Família MEP (elétrica, hidrossanitária, HVAC, preventivo ou quadro); arquitetura/marcenaria/mobiliário retornam false.
 *  Curvas e joelhos de eletroduto/eletrocalha nunca viram caixa no LOD: o proxy de caixa destruiria a forma curva. */
export declare function familiaElegivelLod(familia: Pick<Familia, 'categoria' | 'disciplina' | 'nome'> | undefined, familyId: string): boolean;
/** Maior lado da caixa (m) projetado em pixels na tela, pela distância à câmera e pelo campo de visão vertical. */
export declare function pixelsDoTamanho(tamanhoM: number, distanciaM: number, fovGraus: number, alturaTelaPx: number): number;
export interface DecisaoLod {
    /** Triângulos da malha detalhada por instância. */
    triangulos: number;
    /** Instâncias iguais visíveis no nível. */
    instanciasVisiveis: number;
    /** Projeção do maior lado da caixa, em pixels. */
    pixels: number;
    /** A instância está selecionada (ou destacada): detalhe sempre. */
    selecionada?: boolean;
    /** Detalhe forçado pela cena (render final, exportação de prancha, zoom). */
    forcarDetalhe?: boolean;
    elegivel?: boolean;
}
/** Decide se a instância sai na versão simples. Zoom (>= 96 px) e seleção pedem sempre a detalhada. */
export declare function usarLodSimples(d: DecisaoLod): boolean;
/** Assinatura curta e determinística de um conjunto de ids simples (para a chave do cache de malhas do nível). */
export declare function assinaturaLod(simples: ReadonlySet<string>): string;
