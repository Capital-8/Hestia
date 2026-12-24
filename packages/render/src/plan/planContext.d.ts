import type { ResolvedLevel, ResolvedRamp, ResolvedStair } from '@hestia/engine';
import { type AreaPlanAnnotations, type Id, type Project } from '@hestia/model';
import { type PlanStyle } from './style.ts';
import { type PlanView } from './view.ts';
import type { PlanInput } from './build.ts';
/**
 * Pavimento de baixo como referência apagada (D1–D4): o nível e o que ele tem de desenhar. `on` desliga a referência
 * (opção "mostrar o nível de baixo"); `resolve` é a resolução do nível (o app a guarda em cache).
 */
/**
 * Pavimento de referência da planta: a escolha do usuário, se for um nível abaixo do atual; senão o de baixo, que é o
 * automático. Desligado (`on` falso) ou sem nível abaixo, não há referência. A planta e a captura usam esta função.
 */
export declare function underlayIdOf(p: Project, levelId: Id, on: boolean, choice?: Id | null): Id | null;
export declare function planBelowOf(p: Project, levelId: Id, resolve: (id: Id) => ResolvedLevel, on: boolean, choice?: Id | null): Pick<PlanInput, 'below' | 'belowFloors' | 'belowSlabs' | 'belowRoofs' | 'belowRooms'>;
/** Filtra TODAS as anotações de uma vista (de área ou de disciplina) pelos ids ocultos, inclusive cotas de ponto, nuvens e símbolos. */
export declare function anotacoesSemOcultos(a: AreaPlanAnnotations, hidden: ReadonlySet<Id> | undefined): AreaPlanAnnotations;
/**
 * Projeto do nível sem as anotações ocultas (cotas, textos, linhas/regiões de detalhe, separadores, etiquetas, cotas de
 * ponto, nuvens e símbolos) e sem as marcas de corte ocultas: `noteOps` e as etiquetas leem o nível, não recebem um conjunto de ocultos, então o filtro
 * entra antes do desenho. Sem ocultos, o mesmo projeto (o caminho comum não cria objeto novo).
 */
export declare function semAnotacoesOcultas(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined): Project;
/** Projeto sem os elementos ocultos (o CAD importado é desenhado pelo projeto inteiro, sem receber `hidden`). */
export declare function semElementosOcultos(p: Project, hidden: ReadonlySet<Id> | undefined): Project;
/**
 * Contexto derivado do nível e da vista: o mesmo para a geometria e para a sobreposição. Não depende de pan, de
 * seleção nem do cursor; só do projeto, do nível, do zoom e da planta de cobertura. Por isso a sobreposição pode ser
 * redesenhada sem refazer a geometria (ver `PlanFrame`).
 */
export interface PlanContext {
    style: PlanStyle;
    /** Planta de cobertura (D6). */
    rp: boolean;
    view: PlanView | null;
    /** Planta de forro (decisão 0021): vista para cima. */
    up: boolean;
    /** Geometria do nível que a planta desenha (com o intervalo de vista, ou a padrão). */
    geo: ResolvedLevel;
    /** Ocultos efetivos da vista: intervalo, categoria (em `view`) e Hide in View + temporário (`input.hidden`), sem os revelados. */
    hidden: ReadonlySet<Id> | undefined;
    /** Telhados ocultos pela categoria. */
    roofOff: ReadonlySet<Id> | undefined;
    /** Telhados ocultos para a seleção e o realce (a vista, a categoria ou o Hide in View). */
    roofHidden: ReadonlySet<Id> | undefined;
    /** Escadas do nível que a planta mostra (sem as ocultas pela vista). */
    stairs: ResolvedStair[];
    /** Rampas do nível que a planta mostra (sem as ocultas pela vista). */
    ramps: ResolvedRamp[];
}
/**
 * Planta de disciplina da entrada, ou undefined (planta padrão). Planta de área tem prioridade (a de disciplina é de
 * piso; as duas nunca estão abertas juntas, mas a de área manda se vierem as duas).
 */
export declare const planIdOf: (input: Pick<PlanInput, "areaPlan" | "planId">) => Id | undefined;
/**
 * Vista da planta como a TELA a resolve (decisão 0013): sem as paredes ocultas pelo usuário (as vizinhas fecham a junção
 * e nenhuma silhueta delas sobra) e com o estado das aberturas delas tirado da vista inteira (a esquadria tem
 * visibilidade própria). `hidden` é o oculto do usuário (Hide in View permanente + temporário, já sem os revelados).
 * `planId` segue `planViewOf`: ausente/desconhecido = planta padrão. É o ponto único do DXF da planta de disciplina.
 */
export declare function planViewVisivel(p: Project, levelId: Id, planId: Id | undefined, hidden: ReadonlySet<Id> | undefined): PlanView;
export declare function planContext(input: PlanInput): PlanContext;
