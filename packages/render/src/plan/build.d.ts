import { type Vec2 } from '@hestia/geom';
import { type ResolvedFloor, type ResolvedLevel, type ResolvedRoof, type ResolvedRoom, type ResolvedSlab } from '@hestia/engine';
import { type Apresentacao, type AreaPlan, type GraphicsCategory, type Id, type Project } from '@hestia/model';
import type { Inference, PreviewItem } from '@hestia/tools';
import type { Viewport } from '../viewport.ts';
import { type ArmadurasPlantaOptions } from './armadurasPlanta.ts';
import { type PlanDrawList, type PlanOps, type PlanProfile, type PlanTheme } from './types.ts';
import type { Lang } from '../i18n.ts';
export { buildPlanHoverOverlay, buildPlanLiveOverlay, buildPlanOverlay, buildPlanScreenOverlay, buildPlanSelectionOverlay } from './planOverlay.ts';
export { planBelowOf, underlayIdOf } from './planContext.ts';
export interface PlanInput {
    project: Project;
    levelId: Id;
    /**
     * Geometria do nível pelo padrão (sem intervalo de vista). A planta normal não a usa: refaz a geometria do nível com o
     * intervalo de vista (`planViewOf`). Só a planta de cobertura (`roofPlanMode`) a usa, como antes.
     */
    resolved: ResolvedLevel;
    below: ResolvedLevel | null;
    /** Pisos do nível abaixo (referência apagada, D4); sem ele, só as paredes do subpavimento aparecem. */
    belowFloors?: ResolvedFloor[];
    /** Lajes do nível abaixo, apagadas como os pisos (D1/D4); o app preenche, sem ele nada aparece. */
    belowSlabs?: ResolvedSlab[];
    /** Telhados do nível abaixo, apagados como as lajes (D4); sem eles, nada aparece. */
    belowRoofs?: ResolvedRoof[];
    /** Ambientes do nível abaixo, apagados como os pisos (D3); sem eles, nada aparece. */
    belowRooms?: ResolvedRoom[];
    /**
     * Planta de cobertura (D6): telhados do nível opacos (alpha 1) e os de `belowRoofs` também, só o preenchimento;
     * paredes só como contorno fino por cima; sem pisos, lajes ou aberturas; cota da cumeeira sempre visível. O app
     * liga o modo (ex.: uma vista "Cobertura"); sem ele a planta é a de sempre. Não usa o intervalo de vista.
     */
    roofPlanMode?: boolean;
    /** Planta de área: quando presente, o desenho usa o perfil da vista de área. */
    areaPlan?: import('@hestia/model').AreaPlan;
    /**
     * Planta de disciplina (`PlanView` adicional do nível, decisão 0060): estilo, escala, detalhe, vista e anotações são os
     * dela. É planta de PISO (mesmo perfil); ausente, desconhecida ou de outro nível = planta padrão. Ignorado com `areaPlan`.
     */
    planId?: Id;
    /** Perfil de desenho; sem ele, a vista de área usa `areaPlanProfile` e a planta de piso usa `FLOOR_PLAN_PROFILE`. */
    profile?: PlanProfile;
    /** Marcas de corte/elevação nesta vista; `false` esconde só as marcas (a planta continua). Ausente = mostra. */
    sectionMarks?: boolean;
    /** Elementos ocultos nesta vista (Hide in View + temporário). */
    hidden?: ReadonlySet<Id>;
    /**
     * Elementos em meio-tom nesta vista (tom `halftone` da disciplina, decisão 0060 §4.3). Ausente ou vazio = desenho de
     * hoje. Eles saem da geometria normal e voltam como contorno atenuado, por baixo do desenho normal; o oculto vence o tom.
     */
    halftone?: ReadonlySet<Id>;
    /** Elementos que o modo Reveal mostra com borda azul. */
    revealed?: ReadonlySet<Id>;
    /**
     * Apresentação da disciplina de trabalho por categoria (plano de UX de 2026-11-23): tom, clareamento e opacidade.
     * Ausente = o desenho de hoje. As categorias sem aparição explícita ficam normais.
     */
    apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
    /**
     * Guarda-corpo (decisão 0055) tem camada própria na planta: `'sem'` tira os guarda-corpos da geometria do nível (o quadro os desenha à parte,
     * ver `buildPlanGuardaCorpo`, em guardaCorpoCamada.ts); sem o campo, eles saem junto da geometria, como antes (impressão, captura e testes).
     */
    guardaCorpo?: 'sem';
    /** Massas (plano de massa, A.4 regra 10) têm camada própria na planta (`buildPlanMassa`, em massaCamada.ts); `'sem'` tira-as da geometria do nível. */
    massa?: 'sem';
    /** Rótulo em arraste (fantasma) da planta de área: segue o cursor em tempo real. */
    tagGhost?: {
        roomId: Id;
        at: Vec2;
        rotation?: number;
    };
    /** Ambiente cujo rótulo está sendo arrastado: a geometria não o desenha (o fantasma desenha). */
    hideLabelRoomId?: Id;
    /**
     * Projeção da cobertura (decisão 0013 §2): contorno tracejado dos telhados que estão fora do intervalo de vista. Padrão
     * ligado; independe do topo. Não afeta a planta de cobertura.
     */
    showRoofProjection?: boolean;
    viewport: Viewport;
    theme: PlanTheme;
    dark: boolean;
    selection: Id[];
    /** Fluxo selecionado (ficha elet-quadro-fluxo): circuito ou disjuntor destacado em planta. */
    circuitoDestaque?: Id | null;
    moduloDestaque?: {
        quadroId: Id;
        moduloId: Id;
    } | null;
    hover: Id | null;
    /** Parede em conflito (decisão 0044): realçada em amarelo na camada de hover. */
    aviso?: Id | null;
    /** Subelemento da parede cortina selecionada (ADR 0056, fase 2): realçado na camada de seleção. */
    subelemento?: import('@hestia/model').SubelementoCortina | null;
    preview: PreviewItem[];
    inference: Inference | null;
    showGrid: boolean;
    /**
     * Linhas finas só na tela (decisão 0015): todo traço sai com 1 px. Padrão desligado; a composição de pranchas, o PDF e
     * o DXF não passam a opção, então usam os pesos reais. Não lê o modelo: quem chama decide.
     */
    thinLines?: boolean;
    /** Idioma dos textos fixos da planta (nome padrão de ambiente, "SOBE", cabeçalhos e tooltip de captura). Padrão `'pt'`. */
    lang?: Lang;
    /** Prancha/PDF: placas sempre completas, mesmo com a vista da folha em zoom pequeno. */
    placaCompleta?: boolean;
    /** Quadro da vista em metros do modelo (só na lista de papel da prancha): usado para posicionar anotações livres. */
    quadroDoPapel?: {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
    };
    /**
     * Cotas permanentes cujo texto não sai na planta (linhas, chamadas e marcadores ficam). Só o canvas ao vivo passa; a
     * caixa de valor aberta por cima já mostra o texto. Impressão, PDF e captura não passam, então não mudam.
     */
    textoCotaOculto?: ReadonlySet<Id>;
    /**
     * Só a geometria do modelo, sem cotas, textos, eixos, marcas, etiquetas e ambientes: é o que as projeções entre plantas
     * desenham da planta de origem (as anotações ficam lá).
     */
    modelOnly?: boolean;
    /** `'off'` desliga as projeções da própria planta; a planta de origem de uma projeção não encadeia as dela. */
    projections?: 'off';
    /** Plantas de energia/preventivo/emergência não desenham o lote (contorno e textos dos lados). */
    semLote?: boolean;
    /** Mostra o nome dos ambientes mesmo quando a disciplina os põe em meio-tom/oculto (plantas de preventivo e emergência). */
    exibirNomesAmbientes?: boolean;
    /**
     * Armaduras na planta (`off`/ausente = desenho de sempre). `sobrepor` acrescenta as barras ao desenho normal; `isolar`
     * esconde o desenho normal e deixa só as armaduras. Respeita `hidden`/categorias ocultas, escala e o plano de corte.
     */
    armaduras?: ArmadurasPlantaOptions;
}
/**
 * Parte da seleção que a geometria do nível usa: as cotas do nível (decisão 0019), as linhas e regiões de detalhe, as
 * grades de eixos e as marcas de corte e elevação selecionadas mudam de cor (e espessura) com a seleção. A geometria
 * depende só desse subconjunto; o resto é da sobreposição. As linhas e regiões de detalhe ficam aqui porque o desenho
 * delas (com o realce 1,7--) é feito por `notes.ts` na geometria -- sem elas, a seleção não chegava ao desenho (achado A2).
 */
