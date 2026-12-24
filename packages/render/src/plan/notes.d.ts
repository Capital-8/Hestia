import { type AreaPlan, type AreaPlanAnnotations, type Dimension, type DimensionStyle, type Id, type Project, type TextNote } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { Viewport } from '../viewport.ts';
import { type DimItem } from './dimDraw.ts';
import { type PlanPaint } from './style.ts';
import type { Lang } from '../i18n.ts';
import { type FillOp, type LabelOp, type StrokeOp } from './types.ts';
/** Cores e seleção para desenhar as anotações. */
export interface NoteLook {
    ink: string;
    select: string;
    /** Cor do realce sob o cursor (ausente usa `select`). */
    hoverColor?: string;
    paper?: string;
    selection: Id[];
    /** Estilo global de cotas (ausente usa o padrão). */
    dimStyle?: DimensionStyle;
    /** Cota sob o cursor: destacada inteira (linha, chamadas, marcadores e texto). */
    hover?: Id | null;
    /** Verdadeiro quando o chamador é uma vista de corte/elevação. */
    isSection?: boolean;
    /**
     * Cotas cujo TEXTO não sai (linha, chamadas e marcadores ficam). O canvas ao vivo passa a cota que tem o campo de valor
     * aberto (a caixa editável do overlay desenha o texto por cima); impressão e PDF não passam, então não mudam.
     */
    textoOculto?: ReadonlySet<Id>;
    /** Idioma dos textos gerados (rótulo da região preenchida); ausente = pt. */
    lang?: Lang;
    /** Visibilidade "Chamadas" da vista; `false` omite as chamadas de armadura sem esconder as demais etiquetas. */
    mostrarArmaduraChamadas?: boolean;
    /** Âncoras já resolvidas das chamadas (corte/elevação); ausente = resolve na planta. */
    armaduraAnchors?: ReadonlyMap<Id, Vec2>;
    /** Chave estável do cache de posicionamento das chamadas (ex.: anotações da vista). */
    cacheKey?: object;
}
/**
 * Linhas do texto: as quebras de `\n` e, quando há `width` (mm de papel), a quebra por largura. A largura do caractere
 * é estimada (`CARACTERE_EM` do corpo), a mesma conta da caixa da moldura e da seleção do texto.
 */
export declare function linhasDoTexto(text: string, fontMm: number, widthMm?: number): string[];
/** Bloco do texto em metros: as linhas (quebradas como na tela) e a largura/altura da caixa. */
export interface TextBlockModel {
    lines: string[];
    /** Largura da caixa em metros (a de `width`, ou a estimada pelo maior verso). */
    w: number;
    /** Altura da caixa em metros (todas as linhas). */
    h: number;
}
/** Bloco de um texto em metros: `width` limita a largura e quebra as linhas; `height` é o corpo em mm de papel. */
export declare function textBlockModel(t: Pick<TextNote, 'text' | 'height' | 'width'>, escala: number): TextBlockModel;
/**
 * Ponto da alça de movimento: canto inferior esquerdo da caixa de seleção do texto. Fica fora do bloco (o texto é
 * desenhado por cima do canvas), para o quadradinho não sumir atrás das letras; é o mesmo ponto que `textGripAt` pega.
 */
export declare function alcaDoTextoEm(t: Pick<TextNote, 'at' | 'text' | 'height' | 'width' | 'rotation'>, escala: number): Vec2;
/**
 * Retângulo do bloco (polígono fechado) centrado em `at`, girado por `rotation` graus (o mesmo sentido do texto na
 * planta) e com `folga` em metros em cada lado. É a caixa da moldura, da seleção e do realce sob o cursor.
 */
export declare function blocoEm(at: Vec2, w: number, h: number, rotation: number, folga?: number): Vec2[];
/**
 * Anotações que a vista desenha: as próprias da planta de área (`plan.annotations`) ou, sem elas, as do nível. O perfil
 * da vista filtra o que aparece (a mesma regra de `build.ts`), para o destaque não cercar anotação oculta. `planId` de
 * planta de disciplina (decisão 0060 §5): ela é DONA das suas anotações (ausente = vazio), nunca herda as do nível, e
 * não tem perfil de camadas (é de piso: o que a categoria `annotation` esconde já sai em `noteOps`).
 */
