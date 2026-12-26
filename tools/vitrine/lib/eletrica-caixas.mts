/** Leva as caixas de teto de um modelo já montado para onde a ferramenta de hoje as poria (na laje de concreto). */
import { isComponent, type Component, type Id, type ProjectStore } from '../../../packages/model/src/index.ts';
import { planejarCaixaDeTeto } from '../../../packages/engine/src/index.ts';

export function caixasNaLaje(store: ProjectStore): { movidas: Id[]; semLaje: Id[] } {
  const movidas: Id[] = [];
  const semLaje: Id[] = [];
  const luminarias = Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.caixaId !== undefined);
  for (const l of luminarias) {
    const caixa = store.project.elements[l.caixaId!];
    if (!isComponent(caixa) || caixa.familyId !== 'fam_caixa_octogonal') continue;
    const plano = planejarCaixaDeTeto(store.project, { ...l, caixaId: undefined });
    const nova = plano?.comandos.find((c) => c.type === 'addComponent');
    if (!nova || nova.type !== 'addComponent') continue;
    const { x, y, z, rotation, inclinacao } = nova.component as Component;
    if (!inclinacao) { semLaje.push(caixa.id); continue; }
    store.exec({ type: 'updateComponent', id: caixa.id, patch: { x, y, z, rotation, inclinacao } });
    movidas.push(caixa.id);
  }
  return { movidas, semLaje };
}
