import { type Id, type Lot, type PapelLadoLote, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import type { FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
/**
 * Lote em planta (ficha P2). O lote é só de planta e prancha: não aparece em corte, elevação nem 3D.
 *
 * - Contorno: o estilo pedido é traço-dois-pontos, mas o traço da planta (`StrokeOp.dash`) só tem o par [traço, vão]; sem como
 *   montar o padrão, o contorno sai tracejado longo (peso de projeção da categoria `lot`) e a área edificável, tracejado curto.
 * - Cada lado leva o papel e o comprimento (texto pequeno, alinhado ao lado, para fora do lote).
 * - Seleção: só pelo contorno (clique perto de um lado ou caixa que o toca). O interior NÃO seleciona (A.8 item 7).
 */
/** [traço, vão] em pixels do contorno do lote (longo: o mais perto de traço-dois-pontos que o traço da planta permite). */
export declare const LOTE_TRACO: [number, number];
/** [traço, vão] em pixels da área edificável (curto, para se distinguir do contorno). */
/** Traço-ponto aproximado (a planta só tem o par traço/vão). */
export declare const LOTE_TRACO_PONTO: [number, number];
export declare const EDIFICAVEL_TRACO: [number, number];
/** Corpo do texto dos lados, em mm de papel. */
export declare const LOTE_TEXTO_MM = 1.5;
type Pt = {
    x: number;
    y: number;
};
export declare function textoDoPapel(lang: Lang, papel: PapelLadoLote): string;
/** Lotes do nível, na ordem de criação, menos os ocultos. */
export declare function lotesDoNivel(p: Project, levelId: Id, hidden?: ReadonlySet<Id>): Lot[];
/** Desenho de um lote: contorno, área edificável (se ligada) e o papel e o comprimento de cada lado. */
export declare function loteOps(p: Project, l: Lot, theme: PlanTheme, dark: boolean, paint: PlanPaint, scale: number, lang?: Lang): FloorOps;
/**
 * O lote visível do nível cujo CONTORNO passa a no máximo `tol` (m) de `q`, ou null. O interior não conta: clicar dentro do lote não o
 * seleciona (senão ele engoliria os cliques da planta). Empate: o de menor id.
 */
export declare function loteNoPonto(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, q: Pt, tol: number): Id | null;
/**
 * Lotes selecionados por uma caixa (de `a` a `b`). Janela (`b.x >= a.x`): todos os vértices do contorno dentro da caixa. Cruzamento: algum lado
 * do contorno toca a caixa. Uma caixa inteira dentro do lote, sem tocar o contorno, não o seleciona (o interior não conta).
 */
export declare function lotesNaCaixa(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, a: Pt, b: Pt): Id[];
/** Realce do lote selecionado ou sob o cursor: só o contorno (sem preenchimento, porque o interior não é alvo). */
export declare function loteSelectionOps(p: Project, levelId: Id, selection: readonly Id[], hover: Id | null, theme: PlanTheme, hidden?: ReadonlySet<Id>): FloorOps;
export {};
