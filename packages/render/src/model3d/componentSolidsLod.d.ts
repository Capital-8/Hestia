import { type Id, type Project } from '@hestia/model';
/** Câmera para a decisão de LOD: posição no mundo, campo de visão vertical e altura da tela em pixels. */
export interface CameraLod {
    x: number;
    y: number;
    z: number;
    fovGraus: number;
    alturaTelaPx: number;
}
export interface PlanoLodNivel {
    /** Ids dos componentes que saem na versão simples (caixa/cilindro). */
    simples: ReadonlySet<Id>;
    /** Assinatura estável do conjunto (entra na chave do cache de malhas do nível). */
    assinatura: string;
}
/**
 * Planeja o LOD simples dos componentes do nível: conta instâncias iguais visíveis por resolução e mede os pixels do maior
 * lado da caixa de cada componente na câmera dada. Famílias elétricas/preventivo/quadro com mais de ~400 triângulos entram
 * quando repetidas acima do limite ou pequenas na tela; selecionados e peças em zoom ficam detalhados. Custo O(componentes)
 * sobre caches por resolução (sem retesselar).
 */
export declare function planejarLodDoNivel(p: Project, levelId: Id, opcoes?: {
    camera?: CameraLod;
    selecionados?: ReadonlySet<Id>;
    ocultos?: ReadonlySet<Id>;
}): PlanoLodNivel;
