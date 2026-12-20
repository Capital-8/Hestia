import type { Id, ProjectStore } from '@hestia/model';
import { executar, type ResultadoAcaoInterior } from './quadroInteriorComum.ts';

/*
 * Ações do fluxo dos circuitos do quadro (ficha elet-quadro-fluxo): escolha manual da entrada de eletroduto do
 * circuito. A opção fica no próprio circuito (`entradaQuadroId`, campo aditivo) e grava em um passo de desfazer; a
 * string vazia devolve a escolha automática (pelo lado do destino).
 */
export function definirEntradaDoCircuitoNoQuadro(
  store: ProjectStore,
  circuitoId: Id,
  entradaId: string,
): ResultadoAcaoInterior<{ circuitoId: Id; entradaId: string }> {
  return executar(() => {
    const c = store.project.circuitosEletricos?.[circuitoId];
    if (!c) throw new Error(`Circuito inexistente: ${circuitoId}`);
    const entrada = String(entradaId ?? '').trim();
    store.exec({ type: 'updateCircuitoEletrico', id: circuitoId, patch: { entradaQuadroId: entrada } });
    return { circuitoId, entradaId: entrada };
  });
}
