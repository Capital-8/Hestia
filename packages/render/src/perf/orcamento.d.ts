import type { SnapshotPerf } from './contadores.ts';
/**
 * Orçamento de um cenário (metas da v3 §3). Os limites são os do plano: pan/zoom da planta ≤8 ms de CPU por quadro,
 * 3D ≤16 ms, ≤500 draw calls no WebGL2 e ≤3 M triângulos. `rebuildsMax` existe para provar zero rebuild em câmera.
 * Nada aqui falha sozinho: o teste/medição chama `violacoesOrcamento` e decide.
 */
export interface OrcamentoPerf {
    /** Mediana do tempo de CPU do quadro (ms). */
    frameMsMax?: number;
    /** Mediana de draw calls por quadro. */
    drawCallsMax?: number;
    /** Mediana de triângulos por quadro. */
    triangulosMax?: number;
    /** Máximo de rebuilds em qualquer quadro da janela (0 prova que a câmera não refez camada). */
    rebuildsMax?: number;
    /** FPS mínimo; ignorado quando a vista está ociosa (`fps` nulo). */
    fpsMin?: number;
}
export interface ViolacaoOrcamento {
    metrica: 'frameMs' | 'drawCalls' | 'triangulos' | 'rebuilds' | 'fps';
    valor: number;
    limite: number;
}
/** Metas do plano v3 para a planta (pan/zoom) e para a 3D; o chamador escolhe o cenário. */
export declare const ORCAMENTO_PLANTA: OrcamentoPerf;
export declare const ORCAMENTO_3D: OrcamentoPerf;
/** Lista o que passou do orçamento; usa a mediana da janela (e o máximo em rebuilds) para não reagir a um pico isolado. */
export declare function violacoesOrcamento(s: SnapshotPerf, o: OrcamentoPerf): ViolacaoOrcamento[];
