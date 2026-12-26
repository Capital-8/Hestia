import { checkStructuralFields } from './camposEstruturais.ts';
import { gridIssue, gridTypeIssue, type Grid, type GridType } from './grid.ts';
import { unitsOf } from './units.ts';
import { viewRangeIssues } from './viewRange.ts';
import {
  finite, gridExists, gridTypeExists, gridTypeOfState, levelExists, missing, newElementId, newIssuedId,
  obj, ownId, requireLevel, stateOf, text, type MepScope, type MepState,
} from './pluginCommandsMepShared.ts';

export const AXES_MEP_COMMANDS: ReadonlySet<string> = new Set([
  'addPile',
  'addGrid', 'updateGrid', 'removeGrid', 'addGridType', 'updateGridType', 'removeGridType',
  'upsertLevel',
]);

function currentGrid(sc: MepScope, st: MepState, id: string): Grid | undefined {
  const local = st.gridData.get(id);
  if (local) return local;
  if (!gridExists(sc, st, id)) return undefined;
  return sc.project.grids?.find((g) => g.id === id);
}

function validateGrid(sc: MepScope, st: MepState, grid: Grid): void {
  if (typeof grid.name !== 'string') throw new Error('Nome da grade inválido.');
  if (!Array.isArray(grid.points)) throw new Error('Os pontos da grade devem ser uma lista.');
  const issue = gridIssue(grid, unitsOf(sc.project));
  if (issue) throw new Error(`Grade inválida: ${issue}`);
  const typeId = text(grid.typeId, 'Id do tipo da grade');
  if (!gridTypeExists(sc, st, typeId)) missing('Tipo de grade', typeId);
}

/** Comandos de estacas, eixos/grade e níveis. */
export function checkAxesMepCommand(sc: MepScope, c: Record<string, unknown>): void {
  const st = stateOf(sc);
  switch (c.type) {
    case 'addPile': {
      const pile = obj(c.pile, 'Estaca');
      newElementId(sc, pile.id);
      requireLevel(sc, st, pile.levelId);
      text(pile.typeId, 'Id do tipo da estaca');
      const comprimento = finite(pile.length, 'Comprimento da estaca');
      if (comprimento <= 0) throw new Error('Comprimento da estaca deve ser maior que zero.');
      checkStructuralFields(pile, `estaca ${String(pile.id)}`);
      return;
    }
    case 'addGrid': {
      const grid = obj(c.grid, 'Grade');
      const id = newIssuedId(sc, grid.id, 'Id da grade');
      if (st.removedGrids.has(id)) throw new Error(`A grade "${id}" foi apagada no lote e não pode ser reutilizada.`);
      if (gridExists(sc, st, id)) throw new Error(`Já existe uma grade com este id: ${id}.`);
      validateGrid(sc, st, grid as unknown as Grid);
      st.grids.add(id);
      st.gridData.set(id, structuredClone(grid as unknown as Grid));
      return;
    }
    case 'updateGrid': {
      const id = text(c.id, 'Id da grade');
      if (!gridExists(sc, st, id)) missing('Grade', id);
      const patch = obj(c.patch, 'Alteração da grade');
      if ('id' in patch || 'order' in patch) throw new Error('O patch não pode alterar "id" nem "order".');
      const old = currentGrid(sc, st, id);
      if (!old) throw new Error(`Grade inexistente: ${id}.`);
      const next = { ...old, ...(patch as Partial<Grid>), id: old.id, order: old.order ?? 0 } as Grid;
      validateGrid(sc, st, next);
      st.gridData.set(id, next);
      return;
    }
    case 'removeGrid': {
      const id = text(c.id, 'Id da grade');
      if (!gridExists(sc, st, id)) missing('Grade', id);
      st.grids.delete(id);
      st.removedGrids.add(id);
      st.gridData.delete(id);
      return;
    }
    case 'addGridType': {
      const gridType = obj(c.gridType, 'Tipo de grade');
      const id = ownId(sc, gridType.id, 'Id do tipo de grade');
      const issue = gridTypeIssue(gridType as unknown as GridType);
      if (issue) throw new Error(`Tipo de grade inválido: ${issue}`);
      if (gridTypeExists(sc, st, id)) throw new Error(`Já existe um tipo de grade com este id: ${id}.`);
      st.gridTypes.set(id, structuredClone(gridType as unknown as GridType));
      st.removedGridTypes.delete(id);
      return;
    }
    case 'updateGridType': {
      const id = ownId(sc, c.id, 'Id do tipo de grade');
      const atual = gridTypeOfState(sc, st, id);
      if (!atual) missing('Tipo de grade', id);
      const patch = obj(c.patch, 'Alteração do tipo de grade');
      if ('id' in patch) throw new Error('O patch não pode alterar "id".');
      const next = { ...atual, ...(patch as Partial<GridType>), id } as GridType;
      const issue = gridTypeIssue(next);
      if (issue) throw new Error(`Tipo de grade inválido: ${issue}`);
      st.gridTypes.set(id, next);
      return;
    }
    case 'removeGridType': {
      const id = ownId(sc, c.id, 'Id do tipo de grade');
      if (!gridTypeOfState(sc, st, id)) missing('Tipo de grade', id);
      st.gridTypes.delete(id);
      st.removedGridTypes.add(id);
      return;
    }
    case 'upsertLevel': {
      const level = obj(c.level, 'Nível');
      const id = text(level.id, 'Id do nível');
      if (levelExists(sc, st, id)) {
        throw new Error(`Editar nível existente não é permitido a plugins (upsertLevel só cria níveis): ${id}.`);
      }
      newIssuedId(sc, id, 'Id do nível');
      finite(level.elevation, 'Elevação do nível');
      if (typeof level.name !== 'string') throw new Error('Nome do nível inválido.');
      const viewRange = obj(level.viewRange, 'Intervalo de vista do nível');
      const issues = viewRangeIssues(viewRange as unknown as Parameters<typeof viewRangeIssues>[0]);
      if (issues.length > 0) throw new Error(`Intervalo de vista do nível inválido: ${issues[0]}`);
      st.levels.add(id);
      return;
    }
  }
}
