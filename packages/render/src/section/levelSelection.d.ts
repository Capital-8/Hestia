import { type Vec2 } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import type { Id, SectionLevelExtent, SectionLevelHead } from '@hestia/model';
import type { StrokeOp } from '../plan/types.ts';
/**
 * Seleção da linha de nível no corte e na elevação (issue #46). O nível não é elemento do modelo: o desenho dele
 * (`build.ts`) sai só com traços e rótulo, então a seleção trabalha com a mesma geometria (extensão da linha e símbolo
 * circular) recalculada aqui, a partir do `SectionResult` e das extensões da vista.
 *
 * Cabeça do nível (issue #47): a posição dela (ponta da linha mais o `SectionLevelHead` da vista) e o desenho da linha
 * quebrada saem só daqui (`sectionLevelHeadLayout`, `sectionLevelHeadShape`), para a tela, a prancha/PDF e o pick
 * concordarem. Alças da cabeça: `sectionLevelHeadGrip` (bolinha de arraste) e `sectionLevelBreakButton` (o raio da quebra).
 */
/** Raio do símbolo de nível (alvo P&B: círculo com dois quadrantes opostos cheios), em mm de papel (o mesmo de `build.ts`). */
export declare const LEVEL_HEAD_RADIUS_MM = 2;
/** Folga, em mm de papel, entre o símbolo e o texto do nível (que fica do lado de fora, longe da linha). */
export declare const LEVEL_TEXT_GAP_MM = 1.2;
/** Pontas da linha do nível em `t` (menor e maior): a extensão gravada na vista ou a vista inteira com folga de 0,5 m. */
export declare function sectionLevelLine(length: number, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id): {
    x0: number;
    x1: number;
};
/**
 * Linha do nível com a cabeça: a polilinha da ponta esquerda até a cabeça e o ponto da cabeça (`tip`). Sem cabeça
 * (ou com deslocamento zero) é a reta de sempre, `[(x0,z),(x1,z)]`, com a ponta em `(x1,z)`. Com `dy` ≠ 0 a linha dobra
 * em diagonal até a cota da cabeça (a quebra) e segue na horizontal até ela; com só `dx` > 0 a linha se prolonga.
 */
export declare function sectionLevelHeadLayout(x0: number, x1: number, z: number, head: SectionLevelHead | undefined): {
    line: Vec2[];
    tip: Vec2;
};
/**
 * Símbolo de nível com o centro em `tip` (a ponta da linha): o alvo P&B da cota de elevação da planta (`targetBwGeometry`),
 * círculo com dois quadrantes opostos cheios, mais a cruz (uma polilinha). O círculo e a cruz são traços; os quadrantes, preenchimentos.
 */
export declare function sectionLevelHeadShape(tip: Vec2, scale: number): {
    circle: Vec2[];
    quadrants: [Vec2[], Vec2[]];
    cross: Vec2[];
};
/** Posição da cabeça (ponta do símbolo e do texto) de um nível numa vista. */
export declare function sectionLevelTip(length: number, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, heads: Readonly<Record<Id, SectionLevelHead>> | undefined, levelId: Id, z: number): Vec2;
/** Bolinha de arraste da cabeça: logo acima do centro do símbolo. */
export declare function sectionLevelHeadGrip(tip: Vec2, scale: number): Vec2;
/** Centro do botão de quebra (o raio em zigue-zague), acima do símbolo e ao lado da bolinha. */
export declare function sectionLevelBreakButton(tip: Vec2, scale: number): Vec2;
/** Caixa do símbolo de nível (círculo centrado em `(x1, z)`), em unidades do desenho. */
export declare function sectionLevelHeadBox(x1: number, z: number, scale: number): {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
};
/** Alças das duas pontas da linha de um nível (`min` = menor `t`, `max` = maior `t`), na cota atual do nível. */
export declare function sectionLevelGrips(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id, zOverride?: number): {
    min: Vec2;
    max: Vec2;
} | null;
/**
 * Nível sob o ponto: linha (distância ao segmento dentro de `tolerance`) ou cabeça do símbolo. `scale` é a escala de papel
 * da vista (tamanho da cabeça); `onlyLevelId` restringe a um nível (arraste do nível já selecionado). O mais próximo ganha.
 */
export declare function pickSectionLevel(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, point: Vec2, tolerance: number, scale?: number, onlyLevelId?: Id, heads?: Readonly<Record<Id, SectionLevelHead>>): Id | null;
/** Alça da ponta da linha do nível sob o ponto, ou null. */
export declare function pickSectionLevelGrip(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id, point: Vec2, tolerance: number): 'min' | 'max' | null;
/** Alça da cabeça do nível sob o ponto: a bolinha de arraste, o botão de quebra ou nenhuma. */
export declare function pickSectionLevelHeadHandle(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, heads: Readonly<Record<Id, SectionLevelHead>> | undefined, levelId: Id, point: Vec2, tolerance: number, scale: number): 'grip' | 'break' | null;
/**
 * Realce do nível selecionado: linha cheia (com a quebra), círculo do símbolo, quadradinhos das pontas, bolinha de
 * arraste e raio da quebra, na cor de seleção. As sobrescritas (`zOverride`, `extentOverride`, `headOverride`) levam o
 * realce para a prévia de um arraste; `heads` são as cabeças gravadas na vista.
 *
 * `style: 'hover'` é o destaque antes do clique: só a linha e o contorno da cabeça, mais finos e translúcidos, sem as
 * alças (que só existem no nível selecionado).
 */
export declare function sectionLevelHighlightOps(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id, scale: number, color: string, opts?: {
    zOverride?: number;
    extentOverride?: SectionLevelExtent;
    heads?: Readonly<Record<Id, SectionLevelHead>>;
    headOverride?: SectionLevelHead | null;
    zoom?: number;
    style?: 'select' | 'hover';
}): StrokeOp[];
/**
 * Níveis vizinhos de um nível, pela cota (o imediatamente abaixo e o imediatamente acima). Cotas iguais não são vizinhas
 * (distância zero não é cota útil). Ordena pela cota, não pela ordem da lista.
 */
export declare function sectionLevelNeighbors(levels: ReadonlyArray<{
    levelId: Id;
    z: number;
}>, levelId: Id): {
    below: {
        levelId: Id;
        z: number;
    } | null;
    above: {
        levelId: Id;
        z: number;
    } | null;
};
