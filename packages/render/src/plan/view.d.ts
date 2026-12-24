import { type MultiPolygon } from '@hestia/geom';
import { type OpeningGeometry, type OpeningModel, type ResolvedLevel, type ViewClass } from '@hestia/engine';
import { type Id, type PartialStructure, type Project, type ViewRange } from '@hestia/model';
import { type OpeningSymbolOptions } from './symbols.ts';
import type { Espessura, PlanTheme, StrokeOp } from './types.ts';
/** Estados de parede que a planta desenha só como contorno (fora do corte, dentro do intervalo). */
type OutlineClass = 'projection-above' | 'projection-below' | 'beyond';
/** Contorno de paredes de um estado fora do corte: a área (já sem a parte sobre a silhueta cortada). */
interface OutlineShape {
    cls: OutlineClass;
    shape: MultiPolygon;
}
/**
 * Vista da planta de um nível (decisão 0013): o intervalo do nível (`viewRangeOf`), as cotas absolutas do corte e do
 * topo, o estado de cada elemento na vista e a geometria de planta resolvida com essas opções.
 */
export interface PlanView {
    range: ViewRange;
    /** Cota absoluta do plano de corte: elevação do nível mais `cut`. */
    cutZ: number;
    /** Cota absoluta do topo: elevação do nível mais `top`. */
    topZ: number;
    /** Estado de cada elemento do nível (paredes, aberturas, pisos, lajes, telhados e escadas). */
    cls: ReadonlyMap<Id, ViewClass>;
    /** Elementos fora do intervalo (`hidden`): não são desenhados. */
    hidden: ReadonlySet<Id>;
    /** Paredes fora do corte e dentro do intervalo: só contorno (projeção ou "além"). */
    outlineWalls: ReadonlySet<Id>;
    /** Contornos das paredes fora do corte, por estado (ver `wallOutlineOps`). */
    outlines: OutlineShape[];
    /** Geometria do nível para a planta, resolvida com o corte, as aberturas da vista e a exibição parcial de estrutura. */
    geo: ResolvedLevel;
    /**
     * Elementos ocultos pela substituição de visibilidade da categoria (decisão 0015 §2.4). Também estão em `hidden`, então
     * somem da seleção, das etiquetas e do desenho; só o contorno fantasma (`hiddenSelectionOps`) os deixa de fora, porque
     * o usuário os ocultou de propósito e não por estarem fora do intervalo.
     */
    categoryHidden: ReadonlySet<Id>;
    /** Exibição parcial de estrutura aplicada a `geo` (decisão 0015 §2.5). */
    partial: PartialStructure;
}
/**
 * Vista da planta do nível (memorizada por projeto, planta, nível, exibição parcial e categorias ocultas). `planId`
 * (decisão 0060): planta de disciplina do nível; ausente, desconhecida ou de outro nível = planta padrão. A chave leva o
 * id da planta que RESOLVEU (não o pedido): duas plantas do mesmo nível nunca compartilham geometria, e um id que cai na
 * padrão reaproveita a vista dela. A vista só depende de partial e categorias ocultas (nunca de `Level.hidden`): o Hide
 * in View chega ao desenho como `PlanInput.hidden`, calculado pelo app (`visibilityOf`).
 */
export declare function planViewOf(p0: Project, levelId: Id, planId?: Id): PlanView;
/**
 * Contorno das paredes fora do corte (decisão 0013 §4): projeção acima do corte tracejada e fina; abaixo do corte e
 * "além", linha fina clara (a "além", mais clara ainda). Sem preenchimento. A parte que cai sobre a silhueta cortada já
 * saiu em `computePlanView`. `proj`: largura de projeção da parede (decisão 0015 §2.1), em papel ou em px.
 */
export declare function wallOutlineOps(view: PlanView, theme: PlanTheme, proj: number | Espessura): StrokeOp[];
/**
 * Símbolo de uma abertura conforme o estado na vista (decisão 0013 §4). `cut`, ou sem classificação: símbolo normal, com
 * a espessura de corte. `projection-above` (peitoril acima do corte): tracejado sobre a parede inteira. `projection-below`
 * e `beyond`: símbolo leve, na cor de traço secundária. Os dois últimos e o tracejado usam a espessura de projeção.
 * `hidden`: nada. `widths` vem de `PlanPaint` da categoria (porta ou janela), com o peso de papel de cada espessura.
 * O desenho vem do modelo único (`openingPlanPaths`), com o nível de detalhe e a convenção de abertura da vista.
 */
export declare function openingViewOps(g: OpeningGeometry, cls: ViewClass | undefined, theme: PlanTheme, widths: {
    cut: Espessura;
    proj: Espessura;
}, opts: OpeningSymbolOptions & {
    model: OpeningModel;
}): StrokeOp[];
/**
 * Contorno fantasma dos elementos selecionados que estão fora do intervalo de vista (decisão 0013 §4). O aviso "Selecionar"
 * põe os ocultos na seleção, mas a planta não os desenha; aqui cada um ganha o contorno da sua categoria, sem
 * preenchimento e em tracejado fino na cor de seleção. Parede: o contorno inteiro (a geometria da vista não resolve as
 * ocultas, então elas são resolvidas à parte, como contorno); abertura: o vão sobre a parede; piso, laje, telhado e escada:
 * a pegada, a mesma que a planta usa para o destaque. Elementos visíveis ou de outro nível não entram.
 */
export declare function hiddenSelectionOps(p: Project, levelId: Id, view: PlanView, selection: readonly Id[], theme: PlanTheme): StrokeOp[];
export { simboloNaCotaDoCorte, tiltProjectionStrokes } from './tiltOps.ts';
export { simboloDoVaoComContorno } from './simboloContorno.ts';