export declare function drawnAnnotations(p: Project, levelId: Id, plan?: AreaPlan, planId?: Id): AreaPlanAnnotations;
export interface NoteOps {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
    /**
     * Regiões preenchidas "atrás do modelo": quem monta a planta desenha estas listas antes do modelo (o corte e a elevação,
     * que têm uma só camada, as somam ao começo das suas).
     */
    atras?: {
        fills: FillOp[];
        strokes: StrokeOp[];
        labels: LabelOp[];
    };
}
/**
 * Itens de cota prontos para o desenho (pontos medidos ou geometria angular + texto formatado com o estilo): o MESMO
 * caminho da planta, da planta de área, do corte e da elevação. A família gravada na cota (`Dimension.familyId`) entra
 * com o seu estilo e com a sua formatação; sem família, vale o estilo global da vista (comportamento antigo).
 */
export declare function dimensionItems(p: Project, levelId: Id, dims: readonly Dimension[], style?: DimensionStyle, lang?: Lang): DimItem[];
/**
 * Anotações do nível no mesmo formato da vista (`AreaPlanAnnotations`): é o fallback da planta de área quando ela ainda
 * não tem anotações próprias. As linhas de separação continuam no nível e não entram neste conjunto.
 */
export declare function annotationsOfLevel(p: Project, levelId: Id): AreaPlanAnnotations;
/**
 * Cotas e textos do nível na planta (decisão 0019). Só desenha com a categoria 'annotation' visível; a espessura é a de
 * corte dela. O texto do valor sai centrado acima da linha de cota, com o tamanho de `DIM_TEXT_MM` em papel.
 *
 * `annotations` (planta de área) substitui as anotações do nível: usa as cotas, textos, linhas/regiões de detalhe e
 * etiquetas de elemento DA VISTA, sem somar as do nível. Sem ele, o comportamento é o de sempre. As linhas de separação
 * de ambiente não são anotação de vista: continuam vindo do nível (com `annotations`, o chamador as desenha).
 */
export declare function noteOps(p: Project, levelId: Id, pt: PlanPaint, look: NoteLook, scale: number, v?: Viewport, annotations?: AreaPlanAnnotations): NoteOps;
/**
 * Alças da cota selecionada (uma só, linear): quadrado no meio da linha (afastamento) e losango no texto, em pixels de
 * tela. Compartilhada pela planta (`annotationHighlightOps`) e pelo corte/elevação (`sectionAnnotationOps`), para que as
 * duas vistas desenhem a mesma alça. Os raios que pegam a alça (`DIM_GRIP_PX`, `DIM_TEXT_GRIP_PX` em tools) são maiores
 * que estes desenhos. Sem cota única linear na seleção, nada é desenhado.
 */
export declare function alcasDaCotaSelecionadaOps(p: Project, levelId: Id, scale: number, look: Pick<NoteLook, 'select' | 'dimStyle' | 'lang'>, selected: ReadonlySet<Id>, annotations: AreaPlanAnnotations, v?: Viewport): NoteOps;
/** O que destacar nas anotações: a seleção (caixa e alça do texto) e o alvo sob o cursor (realce leve). */
export interface NoteTarget {
    selection?: readonly Id[];
    hover?: Id | null;
}
/**
 * Destaque de seleção e hover das anotações (textos e cotas) em camada própria: só a caixa, a alça do texto e o realce
 * leve sob o cursor. O texto e a cota continuam vindo de `noteOps` (a cor de seleção deles sai de lá, quando a geometria
 * é refeita), e aqui nada é redesenhado: a camada de hover pode ser refeita sem tocar na geometria do nível.
 *
 * A alça do texto é o quadradinho de `ALCA_TEXTO_PX` px em `text.at` — o mesmo ponto que o `selectTool` usa para pegar o
 * texto e arrastá-lo. Para cotas, a seleção continua só na cor; o hover cercar o valor com um realce leve.
 */
export declare function annotationHighlightOps(p: Project, levelId: Id, scale: number, look: Pick<NoteLook, 'select' | 'paper' | 'hoverColor' | 'dimStyle' | 'lang'>, target: NoteTarget, annotations?: AreaPlanAnnotations, v?: Viewport): NoteOps;
/**
 * Linhas de separação de ambiente do nível (tracejadas e finas, como o Revit). Usam a cor e a espessura de projeção da
 * categoria 'anotação' e o traço das membranas. Só o nível pedido: a planta de outro nível não as recebe.
 */
export declare function roomSeparatorStrokes(p: Project, levelId: Id, pt: PlanPaint, color: string, selected?: ReadonlySet<Id>, select?: string): StrokeOp[];
