import { type Component, type EtiquetasMep, type Familia, type Project } from '@hestia/model';
import { type EtiquetaMep, type LinhaDeChamada } from './planEtiquetasMep.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';
/** Marcador de prumada (marcadores de água, esgoto, gás, incêndio...): aparece em todos os pavimentos que atravessa. */
export declare const ehFamiliaPrumada: (familiaId: string) => boolean;
/**
 * Prumada em planta: o marcador de família (`fam_prumada_*`) e o trecho RETO de tubo/eletroduto traçado na vertical
 * (ferramenta Tubo entre cotas diferentes), que também atravessa os pavimentos como prumada. Curva, tê e luva não são.
 */
export declare function ehPrumadaDoComponente(p: Project, c: Component): boolean;
/** A prumada ocupa a cota do pavimento (do seu pé ao topo declarado), inclusive as pontas. */
export declare function prumadaAtravessaNivel(p: Project, c: Component, zNivel: number): boolean;
/** Projeção tracejada de um componente de outro pavimento que atravessa a cota deste (ex.: chaminé na planta de cima). */
export declare function desenharProjecaoDoComponente(p: Project, c: Component, zNivel: number, theme: PlanTheme, strokes: StrokeOp[]): void;
/** Nome curto do marcador de prumada por sistema. */
export declare const NOME_PRUMADA: Readonly<Record<string, string>>;
/**
 * Sentido escrito na prumada: o caminho do que corre no tubo, nunca o sentido em que ele foi desenhado. O marcador
 * `fam_prumada_*` vale pela pose (de pé sobe, invertido desce). No tubo ligado, esgoto e pluvial correm por gravidade (sempre
 * desce) e a ventilação sempre sobe. Nos demais sistemas vai da rede que alimenta até o ponto atendido (sobe quando o ponto está acima).
 */
export declare function sentidoDaPrumada(p: Project, c: Component): 'sobe' | 'desce';
/**
 * Rótulo único da prumada na planta: nome do sistema, DN e sentido (sobe/desce), ao lado do anel. Com a etiqueta de cota ligada
 * o sentido ganha a cota de chegada; com a de sistema, ganha o nome dado pelo usuário.
 */
export declare function rotuloDaPrumada(p: Project, c: Component, familia: Familia | undefined, escala: number, etiquetas?: EtiquetasMep, sistema?: string): LabelOp | null;
/** Põe os rótulos de prumada nos primeiros lugares livres de peças, paredes, tubos e demais etiquetas, com a linha de chamada. */
export declare function posicionarRotulosDePrumada(p: Project, levelId: string, escala: number, rotulos: EtiquetaMep[], obstaculos: readonly CaixaRotulo[], saida: {
    labels: LabelOp[];
    strokes: StrokeOp[];
}, cor: string, linhas?: readonly LinhaDeChamada[]): void;
