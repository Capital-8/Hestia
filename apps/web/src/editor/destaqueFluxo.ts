import { destaqueDoCircuito, destaqueDoDisjuntor, type Id, type Project } from '@hestia/model';

/*
 * Realce do fluxo selecionado (ficha elet-quadro-fluxo) nas vistas: a partir do estado de sessão (`circuitoDestaque` /
 * `moduloDestaque`), devolve os ids dos elementos do circuito inteiro (pontos, eletrodutos, caixas) e o quadro dono.
 * O módulo/disjuntor em si é realçado no painel do quadro; aqui fica o que a planta e o 3D precisam pintar.
 */
export interface EstadoDestaqueFluxo {
  circuitoDestaque?: Id | null;
  moduloDestaque?: { quadroId: Id; moduloId: Id } | null;
}

export function idsDoDestaqueDeFluxo(
  p: Project,
  estado: EstadoDestaqueFluxo,
): { ids: Id[]; circuitoIds: Id[]; quadroId?: Id } {
  const ids = new Set<Id>();
  const circuitoIds = new Set<Id>();
  let quadroId: Id | undefined;
  if (estado.moduloDestaque?.quadroId && estado.moduloDestaque.moduloId) {
    const d = destaqueDoDisjuntor(p, estado.moduloDestaque.quadroId, estado.moduloDestaque.moduloId);
    for (const id of d.idsElementos) ids.add(id);
    for (const id of d.circuitoIds) circuitoIds.add(id);
    if (d.circuitoIds.length > 0) quadroId = d.quadroId;
  }
  if (estado.circuitoDestaque) {
    const d = destaqueDoCircuito(p, estado.circuitoDestaque);
    for (const id of d.idsElementos) ids.add(id);
    circuitoIds.add(estado.circuitoDestaque);
    if (d.quadroId) quadroId = d.quadroId;
  }
  return { ids: [...ids], circuitoIds: [...circuitoIds], ...(quadroId ? { quadroId } : {}) };
}
