import { type Vec2 } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import { type Dimension, type Id, type SectionAnnotations } from '@hestia/model';
/**
 * Alças e seleção das anotações de cortes e elevações. Trabalha só com o resultado do motor (caixas e polígonos já
 * visíveis) e com as anotações da vista: nada aqui recalcula geometria do modelo.
 *
 * Convenção da vista: `(t, z)`, com `t` ao longo da linha do corte e `z` a cota absoluta. A tela desenha `x = −viewSide·t`,
 * mas as funções deste módulo recebem e devolvem pontos no espaço do `SectionResult` (o mesmo de `pickSection`).
 */
/** Alça de uma abertura: peitoril, topo (verga) ou um dos dois lados (montantes). */
export type SectionHandleKind = 'sill' | 'head' | 'jamb-a' | 'jamb-b';
/** Alça de uma abertura visível no corte/elevação, em `(t, z)`. */
export interface SectionHandle {
    openingId: Id;
    kind: SectionHandleKind;
    /** Ponto da alça: meio do peitoril/topo ou meio de cada montante. */
    at: Vec2;
}
/** Tipo de anotação de seção que pode ser selecionada. */
export type SectionAnnotationKind = 'dimension' | 'text' | 'detailLine' | 'detailRegion' | 'tag';
/** Anotação sob o ponto: o id e o tipo (cota, texto, linha, região ou etiqueta). */
export interface SectionAnnotationPick {
    id: Id;
    kind: SectionAnnotationKind;
}
/**
 * Alças de uma abertura visível: quatro pontos em `(t, z)` — `sill` no meio da base, `head` no meio do topo, `jamb-a`
 * no meio do lado de menor `t` e `jamb-b` no meio do lado de maior `t`. Devolve lista vazia quando a abertura não
 * aparece no resultado (totalmente oculta ou inexistente na vista).
 */
export declare function sectionOpeningHandles(result: SectionResult, openingId: Id): SectionHandle[];
/**
 * Alça mais próxima do ponto dentro da `tolerance` (unidades do desenho: o chamador converte os pixels com
 * `px / zoom`). Sem `openingId`, considera todas as aberturas visíveis; com ele, só aquela. Empate fica com a ordem
 * `sill`, `head`, `jamb-a`, `jamb-b`. Aceita `tolerance` zero (só o ponto exato).
 */
export declare function pickSectionHandle(result: SectionResult, point: Vec2, tolerance: number, openingId?: Id): SectionHandle | null;
/**
 * Pontos medidos de uma cota linear no plano `(t,z)`: `horizontal`/`vertical` prendem `b` no eixo de `a`. As cotas do
 * corte não resolvem `refs` (ver `sectionDimensions` em `annotations.ts`), então vale o `a`/`b` gravado.
 */
export declare function sectionDimensionPoints(d: Dimension): {
    a: Vec2;
    b: Vec2;
};
/**
 * Alça de uma anotação selecionada no corte: `offset` (meio da linha de cota), `text` (ponto do texto do valor) ou
 * `noteText` (alça do texto de anotação). Ela é o único gesto de arraste das anotações da vista.
 */
export interface SectionDimensionGrip {
    id: Id;
    kind: 'offset' | 'text' | 'noteText' | 'elbow';
    at: Vec2;
    /** Pegou pelo corpo (linha de cota/extensões), não pela alça: o clique sem arrasto não altera a cota. */
    body?: true;
}
/**
 * Alça da anotação selecionada sob o ponto. Vale com uma única anotação na seleção. A alça de texto do próprio TextNote
 * fica no canto inferior esquerdo do bloco (o mesmo quadradinho que a planta desenha); a âncora também vale. Nas cotas,
 * o texto tem prioridade sobre o meio da linha (como na planta) e a angular só tem alça de texto.
 */
export declare function pickSectionDimensionGrip(annotations: SectionAnnotations, selected: readonly Id[], point: Vec2, tolerance: number, textTolerance?: number, scale?: number): SectionDimensionGrip | null;
/**
 * Anotação da vista sob o ponto, com a ordem de pintura (de cima para baixo): etiqueta, texto, linha de detalhe,
 * região de detalhe e cota. `tolerance` em unidades do desenho (o chamador converte os pixels com `px / zoom`);
 * `scale` é a escala de papel usada no tamanho do texto e da cota — padrão 100, a mesma escala fixa com que o desenho
 * das anotações de seção é montado (`SECTION_ANNOTATION_SCALE`, em `annotations.ts`).
 *
 * Uma cota angular sem geometria válida (raio zero) é ignorada. Etiquetas e o texto da cota valem pelo ponto de
 * inserção, não pela caixa do valor desenhado.
 */
export declare function pickSectionAnnotation(annotations: SectionAnnotations, point: Vec2, tolerance: number, scale?: number, textTolerance?: number): SectionAnnotationPick | null;
