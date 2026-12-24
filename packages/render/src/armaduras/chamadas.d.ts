/**
 * Desenho das chamadas de armadura e da barra desdobrada (apresentação, sem cálculo): âncora na barra real, forma
 * desdobrada ao lado da chamada, cotas por trecho e ganchos. Coordenadas em metros da vista; medidas de papel em mm.
 */
import type { Vec2 } from '@hestia/geom';
import { type ElementTag, type FormaBarra, type Lang, type Project } from '@hestia/model';
import type { CaixaVista, PlanoDeVista } from './tipos.ts';
import type { LabelOp, StrokeOp } from '../plan/types.ts';
/** Corpo do texto da chamada em mm de papel (estilo único: o mesmo das cotas). */
export declare const FONTE_CHAMADA_ARMADURA_MM: 2;
/** Corpo das cotas da forma desdobrada em mm de papel (o mesmo da chamada). */
export declare const FONTE_COTA_FORMA_MM: 2;
/** Tamanho máximo da barra desdobrada em mm de papel (largura × altura). */
export declare const MAX_FORMA_MM: {
    readonly w: 15;
    readonly h: 10;
};
export interface ContextoAncoraChamada {
    planos?: readonly PlanoDeVista[];
    janela?: CaixaVista;
}
/**
 * Ponto de ancoragem da chamada na barra real. Com `planos`, projeta na vista de corte/elevação; sem eles, usa a
 * planta (x,y). A barra representativa vem do cache da tabela de ferros — a mesma organização das posições N.
 */
export declare function ancoraDaChamadaArmadura(p: Project, tag: ElementTag, ctx?: ContextoAncoraChamada): Vec2 | null;
/** Remove a entrada do cache de âncoras para um projeto (usado por testes de fluidez). */
export declare function limparCacheAncorasChamadas(p: Project): void;
export interface FormaDesenhadaOps {
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/** Largura extra (mm de papel) que a forma desdobrada ocupa ao lado da chamada, incluindo cotas. */
export declare const RESERVA_FORMA_MM: number;
/** Altura extra (mm de papel) que a forma desdobrada ocupa ao lado da chamada, incluindo cotas. */
export declare const RESERVA_FORMA_ALTURA_MM: number;
/**
 * Operações da barra desdobrada ao lado da chamada: contorno fino da forma real (estribo retangular com gancho 135°,
 * barra reta com ganchos 90°/180°, L/U...), cotas A/B/C nos lados (em cm, separador do idioma) e ângulos de gancho.
 * A forma fica pequena, ao lado do texto, sem caixa de borda; tudo em mm de papel (mesmo tamanho em 1:50 e 1:100).
 */
export declare function opsDaFormaDesdobrada(a: {
    forma: FormaBarra;
    textoChamada: string;
    at: Vec2;
    escala: number;
    cor: string;
    ehEstribo: boolean;
    /** Cor de destaque (seleção/hover); ausente = `cor`. */
    corDestaque?: string;
    /** Lado do texto onde a forma é desenhada (padrão: direita). */
    lado?: 'direita' | 'esquerda';
    /** Idioma dos números das cotas (padrão: português). */
    lang?: Lang;
}): FormaDesenhadaOps;
interface CaixaLider {
    x: number;
    y: number;
    hw: number;
    hh: number;
}
/**
 * Líder ortogonal curto da chamada: sai da barra (com a cruz de referência), dobra em ângulo reto e termina na borda
 * da caixa do texto (nunca por cima dele). Se `obstaculos` tem outras caixas de texto, escolhe a rota que não as cruza.
 */
export declare function liderDaChamadaOps(a: {
    ancora: Vec2;
    labelAt: Vec2;
    escala: number;
    cor: string;
    /** Meia largura/altura da caixa do texto em coordenadas do modelo (para terminar na borda). */
    raioCaixa?: {
        hw: number;
        hh: number;
    };
    /** Outras caixas de texto (modelo) que a linha deve evitar. */
    obstaculos?: readonly CaixaLider[];
}): StrokeOp[];
export {};
