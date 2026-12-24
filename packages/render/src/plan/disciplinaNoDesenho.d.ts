import { type Apresentacao, type Discipline, type GraphicsCategory, type Id, type PlanView, type Project, type ResolvedPlan } from '@hestia/model';
/**
 * Apresentação da disciplina de trabalho por categoria, como a tela a calcula (`apresentacoesPorCategoria`, em
 * `apps/web/src/editor/viewVisibility.ts`). Fica no render porque a prancha, o PDF e o DXF também precisam da mesma
 * regra: sem disciplina (`null`/`'todas'`), nada vira referência e o mapa sai vazio.
 */
export declare function apresentacoesDaDisciplinaNoDesenho(p: Pick<Project, 'disciplineProfiles' | 'categoryDiscipline' | 'disciplines'>, trabalho: Discipline | 'todas' | null, plano?: Pick<PlanView, 'discipline' | 'tones'>): Partial<Record<GraphicsCategory, Apresentacao>>;
/** Tons efetivos de uma disciplina no desenho: ocultos e meio-tom por elemento e apresentação por categoria. */
export interface TonsDaDisciplinaNoDesenho {
    hidden: ReadonlySet<Id>;
    halftone: ReadonlySet<Id>;
    apresentacoes: Partial<Record<GraphicsCategory, Apresentacao>>;
}
/**
 * Mesma regra de `tonsDaPlanta` (tela): o tom é resolvido por elemento (com a disciplina do próprio elemento) e a
 * apresentação por categoria. Elementos `geral` nunca recebem tom. Serve à planta, à planta de área e ao DXF da planta;
 * o corte/elevação usa só `apresentacoesDaDisciplinaNoDesenho`, porque o desenho dele é por categoria.
 */
export declare function tonsDaDisciplinaNoDesenho(p: Pick<Project, 'elements' | 'componentFamilies' | 'disciplineProfiles' | 'categoryDiscipline' | 'disciplines'>, trabalho: Discipline, plano?: Pick<ResolvedPlan, 'discipline' | 'tones'>): TonsDaDisciplinaNoDesenho;
