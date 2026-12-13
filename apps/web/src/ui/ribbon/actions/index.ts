import type { ActionId } from '../model.ts';
import { annotateActions } from './annotate.ts';
import { aparelhosActions } from './aparelhos.ts';
import { collabActions } from './collab.ts';
import { disciplinasActions } from './disciplinas.ts';
import { guiaActions } from './guia.ts';
import { incendioActions } from './incendio.ts';
import type { ActionDef } from './ctx.ts';
import { eletricaActions } from './eletrica.ts';
import { manageActions } from './manage.ts';
import { mepActions } from './mep.ts';
import { scheduleActions } from './schedules.ts';
import { selectionActions } from './selection.ts';
import { sheetActions } from './sheets.ts';
import { structureActions } from './structure.ts';
import { telhadoActions } from './telhado.ts';
import { terrainActions } from './terrain.ts';
import { viewActions } from './view.ts';

/**
 * Composição da faixa por área. Cada arquivo é dono do seu grupo de ids (o tipo `Record<..., ActionDef>` de
 * cada um garante que nenhuma ação some na extração); este índice só junta os grupos.
 */
export const ACTIONS: Record<ActionId, ActionDef> = {
  ...annotateActions,
  ...selectionActions,
  ...viewActions,
  ...sheetActions,
  ...manageActions,
  ...scheduleActions,
  ...structureActions,
  ...terrainActions,
  ...telhadoActions,
  ...collabActions,
  ...aparelhosActions,
  ...eletricaActions,
  ...disciplinasActions,
  ...incendioActions,
  ...guiaActions,
  ...mepActions,
};