export declare function planGeometrySelection(p: Project, levelId: Id, selection: readonly Id[], areaPlan?: Pick<AreaPlan, 'annotations'>, planId?: Id): Id[];
/**
 * Geometria do nível (decisão 0013, D1--D6): pisos, lajes, ambientes, escadas, paredes, aberturas, telhados, forros,
 * cotas e etiquetas. Não depende de pan, de seleção (exceto as cotas), de cursor, de ferramenta nem da grade. O zoom só
 * entra nas decisões de detalhe (interface entre materiais), registradas em `limiares`; faixas, marcadores e
 * rótulos saem em papel e em pixels, e `resolverZoom` os converte (ver `zoomOps.ts`). A sobreposição fica em `buildPlanOverlay`.
 */
export declare function buildPlanGeometry(input: PlanInput): PlanOps;
/**
 * Lista de desenho completa (geometria, sobreposição e grade), na ordem de desenho de sempre. A planta de tela não a
 * usa: separa as camadas (ver `PlanFrame`). Continua para a plotagem, o modo CPU e os testes.
 */
export declare function buildPlanDrawList(input: PlanInput): PlanDrawList;
/**
 * Lista de desenho da prancha: preenchimentos e traços resolvidos para o zoom da folha, mas rótulos ainda em papel
 * (`papel.fontMm` / `papel.desvio` em mm). Assim a folha converte o deslocamento em mm de papel, e não em pixel de tela
 * (o desvio de dois campos do rótulo de ambiente saía deslocado na prancha/PDF).
 */
export declare function buildPlanDrawListPapel(input: PlanInput): PlanDrawList;
export { elevationFrameBox, levelBox, levelFrameBox, obraFrameBox } from './molduraDoNivel.ts';
