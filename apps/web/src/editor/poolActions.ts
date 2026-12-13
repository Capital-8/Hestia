import type { Id, Pool, ProjectStore } from '@hestia/model';
import { newId, poolTypeOf } from '@hestia/model';

/** Altera campos de uma piscina num único passo de desfazer. */
export function patchPools(store: ProjectStore, ids: Id[], patch: Partial<Pool>, label = 'pro_pool_undo_edit'): void {
  if (ids.length === 0) return;
  store.transaction(label, () => {
    for (const id of ids) store.exec({ type: 'updatePool', id, patch });
  });
}

/** Altera o tipo da piscina em um passo de desfazer (o tipo é compartilhado por todas as instâncias dele). */
export function editPoolType(store: ProjectStore, id: Id, patch: Record<string, unknown>, label = 'pro_pool_undo_type'): void {
  const pool = store.project.elements[id];
  if (!pool || pool.kind !== 'pool') return;
  const type = poolTypeOf(store.project.poolTypes, pool.typeId);
  const next = { ...type, ...patch } as typeof type;
  store.transaction(label, () => store.exec({ type: 'upsertPoolType', poolType: next }));
}

/** Duplica o tipo da piscina com um nome novo e passa a instância para o tipo novo, num passo de desfazer. */
export function duplicatePoolType(store: ProjectStore, id: Id, name: string): Id | null {
  const pool = store.project.elements[id];
  if (!pool || pool.kind !== 'pool') return null;
  const type = poolTypeOf(store.project.poolTypes, pool.typeId);
  const newTypeId = newId('pool');
  store.transaction('pro_pool_undo_duplicate', () => {
    store.exec({ type: 'upsertPoolType', poolType: { ...type, id: newTypeId, name, code: `${type.code}-COP` } });
    store.exec({ type: 'updatePool', id, patch: { typeId: newTypeId } });
  });
  return newTypeId;
}
