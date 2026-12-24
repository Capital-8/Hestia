import { type SectionResult } from '@hestia/engine';
import { type Apresentacao, type GraphicsCategory, type Id, type Project, type SectionView, type Tone } from '@hestia/model';
import type { PlanVisual } from '../plan/style.ts';
import type { Lang } from '../i18n.ts';
import type { PlanDrawList, PlanTheme } from '../plan/types.ts';
import type { Viewport } from '../viewport.ts';
import type { SectionArmadurasOptions } from './armaduras.ts';
export { HACHURA_ARMADA_ALPHA, HACHURA_ARMADA_CLAREAR, HACHURA_ARMADA_LINHA_FATOR, HACHURA_ARMADA_PITCH_FATOR } from './hachuraArmada.ts';
export { buildColumnSectionDrawList } from './columnSection.ts';
export interface SectionInput {
    project: Project;
    section: SectionResult;
    viewport: Viewport;
    theme: PlanTheme;
    dark: boolean;
    showGrid: boolean;
    /** Elementos ocultos nesta vista (Hide in View + temporário). */
    hidden?: ReadonlySet<Id>;
    /** Elementos que o modo Reveal mostra com borda azul. */
    revealed?: ReadonlySet<Id>;
    /** Cotas, textos e detalhes pertencentes à vista de corte/elevação. */
    annotations?: import('@hestia/model').SectionAnnotations;
    /** Cotas cujo texto não sai nesta vista (campo de valor aberto no canvas ao vivo); impressão e PDF não passam. */
    textoCotaOculto?: ReadonlySet<Id>;
    /** Extensões 2D das linhas de nível nesta vista, em `t`. */
    levelExtents?: Record<Id, {
        a: number;
        b: number;
    }>;
    /** Cabeça (quebra e posição do texto) das linhas de nível nesta vista, em metros relativos à ponta da linha. */
    levelHeads?: Record<Id, {
        dx: number;
        dy: number;
    }>;
    /** Seleção e cursor (decisão 0016): realçados por cima do desenho. Sem ele, o desenho é o de sempre. */
    highlight?: {
        selection: Id[];
        hover: Id | null;
        aviso?: Id[];
        ligacao?: {
            componentId: Id;
            ligacaoId: string;
        } | null;
    };
    /** Linhas finas só na tela (decisão 0015): todo traço do modelo sai com 1 px. Padrão desligado; a prancha não passa. */
    thinLines?: boolean;
    /** Tom por categoria da disciplina de trabalho (decisão 0060, adendo 3, decisão 4): `hidden`/`halftone`/`normal`. */
    toneCategories?: Partial<Record<GraphicsCategory, Tone>>;
    /** Apresentação da disciplina de trabalho por categoria (tom, clareamento e opacidade); vence o tom legado. */
    apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
    /** Estilo visual desta lista (ausente = o do projeto). A miniatura da prévia usa `'shaded'` para levar a cor do material. */
    visual?: PlanVisual;
    /** Idioma dos textos do desenho (marca da divisa do lote); ausente = português. */
    lang?: Lang;
    /** Vista de corte/elevação desta lista (dá a linha/plano e o tipo para projetar as armaduras 2D). */
    view?: SectionView;
    /**
     * Armaduras 2D (docs/plugins/22-armaduras-cortes.md): `off`/ausente não muda nada; `sobrepor` acrescenta as barras ao
     * desenho normal; `isolar` esconde o desenho normal e deixa só as barras (com um contorno tênue da silhueta).
     */
    armaduras?: SectionArmadurasOptions;
}
/**
 * Zoom mínimo da hachura do corte/elevação (px/m). Abaixo dele o padrão some, como sempre: antes a decisão era tomada ao
 * montar a lista (e o zoom refazia a geometria); agora vai no `zoomMin` do preenchimento e quem esconde é o shader.
 */
export declare const SECTION_HATCH_ZOOM_MIN = 40;
/**
 * Lista de desenho do corte/elevação: x = distância ao longo da linha, y = cota. Os polígonos já são a parte visível
 * (linha oculta, no motor): aqui só se pinta. Segue a hierarquia de peso do Revit: o que é cortado leva hachura e
 * linha pesada; o que está além aparece mais fino e esmaecido (mais longe, mais claro); vãos são caixilho ou folha
 * opacos. A ordem de pintura é do mais longe ao mais perto, com o corte por último.
 */
export declare function buildSectionDrawList(input: SectionInput): PlanDrawList;
/**
 * Realce por seleção e por cursor (decisão 0016, seção "Seleção em cortes e elevações"). Um item selecionado (ou cujo
 * dono está selecionado) ganha contorno na cor de seleção e preenchimento translúcido (0,25) sobre as partes visíveis.
 * O item sob o cursor, se não estiver selecionado, ganha só um contorno fraco. Vai por último, por cima do desenho.
 * Corte unido: as peças guardam a origem (`parts`), então só a parte do dono selecionado é realçada. Sem `parts` (o
 * motor não separa as origens), vale o item inteiro.
 */
export { sectionBox } from './highlight.ts';
