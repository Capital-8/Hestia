import { type DimensionStyle, type Id, type SectionAnnotations } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { type NoteOps } from '../plan/notes.ts';
import { type PlanPaint } from '../plan/style.ts';
import type { SectionInput } from './build.ts';
/**
 * Anotações da vista de corte/elevação (cotas, textos, linhas/regiões de detalhe e etiquetas).
 *
 * A geometria guardada nas anotações está no plano da vista: `x` é a distância `t` ao longo do corte e `y` é a cota `z`
 * (não são coordenadas `(x,y)` da planta). Por isso as anotações da seção NÃO podem cair no desenho da planta: elas só
 * entram aqui, a partir de `SectionInput.annotations`.
 *
 * Todas as medidas de papel (folga da cota, corpo do texto, marcas) usam a escala da vista quando informada em
 * `SectionAnnotationOptions.scale`; a vista de corte ainda não guarda escala própria, então o padrão continua `100`
 * (desenho estável, independente do zoom/pan). As unidades do valor continuam
 * vindo do projeto (por `noteOps`).
 */
export declare const SECTION_ANNOTATION_SCALE = 100;
/** Ops de um símbolo/corpo de detalhamento (preenchimentos, traços e rótulos). */
export interface OpsDetalhamentoSimbolo {
    fills: NoteOps['fills'];
    strokes: NoteOps['strokes'];
    labels: NoteOps['labels'];
}
/** Título de detalhamento: `NOME` sublinhado (1,6× o corpo) + `ESC 1:n` na escala informada. */
export declare function tituloDetalhamentoOps(a: {
    nome: string;
    escala: number;
    at: Vec2;
    cor?: string;
    align?: 'left' | 'center';
}): OpsDetalhamentoSimbolo;
/** Marca de corte no estilo de detalhamento: seta (triângulo) + letra. */
export declare function marcaCorteDetalhamentoOps(a: {
    letra: string;
    at: Vec2;
    escala: number;
    cor?: string;
    direcao?: 1 | -1;
    tamanhoMm?: number;
}): OpsDetalhamentoSimbolo;
/** Indicação de nível no estilo de detalhamento: triângulo + valor. */
export declare function indicacaoNivelDetalhamentoOps(a: {
    valor: string;
    at: Vec2;
    escala: number;
    cor?: string;
    lado?: 'topo' | 'base';
}): OpsDetalhamentoSimbolo;
/** Símbolo de ruptura (zigzag curto) para barras/elementos cortados fora do trecho. */
export declare function simboloRupturaOps(a: {
    at: Vec2;
    escala: number;
    cor?: string;
    direcao?: 'horizontal' | 'vertical';
    tamanhoMm?: number;
}): OpsDetalhamentoSimbolo;
/** A vista tem alguma anotação para desenhar? Sem nenhuma, o desenho do corte fica exatamente o de antes. */
export declare function hasSectionAnnotations(a: SectionAnnotations | undefined): boolean;
/**
 * Ops de desenho das anotações da vista de corte/elevação, reaproveitando `noteOps` da planta. O par `(x,y)` das
 * anotações é interpretado como `(t,z)`: distância ao longo do corte e cota. Só usa `input.annotations` — nunca as
 * cotas/textos/etiquetas do nível — e devolve ops vazias quando não há anotação nenhuma.
 */
/** Opções do desenho das anotações do corte/elevação. */
export interface SectionAnnotationOptions {
    /** Escala de impressão (1:n) da vista; ausente usa `SECTION_ANNOTATION_SCALE`. */
    scale?: number;
    /** Estilo de cotas; ausente usa o do projeto (`dimensionStyleOf(settings)`). */
    style?: DimensionStyle;
    /** Aparência da categoria 'anotação' nos gráficos do corte (visibilidade, cor e pesos); ausente usa o padrão. */
    paint?: PlanPaint;
    /** Cota sob o cursor (ausente usa `input.highlight.hover`). */
    hoverId?: Id | null;
    /** Anotações selecionadas (ausente usa `input.highlight.selection`). */
    selectedIds?: readonly Id[];
    /** Cotas cujo texto não sai (campo de valor aberto no canvas ao vivo); linhas e marcas ficam. */
    textoOculto?: ReadonlySet<Id>;
    /** Visibilidade "Chamadas" da vista; ausente usa os gráficos da seção. */
    mostrarArmaduraChamadas?: boolean;
}
export declare function sectionAnnotationOps(input: SectionInput, opts?: SectionAnnotationOptions): NoteOps;
