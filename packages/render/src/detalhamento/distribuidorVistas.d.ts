import { type SheetOrientation, type SheetSize } from '@hestia/model';
/** Escalas padrão de detalhamento, do maior desenho (1:5) ao menor (1:100). */
export declare const ESCALAS_PADRAO_DISTRIBUICAO: readonly [5, 10, 20, 25, 50, 100];
/** Folga uniforme entre vistas e entre vista e selo/obstáculo (mm de papel). */
export declare const FOLGA_DISTRIBUICAO_MM = 8;
/** Altura mínima legível do texto do desenho na folha (mm de papel). */
export declare const TEXTO_MINIMO_DISTRIBUICAO_MM = 1.8;
export type TipoVistaDistribuida = 'elevacao' | 'corte' | 'planta' | 'tabela' | 'legenda' | 'gancho' | 'forma' | 'detalhe' | 'simbologia' | 'outra';
export interface RetanguloMm {
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface VistaDistribuivel {
    id: string;
    tipo: TipoVistaDistribuida;
    /** Agrupamento por elemento (marca/id); vistas do mesmo elemento ficam juntas, com a elevação ao lado dos cortes. */
    elemento?: string;
    /** Largura e altura naturais em mm de papel na escala `escala` (padrão 1). */
    w: number;
    h: number;
    /** Denominador da escala em que `w`/`h` foram medidos (padrão 1). */
    escala?: number;
    /** `false` = desenho em papel (tabela/legenda): tamanho não varia com a escala escolhida. */
    escalavel?: boolean;
    /** Altura do texto do desenho em mm de papel na escala `escala` (opcional; usada no limite de legibilidade). */
    textoMm?: number;
    /** Tamanhos já medidos em cada escala padrão (opcional; vence a conversão linear). */
    dimensoes?: Partial<Record<number, {
        w: number;
        h: number;
    }>>;
    /** Dados do chamador preservados no resultado (não participam do cálculo). */
    meta?: unknown;
}
export interface SeloEntrada {
    x?: number;
    y?: number;
    w?: number;
    h?: number;
    width?: number;
    height?: number;
}
export interface FolhaEntrada {
    formato?: SheetSize;
    size?: SheetSize;
    orientacao?: SheetOrientation;
    orientation?: SheetOrientation;
    margem?: number;
    margin?: number;
    /** Margem por lado; vence `margem`/`margin`. */
    margens?: {
        left: number;
        right: number;
        top: number;
        bottom: number;
    };
    paperMm?: {
        w: number;
        h: number;
    };
    /** Tamanho final já orientado (mm); vence `formato`/`paperMm`. */
    larguraMm?: number;
    alturaMm?: number;
    w?: number;
    h?: number;
    /** Selo/carimbo (mm de papel); ausente = padrão 120×44 no canto inferior direito; `null` = sem selo. */
    selo?: SeloEntrada | null;
    stamp?: SeloEntrada | null;
    /** Retângulos já ocupados na folha (vistas existentes), a preservar. */
    obstaculos?: readonly RetanguloMm[];
}
export interface OpcoesDistribuicao {
    folgaMm?: number;
    escalas?: readonly number[];
    textoMinMm?: number;
    maxFolhas?: number;
    /** Largura máxima do bloco de um elemento (mm): as vistas dele quebram em linhas e os blocos ficam lado a lado. */
    larguraUnidadeMm?: number;
    /**
     * Encaixa os blocos pelos cantos livres (o mais alto e mais à esquerda), em toda a área útil, em vez de linhas e de
     * uma região reservada às tabelas: aproveita melhor a folha quando os blocos têm alturas muito diferentes.
     */
    porCantos?: boolean;
    /**
     * Cada elemento vira um bloco compacto: as vistas dele, na ordem de leitura, encaixadas pelos cantos na largura que
     * gasta menos papel. Nenhuma vista de outro elemento entra no meio, e o bloco fica junto da sua tabela. Implica o
     * encaixe por cantos.
     */
    blocosCompactos?: boolean;
}
export interface VistaDistribuida {
    id: string;
    tipo: TipoVistaDistribuida;
    elemento?: string;
    /** Índice da folha (0 = primeira). */
    folha: number;
    x: number;
    y: number;
    w: number;
    h: number;
    escala: number;
    /** Índice de entrada (ordem estável). */
    ordem: number;
    meta?: unknown;
}
export interface FolhaDistribuida {
    indice: number;
    /** Numeração sequencial da folha (A-101, A-102, ...). */
    numero: string;
    vistas: VistaDistribuida[];
    /** Soma das áreas das vistas (mm²). */
    areaVistasMm2: number;
    /** Ocupação da área útil livre (fora do selo e dos obstáculos): área das vistas / área livre. */
    ocupacao: number;
}
export interface ResultadoDistribuicao {
    folhas: FolhaDistribuida[];
    vistas: VistaDistribuida[];
    /** Escala global escolhida para as vistas escaláveis (denominador). */
    escala: number;
    areaUtilMm2: number;
    ocupacao: number;
}
/**
 * Distribui as vistas na folha (ou em folhas, quando nem a menor escala padrão cabe). Puro e determinístico: a mesma
 * entrada devolve sempre a mesma saída, sem tocar em tela, projeto ou cache.
 */
export declare function distribuirVistas(vistas: readonly VistaDistribuivel[], folha?: FolhaEntrada, opcoes?: OpcoesDistribuicao): ResultadoDistribuicao;
/** Posição de uma vista já distribuída, em mm de papel (y para cima). */
export declare const retanguloDaVista: (v: Pick<VistaDistribuida, "x" | "y" | "w" | "h">) => RetanguloMm;
