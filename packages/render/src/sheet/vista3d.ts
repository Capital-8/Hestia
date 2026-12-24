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

/** Enquadra o desenho projetado na janela da vista com folga de 5% por lado (a menor folga possível no lado limitante). */
function enquadrarPartsNaJanela(parts: ViewportParts, vp: SheetViewport): ViewportParts {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const pa of parts.paths) for (const q of pa.pts) {
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
  }
  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return parts;
  const m = 0.05;
  const x0 = vp.at.x + vp.size.w * m;
  const x1 = vp.at.x + vp.size.w * (1 - m);
  const y0 = vp.at.y + vp.size.h * m;
  const y1 = vp.at.y + vp.size.h * (1 - m);
  const k = Math.min((x1 - x0) / (maxX - minX), (y1 - y0) / (maxY - minY));
  if (!(k > 0) || !Number.isFinite(k)) return parts;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const bx = (minX + maxX) / 2;
  const by = (minY + maxY) / 2;
  const map = (q: { x: number; y: number }): { x: number; y: number } => ({ x: cx + (q.x - bx) * k, y: cy + (q.y - by) * k });
  return { ...parts, paths: parts.paths.map((pa) => ({ ...pa, pts: pa.pts.map(map) })) };
}

export function vista3dParts(p: Project, vp: SheetViewport): ViewportParts {
  if (vp.view.kind !== '3d') return emptyParts();
  const q = projetoDaVista3d(p, vp);
  const cena = cenaDe(q);
  if (!cena) return emptyParts();
  const partes = segmentosParaParts(segmentosDeCenaVista3d(cena, q, vp));
  return enquadrarPartsNaJanela(partes, vp);
}