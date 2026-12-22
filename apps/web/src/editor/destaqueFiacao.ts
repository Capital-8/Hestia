import {
  circuitoDoModuloNoQuadro,
  isComponent,
  type Component,
  type Id,
  type Project,
} from '@hestia/model';
import { useUi } from './state.ts';

/*
 * Escolher um disjuntor ou um condutor do quadro (2D ou 3D) destaca só aquele circuito. O destaque é o mesmo estado de
 * sessão do fluxo elétrico (`circuitoDestaque` / `moduloDestaque`); nada é gravado no projeto.
 */

/** Quadro dono do destaque atual, se houver. */
export function quadroDoDestaque(p: Project, moduloDestaque: { quadroId: Id } | null, circuitoId: Id | null): Component | null {
  if (moduloDestaque) {
    const el = p.elements[moduloDestaque.quadroId];
    return el && isComponent(el) ? el : null;
  }
  if (!circuitoId) return null;
  for (const el of Object.values(p.elements)) {
    if (isComponent(el) && (el.modulos ?? []).some((m) => m.circuitoId === circuitoId || (m.circuitosIds ?? []).includes(circuitoId))) return el;
  }
  return null;
}

/** Destaca o circuito (ou o módulo sem circuito); escolher de novo o mesmo desfaz. Sem nada escolhido, limpa. */
export function destacarNoQuadro(quadro: Component, escolha: { moduloId?: Id | null; circuitoId?: Id | null } | null): void {
  const modulos = quadro.modulos ?? [];
  const circuito = escolha?.circuitoId
    ?? (escolha?.moduloId ? circuitoDoModuloNoQuadro(modulos.find((m) => m.id === escolha.moduloId) ?? {}) : undefined)
    ?? null;
  const moduloId = escolha?.moduloId
    ?? (circuito ? modulos.find((m) => m.circuitoId === circuito || (m.circuitosIds ?? []).includes(circuito))?.id : undefined)
    ?? null;
  const atual = useUi.getState();
  const mesmo = atual.circuitoDestaque === circuito && (circuito !== null || atual.moduloDestaque?.moduloId === moduloId);
  if (!moduloId && !circuito) useUi.setState({ moduloDestaque: null, circuitoDestaque: null });
  else if (mesmo) useUi.setState({ moduloDestaque: null, circuitoDestaque: null });
  else useUi.setState({ moduloDestaque: moduloId ? { quadroId: quadro.id, moduloId } : null, circuitoDestaque: circuito });
}
