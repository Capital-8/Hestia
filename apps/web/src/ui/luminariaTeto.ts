import { resolverComponente } from '@hestia/engine';
import { isComponent, zInicialNoNivel, type Id, type Project, type ProjectStore } from '@hestia/model';

/*
 * Aviso "luminária no piso — ajustar ao teto" (ficha W57). Instâncias antigas de luminária de teto foram gravadas em
 * z = 0 e ficam apoiadas no piso, com a luz presa na cúpula. O painel mostra o aviso só para quem ainda está em z = 0
 * (`luminariasNoPiso`): instância que o usuário moveu tem outro z e nunca é tocada. O botão grava o z de teto do nível
 * numa única transação (`ajustarLuminariasAoTeto`).
 */

export interface LuminariaNoPiso {
  id: Id;
  /** z (m) para a peça nascer presa ao forro do nível. */
  z: number;
}

/**
 * Componentes da seleção que são luminária de teto, estão exatamente em z = 0 e têm um z de forro válido (> 0).
 * Puro: não altera o projeto.
 */
export function luminariasNoPiso(p: Project, ids: readonly Id[]): LuminariaNoPiso[] {
  const saida: LuminariaNoPiso[] = [];
  for (const id of ids) {
    const c = p.elements[id];
    if (!isComponent(c) || c.z !== 0) continue;
    const familia = p.componentFamilies?.[c.familyId];
    if (!familia?.montagemTeto) continue;
    const z = zInicialNoNivel(p, familia, c.levelId, resolverComponente(p, c).env);
    if (z !== null && z > 0) saida.push({ id: c.id, z });
  }
  return saida;
}

/**
 * Ajusta ao teto as luminárias da seleção que estão no piso, numa única transação desfazível.
 * Devolve quantas instâncias mudaram (0 = nenhuma, sem passo de histórico).
 */
export function ajustarLuminariasAoTeto(store: ProjectStore, ids: readonly Id[]): number {
  const alvos = luminariasNoPiso(store.project, ids);
  if (alvos.length === 0) return 0;
  store.transaction('mov_undo_luz_teto', () => {
    for (const alvo of alvos) store.exec({ type: 'updateComponent', id: alvo.id, patch: { z: alvo.z } });
  });
  return alvos.length;
}
