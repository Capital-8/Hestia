import { type Id, type Project } from '@hestia/model';
import type { LabelOp } from './types.ts';
import type { PlanPaint } from './style.ts';
/**
 * Etiqueta com o código do tipo em cada porta e janela do nível (Revit: Tag on Placement). Portas recebem a etiqueta
 * do lado OPOSTO ao da abertura (fora do arco); janelas de fachada, do lado externo da parede. Sem código no tipo,
 * usa o nome. Só devolve rótulos com `settings.showOpeningTags` ligado; a fonte segue a categoria 'anotação'.
 */
export declare function openingTagLabels(p: Project, levelId: Id, paint: PlanPaint, scale: number, hidden?: ReadonlySet<Id>, tagged?: ReadonlySet<Id>): LabelOp[];
