import { type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { type ResolvedStair, type ResolvedStairRiser, type ResolvedStairStep, type SpiralParams } from '@hestia/engine';
import { type DetailLevel, type Id, type Project } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { type FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { Espessura, PlanTheme, StrokeOp } from './types.ts';
import { type Lang } from '../i18n.ts';
/**
 * Cota de corte padrão, em m acima da base do lance (1,20 m, como o corte padrão do intervalo de vista). A planta usa a
 * cota absoluta da vista (`StairView`); sem ela, vale esta, relativa à base de cada escada.
 */
export declare const STAIR_CUT_HEIGHT = 1.2;
/** Cotas absolutas da vista para as escadas (decisão 0013 §4): plano de corte e topo do intervalo. */
export interface StairView {
    cutZ: number;
    topZ: number;
}
/** Traço (px) do tracejado dos degraus acima da cota de corte. */
export declare const STAIR_DASH: [number, number];
/**
 * Número visível do degrau na planta (decisão 0011 §1 item 6): o espelho que ele alcança, `k = round((zTopo − baseZ) / h)`.
 * O patamar conta como degrau, como no Revit, e recebe o seu número (L com 8 + 8 espelhos: 1..7, patamar 8, 9..15 e a
 * chegada 16). É contínuo na escada: o `index` do motor reinicia em cada lance. Usa a cota, não a contagem, então um lance
 * com erro de croqui ainda conta os seus espelhos. Sem altura real do espelho, vale o índice do lance.
 */
export declare function treadNumber(s: ResolvedStair, st: ResolvedStairStep): number;
/**
 * Último degrau da escada monolítica: a chegada, a faixa atrás do último espelho (a mesma peça que o 3D desenha, com o
 * mesmo comprimento), na cota do topo. Sem chegada (outro estilo de lance, ou o último espelho não fecha), null.
 */
export declare function arrivalRing(s: ResolvedStair): Ring | null;
/** Pegada da escada em planta: a dos degraus mais a chegada (o último degrau), como no 3D. A seleção e o fantasma usam esta. */
export declare function planFootprint(s: ResolvedStair): MultiPolygon;
/** Ponto a meio comprimento da polilinha (ponto médio do espelho). */
export declare function polyMid(pts: Vec2[]): Vec2;
/** Ponto de corte na caminhada (entre pontos médios de espelhos) em que ela passa pela cota de corte. */
export interface StairCut {
    at: Vec2;
    /** Sentido da caminhada no ponto (unitário). */
    walk: Vec2;
    /** Sentido do corte, perpendicular à caminhada. */
    across: Vec2;
    /** Meia-largura do símbolo (m): meia largura do lance mais um pequeno avanço de cada lado (`AVANCO_CORTE_PX` em pixels). */
    half: number;
}
/** Avanço do símbolo de corte além de cada lado do lance, em pixels de tela. */
export declare const AVANCO_CORTE_PX = 8;
/**
 * Corte da planta: o primeiro trecho da caminhada automática (pontos médios dos espelhos em ordem de subida) que cruza
 * a cota `cutZ` (absoluta; por padrão `baseZ + STAIR_CUT_HEIGHT`). Null quando o lance não chega a essa cota (ou não
 * tem dois espelhos): o símbolo de corte só aparece onde o plano cruza a escada.
 */
export declare function stairCut(s: ResolvedStair, risers: ResolvedStairRiser[], zoom: number, cutZ?: number): StairCut | null;
/** Corte da escada sem o avanço em pixels: `half` é só a meia largura do lance (m). O avanço o desenho aplica em pixels. */
export declare function stairCutBase(s: ResolvedStair, risers: ResolvedStairRiser[], cutZ?: number): StairCut | null;
/**
 * Caminhada da seta de subida, do primeiro ao último espelho, por lance: a caminhada explícita do lance (quando tem)
 * ou os pontos médios dos espelhos em ordem de subida. Um lance só tem espelhos resolvidos quando o croqui é válido
 * (o motor valida a caminhada), então a explícita usada aqui já foi aceita. Lances sem espelho resolvido não entram.
 */
export declare function climbWalk(p: Project, s: ResolvedStair, risers: ResolvedStairRiser[], arrival?: {
    covered: boolean;
}): Vec2[];
/** Seta de subida: a caminhada (explícita ou pelos pontos médios) com ponta de 7 px (marcador em pixels) no último espelho, na espessura dada. */
export declare function climbArrow(pts: Vec2[], color: string, espessura: Espessura): StrokeOp[];
/** Lados do círculo do poste de caracol (decisão 0014 §1 item 9): entre 24 e 48. Planta e DXF usam o mesmo. */
export declare const SPIRAL_POST_SIDES = 48;
/** Anel do poste de caracol: círculo de raio `r` em `c`, com `SPIRAL_POST_SIDES` vértices. */
export declare function spiralPostRing(c: Vec2, r: number): Vec2[];
/**
 * Parâmetros do caracol de cada lance da escada, pelo índice do componente (`StairRun.spiral`). Vazio para escada sem
 * caracol. Lê o modelo, não o croqui: o croqui resolvido não guarda o metadado.
 */
export declare function spiralByComponent(p: Project, s: ResolvedStair): Map<number, SpiralParams>;
/**
 * Escadas do nível na planta (decisão 0011 §1). Preenchimento dos degraus e patamares com a cor do material do tipo
 * (mesma regra dos pisos); contorno de cada degrau (tracejado acima da cota de corte); linha de cada espelho; símbolo
 * de corte e seta de subida "SOBE" pela caminhada (explícita, se válida, senão automática). No grosseiro, só o preenchimento do contorno. No fino,
 * número de cada degrau (`treadNumber`: contínuo na escada, o espelho que o degrau alcança). Com etiquetas ligadas, o código do tipo no centroide.
 *
 * Com `view` (intervalo de vista, decisão 0013 §4), a cota de corte é a da vista e a escada que começa acima de `view.topZ`
 * não sai; a que começa abaixo sai inteira, até o seu próprio topo (o fim do lance não some por passar do topo da vista). Sem `view`, vale a cota de 1,20 m de cada escada e não há topo.
 *
 * Caracol (decisão 0014 §1 item 9): as voltas sobrepõem-se em planta. Degrau acima do corte não pinta sobre a volta de
 * baixo (`aboveFill`); o rótulo de cima sai para dentro do setor (`treadLabelAt`) e, acima do corte, em tom claro
 * (`tone: 'soft'`); o poste é um círculo (`postOps`).
 *
 * Chegada (`stairArrivalTop`): sem laje/piso fechando o nível de topo, ela é o último degrau da escada e sai preenchida,
 * contornada e numerada N; com laje/piso, o degrau de chegada é o piso do nível e a planta termina no último espelho (a
 * pegada de seleção/fantasma continua incluindo a chegada).
 */
export declare function stairFills(p: Project, stairs: ResolvedStair[], theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, view?: StairView, paint?: PlanPaint, scale?: number, lang?: Lang): FloorOps;
/** Escadas do nível abaixo, apagadas como os pisos e lajes de referência (D4): só o preenchimento e o contorno. */
export declare function belowStairOps(stairs: ResolvedStair[], theme: PlanTheme): FloorOps;
/** Destaque de seleção e de hover das escadas, no padrão dos pisos e lajes (contorno da pegada). */
export declare function stairSelectionOps(p: Project, stairs: ResolvedStair[], selection: Id[], hover: Id | null, theme: PlanTheme, v: Viewport, grips?: boolean): FloorOps;
