/**
 * Ações de conteúdo (docs/ia/PLANO.md §5, frente a3): móveis, tríade estrutural, famílias/componentes, grades, acabamentos
 * e parede cortina.
 *
 * Todas são headless: devolvem `commands` (ou `result`, nas consultas) e o host ensaia, mostra a prévia e aplica o lote
 * atômico. Nenhuma abre diálogo nem escreve no projeto.
 *
 * PEDIDO ao i1: em `apps/web/src/actions/registry.ts`, incluir `contentActions` na criação do registro, ao lado de
 * `projectActions`, `docsActions` e `queryActions`.
 */

import type { ActionDef } from '@hestia/action-api';
import { acabamentoActions } from './acabamentos.ts';
import { criadorActions } from '../criador/index.ts';
import { cortinaActions } from './cortina.ts';
import { estruturaActions } from './estrutura.ts';
import { familiaActions } from './familias.ts';
import { gradeActions } from './grades.ts';
import { movelActions } from './moveis.ts';

export { acabamentoActions } from './acabamentos.ts';
export { cortinaActions } from './cortina.ts';
export { estruturaActions } from './estrutura.ts';
export { familiaActions } from './familias.ts';
export { gradeActions } from './grades.ts';
export { movelActions } from './moveis.ts';

/** Conjunto registrado pelo host para o grupo `content` (mais a consulta `movel.listar`). */
export const contentActions: readonly ActionDef[] = [
  ...movelActions,
  ...estruturaActions,
  ...familiaActions,
  ...gradeActions,
  ...acabamentoActions,
  ...cortinaActions,
  ...criadorActions,
];
