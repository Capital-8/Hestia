import { elementTagText, elementTagValues, type Id, type Project } from '@hestia/model';
export { elementTagText, elementTagValues };
import type { Vec2 } from '@hestia/geom';
import type { LabelOp, StrokeOp } from './types.ts';
import { type PlanPaint } from './style.ts';
/**
 * Etiqueta com o código do tipo em cada parede do nível (G4). A etiqueta vai ao ponto médio do maior trecho livre
 * do eixo, deslocado ao longo da parede para não cair sobre um vão (com folga do tamanho do texto). A fonte segue
 * a categoria 'anotação' (visibilidade e tamanho em mm de papel).
 */
export declare function wallTagLabels(p: Project, levelId: Id, paint: PlanPaint, scale: number, hidden?: ReadonlySet<Id>): LabelOp[];
/** Rótulo de anotação (cota ou texto, decisão 0019): centrado em `at`, na fonte (mm de papel) e na rotação do papel. */
export declare const noteLabel: (at: Vec2, text: string, fontMm: number, escala: number, rotation: number) => LabelOp;
export interface TagOpsLook {
    selection?: readonly Id[];
    hover?: Id | null;
    selectColor?: string;
    /** Cor do papel (fundo opaco do texto das chamadas); ausente usa branco. */
    paper?: string;
    /** Âncoras já resolvidas das chamadas de armadura (corte/elevação); ausente = resolve na planta. */
    armaduraAnchors?: ReadonlyMap<Id, Vec2>;
    /** Visibilidade "Chamadas": `false` não desenha as chamadas de armadura (as demais etiquetas continuam). */
    mostrarArmaduraChamadas?: boolean;
    /** Chave estável para o cache do posicionamento (ex.: o objeto de anotações da vista); ausente = o projeto. */
    cacheKey?: object;
}
/** Etiquetas persistentes da vista: rótulo e líder acompanham a posição do elemento associado, com destaque na seleção. */
export declare function elementTagOps(p: Project, levelId: Id, paint: PlanPaint, scale: number, look?: TagOpsLook): {
    labels: LabelOp[];
    strokes: StrokeOp[];
};
