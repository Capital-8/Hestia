import { type Apresentacao, type GraphicsCategory, type Id, type Project, type SubelementoCortina } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { ResolvedLevel } from '@hestia/engine';
import type { Inference, PreviewItem } from '@hestia/tools';
import type { SketchDraft, SketchResult } from '@hestia/geom';
import type { Viewport } from '../viewport.ts';
import type { PlanScene } from './gpuPlan.ts';
import { type SketchSelectionBox } from './sketch.ts';
import type { LabelOp, PlanDrawList, PlanOps, PlanTheme } from './types.ts';
import type { Lang } from '../i18n.ts';
import type { ArmadurasPlantaOptions } from './armadurasPlanta.ts';
/** Esboço do perímetro em edição (só na planta): o rascunho, a validação dele, a linha sob o cursor e a caixa de seleção. */
export interface PlanSketch {
    draft: SketchDraft;
    result: SketchResult;
    hover: string | null;
    /** Caixa da janela de seleção em arraste, desenhada sobre o esboço. */
    box?: SketchSelectionBox | null;
}
/** Estado da planta que o quadro lê: o projeto, o nível, a vista e as opções; `version` é a versão do projeto. */
export interface PlanViewState {
    project: Project;
    version: number;
    levelId: Id;
    v: Viewport;
    theme: PlanTheme;
    dark: boolean;
    gpu: boolean;
    showGrid: boolean;
    /** Pavimento de referência escolhido (null = o de baixo, automático). */
    underlayLevel?: string | null;
    showUnderlay: boolean;
    showRoofProjection: boolean;
    thinLines: boolean;
    selection: Id[];
    /** Fluxo dos circuitos do quadro (ficha elet-quadro-fluxo): circuito/disjuntor destacado. */
    circuitoDestaque?: Id | null;
    moduloDestaque?: {
        quadroId: Id;
        moduloId: Id;
    } | null;
    hover: Id | null;
    /** Parede em conflito (decisão 0044), realçada em amarelo na camada de hover. */
    aviso?: Id | null;
    /** Subelemento da parede cortina selecionada (linha, segmento ou célula), destacado na camada de seleção. */
    subelemento?: SubelementoCortina | null;
    preview: PreviewItem[];
    inference: Inference | null;
    /** Elementos ocultos nesta vista (Hide in View + temporário). */
    hidden?: ReadonlySet<Id>;
    /** Elementos em meio-tom nesta vista (tom `halftone` da disciplina, decisão 0060 §4.3). */
    halftone?: ReadonlySet<Id>;
    /** Elementos que o modo Reveal mostra com borda azul. */
    revealed?: ReadonlySet<Id>;
    /** Apresentação da disciplina de trabalho por categoria (tom, clareamento e opacidade); ausente = desenho de hoje. */
    apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
    /** Resolução do nível (o app a guarda em cache). */
    resolve: (id: Id) => ResolvedLevel;
    /** Esboço do perímetro em edição, desenhado sobre a planta (ausente fora do modo). */
    sketch?: PlanSketch | null;
    /**
     * Planta de cobertura (`roofPlanMode`): a geometria lê o nível resolvido (sem intervalo de vista) e os telhados de todos
     * os níveis abaixo. As chaves incluem o modo, então trocar entre piso e cobertura refaz as camadas.
     */
    roofPlanMode?: boolean;
    /** Planta de área ativa (ausente = planta normal). */
    areaPlan?: import('@hestia/model').AreaPlan;
    /** Planta de disciplina ativa (`PlanView` adicional do nível, decisão 0060); ausente = planta padrão. Ignorada com `areaPlan`. */
    planId?: Id;
    /** Rótulo em arraste (fantasma). */
    tagGhost?: {
        roomId: Id;
        at: Vec2;
        rotation?: number;
    };
    /** Idioma dos textos fixos da planta (repassado ao `PlanInput`). Padrão `'pt'`. */
    lang?: Lang;
    /** Cotas cujo texto some na planta enquanto a caixa de valor delas está aberta (repassado ao `PlanInput`). */
    textoCotaOculto?: ReadonlySet<Id>;
    /** Armaduras na planta (mesmo modo global do 3D/cortes: `off`/`sobrepor`/`isolar`). */
    armaduras?: ArmadurasPlantaOptions;
}
/** Resolução vazia do nível atual: a planta normal não a lê (ver `planFrameUpdateOf`). */
export declare function resolucaoVazia(levelId: Id): ResolvedLevel;
/**
 * Atualização do quadro a partir do estado da planta: as chaves (a geometria só depende do que ela lê; a sobreposição, do
 * que aparece sobre ela) e as funções que refazem cada camada, chamadas só quando a chave muda.
 */
