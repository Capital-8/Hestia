import { hiddenElementIdsOf, type Project, type SheetViewport } from '@hestia/model';
import { emptyParts, type ViewportParts } from './types.ts';
import { cenaDe, segmentosParaParts } from './vista3d/cena.ts';
import { segmentosDeCenaVista3d } from './vista3d/segmentos.ts';

export { estatisticasVista3d, zerarEstatisticasVista3d, type CenaVetorial, segmentosParaParts, prepararCenaVetorial, liberarCenaVetorial, construirVetoresVista3d } from './vista3d/cena.ts';
export { parametrosDaCameraVista3d } from './vista3d/quadro.ts';
export { segmentosDeCenaVista3d, vista3dPartsDeVetores } from './vista3d/segmentos.ts';

/**
 * Partes da vista 3D para a prancha: caminhos vetoriais em mm de papel, já recortados ao quadro. Sem modelo, devolve
 * vazio (a moldura e a legenda continuam sendo do compositor da prancha).
 */
const projetosFiltrados = new WeakMap<Project, Map<string, Project>>();

/** Projeto da vista 3D com a ocultação permanente da própria vista (sem tocar no padrão do projeto). */
function projetoDaVista3d(p: Project, vp: SheetViewport): Project {
  if (vp.view.kind !== '3d' || !vp.view.hidden) return p;
  const chave = JSON.stringify([vp.view.hidden.categories ? [...vp.view.hidden.categories].sort() : null, vp.view.hidden.elements ? [...vp.view.hidden.elements].sort() : null]);
  let porChave = projetosFiltrados.get(p);
  if (!porChave) {
    porChave = new Map();
    projetosFiltrados.set(p, porChave);
  }
  const guardado = porChave.get(chave);
  if (guardado) return guardado;
  const ocultos = new Set(hiddenElementIdsOf(p, vp.view.hidden));
  if (ocultos.size === 0) return p;
  const elements: Project['elements'] = {};
  for (const [id, e] of Object.entries(p.elements)) if (!ocultos.has(id)) elements[id] = e;
  const q: Project = { ...p, elements };
  porChave.set(chave, q);
  return q;
}

export function vista3dParts(p: Project, vp: SheetViewport): ViewportParts {
  if (vp.view.kind !== '3d') return emptyParts();
  const q = projetoDaVista3d(p, vp);
  const cena = cenaDe(q);
  if (!cena) return emptyParts();
  return segmentosParaParts(segmentosDeCenaVista3d(cena, q, vp));
}