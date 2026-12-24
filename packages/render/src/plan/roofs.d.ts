import { type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { type ResolvedRoof, type ViewClass } from '@hestia/engine';
import { type DetailLevel, type Id, type Project, type ResolvedUnits } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { type FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
/** Contorno do telhado em planta: união das águas (as divisas internas somem). */
export declare const roofFootprint: (r: ResolvedRoof) => MultiPolygon;
/**
 * Cantos lógicos do contorno (os vértices que recebem alça). Um ponto interno de um arco amostrado tem a virada de
 * `ARC_TURN_DEG` ou menos entre os dois lados vizinhos e lados de comprimento parecido; um canto de verdade vira mais,
 * ou junta um lado longo a um lado curto (o encontro entre a aresta reta e o arco). Um ponto só colinear também não
 * é canto. Anel inteiro quase sem virada (círculo amostrado) não tem canto nenhum. (Mesmo critério de trecho de
 * `edgeGroupsOf`.)
 */
export declare function cantosLogicos(ring: Ring): boolean[];
/** Área real de todas as águas: a área em planta de cada água vezes √(1 + i²), com 1 = percent/100. */
export declare const roofRealArea: (r: ResolvedRoof) => number;
/** Inclinação na unidade do projeto, como nas demais cotas da planta: "30 %", "27,5 %" (ou graus). */
export declare const fmtPercent: (u: ResolvedUnits, p: number) => string;
/** Cota absoluta com vírgula decimal, com sinal: "+5,70" (cota da cumeeira, D6). */
export declare const fmtElevation: (u: ResolvedUnits, z: number) => string;
/** Cor base das águas: a do material da camada de topo (ou o token de telha) já misturada com o papel. */
export declare function roofFillBase(p: Project, r: ResolvedRoof, theme: PlanTheme, dark: boolean, paint: PlanPaint): string;
/** Cor da aresta de um telhado: um pouco mais escura que o preenchimento das águas. */
export declare function roofEdgeColor(p: Project, r: ResolvedRoof, theme: PlanTheme, dark: boolean, paint: PlanPaint): string;
/** Cota absoluta de uma divisa entre águas (cumeeira, espigão ou rincão) no ponto médio: a maior das águas que a encostam; null se nenhuma. */
export declare function ridgeElevation(r: ResolvedRoof, a: Vec2, b: Vec2): number | null;
/** Cumeeira mais alta do telhado: ponto médio da linha 'ridge' de maior cota absoluta; null sem cumeeira. */
export declare function highestRidge(r: ResolvedRoof): {
    at: Vec2;
    z: number;
    a: Vec2;
    b: Vec2;
} | null;
/** Opções de desenho dos telhados (D6). */
export interface RoofOpsOptions {
    /**
     * Planta de cobertura: água opaca (alpha 1) e cota absoluta da cumeeira sempre visível, mesmo sem etiquetas ligadas.
     * A PlanInput liga por `roofPlanMode`.
     */
    planMode?: boolean;
    /** Telhados fora do intervalo de vista (decisão 0013): não têm águas desenhadas. */
    hidden?: ReadonlySet<Id>;
    /** Contorno tracejado dos telhados `hidden` (projeção da cobertura, opção independente do topo). */
    showProjection?: boolean;
    /** Telhados ocultos pela categoria da vista (decisão 0015 §2.4): saem também da projeção, que é só do intervalo. */
    categoryHidden?: ReadonlySet<Id>;
    /** Estilo da categoria telhado nesta vista (cores, pesos, transparência, meio-tom); padrão do Hestia se ausente. */
    paint?: PlanPaint;
    /**
     * Estado de cada telhado no intervalo de vista (`PlanView.cls`): decide o contorno do beiral (tracejado acima do
     * corte, cheio no corte). Ausente = telhado cortado (comportamento antigo).
     */
    classes?: ReadonlyMap<Id, ViewClass>;
    /** Cota do plano de corte da planta (m): o telhado `cut` só aparece abaixo dela. Ausente = sem corte. */
    cutZ?: number;
    /** Azimute do sol (graus, 0 = leste) para o tom das águas; padrão = o sol da vista 3D do projeto. */
    sunAzimuth?: number;
    /** Só a projeção de todos os telhados (planta de área): nenhuma água cheia é desenhada. */
    projectionOnly?: boolean;
}
/**
 * Telhados sobre a lista de águas (D1), na representação de projeção do BIM: cada água tem a cor e a hachura discreta
 * do material da camada de topo (o `roofTile` quando o material não tem cor), com um tom pela direção da queda e pela
 * inclinação, na mesma luz do sol do 3D (`tomDaAgua`). O preenchimento é quase opaco (0,96; 0,97 no grosseiro, 1 na
 * planta de cobertura), para a grade da planta não competir com o tom. Fora do grosseiro: o contorno do beiral segue o
 * intervalo de vista (`beiralOps`): tracejado de projeção na cor da aresta acima do corte, cheio no corte; cumeeira,
 * espigão e rincão como arestas finas (rincão tracejado); empena em traço cheio mais escuro; por água, seta de caimento
 * (da subida para a descida) com o percentual. Não há rosa na planta pronta (a pegada rosa é só do modo de edição). A cumeeira mais alta leva alvo P&B referência sobre a linha e a cota absoluta ("+5,70") ao lado, com etiquetas ligadas ou na planta de
 * cobertura; com etiquetas ligadas, código e área real no centroide da água maior. Os rótulos são posicionados sem
 * sobreposição (`evitarSobreposicao`).
 */
export declare function roofOps(roofs: ResolvedRoof[], p: Project, theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, opts?: RoofOpsOptions, scale?: number): FloorOps;
/**
 * Telhados do nível na planta (D1), antes das etiquetas e depois das paredes e aberturas. Os `hidden` (fora do intervalo
 * de vista) saem; com `showProjection`, cada um deixa a sua projeção (`projecaoDoTelhado`): contorno, linhas internas e
 * preenchimento leve. Na planta de cobertura fica só o contorno.
 */
export declare function roofFills(p: Project, levelId: Id, theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, opts?: RoofOpsOptions, scale?: number): FloorOps;
/**
 * Destaque de seleção e de hover dos telhados (D1), no padrão das lajes; a área é a real. Telhado selecionado: contorno
 * sólido nas arestas com inclinação, tracejado nas empenas, e o símbolo "define inclinação" de cada aresta (A11). Sem
 * `grips`, o contorno de seleção fica e o símbolo de edição de caimento sai (planta de área somente leitura).
 */
export declare function roofSelectionOps(p: Project, levelId: Id, selection: Id[], hover: Id | null, theme: PlanTheme, v: Viewport, hidden?: ReadonlySet<Id>, paint?: PlanPaint, grips?: boolean): FloorOps;