export declare function planFrameUpdateOf(s: PlanViewState): PlanFrameUpdate;
/** O que a cena da planta precisa de uma vez: as chaves dizem quando cada camada muda; as funções a refazem. */
export interface PlanFrameUpdate {
    v: Viewport;
    theme: PlanTheme;
    /** Desenha na cena da GPU. Sem ela (modo CPU) as chaves e as camadas em memória continuam valendo. */
    gpu: boolean;
    showGrid: boolean;
    /** Pavimento de referência escolhido (null = o de baixo, automático). */
    underlayLevel?: string | null;
    /**
     * Chave da geometria do nível: projeto, nível, tema, opções de vista e o que a geometria lê da seleção (só as cotas e as
     * linhas/regiões de detalhe). Pan, zoom, cursor, ferramenta e a maior parte da seleção ficam fora dela. O zoom só refaz a
     * geometria quando passa de um limiar de detalhe (interface entre materiais): ver `PlanOps.limiares` e `assinaturaDeZoom`.
     */
    geometryKey: string;
    /**
     * Chave da camada dos guarda-corpos (própria, para a geometria do nível não ser refeita quando só um guarda-corpo muda): os guarda-corpos do
     * nível, as escadas e rampas hospedeiras, a vista, a visibilidade deles e a prontidão do kernel. Editar paredes não a muda.
     */
    guardaKey?: string;
    /** Chave da camada das massas (própria): as massas do projeto, a vista delas e a prontidão do kernel. Editar paredes não a muda. */
    massaKey?: string;
    /**
     * Chave da sobreposição de seleção: projeto, nível, tema e seleção. Pan, zoom, cursor, prévia e ferramenta ficam fora
     * dela. Hover tem chave própria (`hoverKey`) e a camada viva (cursor, prévia, captura) tem `liveKey`.
     */
    overlayKey: string;
    /** Chave do realce do alvo sob o cursor: seleção + hover (o hover não refaz a sobreposição de seleção). */
    hoverKey?: string;
    /** Chave da camada viva: pré-visualização, inferência/captura e esboço (o cursor não refaz seleção nem hover). */
    liveKey?: string;
    geometry: () => PlanOps;
    guarda?: () => PlanOps;
    massa?: () => PlanOps;
    overlay: () => PlanOps;
    hover?: () => PlanOps;
    live?: () => PlanOps;
}
/** Cena que recebe as camadas (a GPU da planta). */
export type PlanSceneSink = Pick<PlanScene, 'setSlot' | 'setBackground'>;
/** Mesma vista (centro, zoom e tamanho); `null` só é igual a `null`. */
export declare function sameView(a: Viewport | null, b: Viewport | null): boolean;
export declare function sameLabels(a: readonly LabelOp[], b: readonly LabelOp[]): boolean;
/**
 * Quadro da planta: decide, a cada atualização, quais camadas da cena refazer. A geometria do nível só é refeita quando
 * a sua chave muda; a seleção, o hover e a camada viva têm chaves próprias (cursor e prévia não tocam os destaques da
 * seleção), e a grade só é refeita quando o passo (que sai do zoom) ou a área coberta mudam. Pan dentro da área coberta
 * não refaz nenhuma camada: só a câmera (feita por quem chama).
 */
export declare class PlanFrame {
    private readonly scene;
    private geomKey;
    private guardKey;
    private massaKey;
    private guardaLinhas;
    private massaLinhas;
    private ovKey;
    private hovKey;
    private livKey;
    private gridKey;
    private grid;
    private gridOn;
    private geom;
    private guard;
    private ov;
    private hov;
    private liv;
    private bg;
    /** Rótulos da planta (geometria e sobreposições) no zoom corrente. Trocam de referência só quando o conteúdo muda. */
    private labelsValue;
    /** Rótulos sem o zoom aplicado (medidas em papel), na ordem de desenho. */
    private labelsLivres;
    /** Limiares de detalhe da geometria atual e a assinatura do zoom em que ela foi feita. */
    private limiares;
    private assinatura;
    /** Zoom do último quadro e o dos rótulos resolvidos. */
    private zoom;
    private zoomRotulos;
    /** Camadas resolvidas para o zoom (modo CPU e conferência), guardadas por camada e zoom. */
    private resolvidas;
    constructor(scene: PlanSceneSink);
    /** Rótulos atuais. Mesma referência enquanto o conteúdo não muda: quem exibe compara por ela. */
    get labels(): LabelOp[];
    /** Esquece o que está na cena (por exemplo ao sair da vista de corte): o próximo quadro refaz tudo. */
    reset(): void;
    /**
     * Indica se a mudança de câmera `v` pode ser aplicada só movendo a câmera (sem recomputar `planFrameUpdateOf`):
     * geometria já montada, mesmo fundo/grade, mesmo passo de grade, área da grade ainda cobre `v` e nenhum limiar de
     * detalhe de zoom foi cruzado.
     */
    podeApenasMoverCamera(v: Viewport, showGrid: boolean, bg: string, theme: Pick<PlanTheme, 'gridMinor' | 'gridMajor' | 'inkSoft'>): boolean;
    /** Atualiza apenas o zoom dos rótulos já montados (caminho rápido de câmera, sem refazer camadas). */
    atualizarRotulosDoZoom(zoom: number): void;
    update(u: PlanFrameUpdate): void;
    /** Lista de desenho completa (para o modo CPU e para a conferência): mesma ordem de desenho da cena. */
    drawList(theme: PlanTheme): PlanDrawList;
    private setSlot;
}
