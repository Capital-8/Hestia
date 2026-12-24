import { hiddenElementIdsOf, type Project, type SheetViewport, type Terrain, type TerrainRegion } from '@hestia/model';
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
const projetosTerrenoPerto = new WeakMap<Project, Project>();

/** Limita um array de coordenadas intercaladas x/y(/z) à caixa dada, preservando z. */
function limitarPontos(vals: readonly number[], passo: number, x0: number, x1: number, y0: number, y1: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + passo <= vals.length; i += passo) {
    if (passo === 2) out.push(Math.max(x0, Math.min(x1, vals[i]!)), Math.max(y0, Math.min(y1, vals[i + 1]!)));
    else out.push(Math.max(x0, Math.min(x1, vals[i]!)), Math.max(y0, Math.min(y1, vals[i + 1]!)), vals[i + 2]!);
  }
  return out;
}

function contornoLimitado(pts: readonly { x: number; y: number }[], x0: number, x1: number, y0: number, y1: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const q of pts) {
    const p = { x: Math.max(x0, Math.min(x1, q.x)), y: Math.max(y0, Math.min(y1, q.y)) };
    const u = out[out.length - 1];
    if (!u || Math.abs(u.x - p.x) > 1e-9 || Math.abs(u.y - p.y) > 1e-9) out.push(p);
  }
  if (out.length > 2) {
    const a = out[0]!, b = out[out.length - 1]!;
    if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) out.pop();
  }
  let area = 0;
  for (let i = 0; i < out.length; i++) {
    const a = out[i]!, b = out[(i + 1) % out.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return out.length >= 3 && Math.abs(area) > 1e-9 ? out : [];
}

/**
 * Para as vistas 3D de prancha, o bloco do terreno fica perto da casa: corta as laterais e o fundo (mantém a frente),
 * com 2 m de folga além da obra. Assim a casa cresce no quadro sem o terreno distante ocupar a cena.
 */
function projetoTerrenoPerto(p: Project): Project {
  const guardado = projetosTerrenoPerto.get(p);
  if (guardado) return guardado;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const terrenos = Object.values(p.elements).filter((e): e is Terrain => e.kind === 'terrain');
  if (terrenos.length === 0) {
    projetosTerrenoPerto.set(p, p);
    return p;
  }
  for (const e of Object.values(p.elements)) {
    const ee = e as unknown as { kind: string; a?: { x: number; y: number }; b?: { x: number; y: number }; boundary?: { x: number; y: number }[]; contorno?: { x: number; y: number }[] };
    if (!['wall', 'floor', 'slab', 'column', 'beam', 'stair', 'railing', 'footing', 'pile'].includes(ee.kind)) continue;
    const pts: { x: number; y: number }[] = [];
    if (ee.a) pts.push(ee.a);
    if (ee.b) pts.push(ee.b);
    if (ee.boundary) pts.push(...ee.boundary);
    if (ee.contorno) pts.push(...ee.contorno);
    for (const q of pts) {
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    projetosTerrenoPerto.set(p, p);
    return p;
  }
  let frente = Infinity;
  for (const t of terrenos) for (let k = 1; k < t.pontos.length; k += 3) frente = Math.min(frente, t.pontos[k]!);
  const x0 = minX - 2, x1 = maxX + 2, y0 = Number.isFinite(frente) ? frente : minY - 2, y1 = maxY + 2;
  const elements: Project['elements'] = { ...p.elements };
  for (const [id, e] of Object.entries(p.elements)) {
    if (e.kind === 'terrain') {
      const t = e as Terrain;
      elements[id] = {
        ...t,
        pontos: limitarPontos(t.pontos, 3, x0, x1, y0, y1),
        curvas: t.curvas.map((c) => ({ ...c, xy: limitarPontos(c.xy, 2, x0, x1, y0, y1) })),
        quebras: t.quebras.map((q) => ({ ...q, xyz: limitarPontos(q.xyz, 3, x0, x1, y0, y1) })),
        ...(t.borda ? { borda: limitarPontos(t.borda, 2, x0, x1, y0, y1) } : {}),
      } as Terrain;
    } else if (e.kind === 'terrainRegion') {
      const r = e as TerrainRegion;
      const contorno = contornoLimitado(r.contorno, x0, x1, y0, y1);
      if (contorno.length >= 3) elements[id] = { ...r, contorno } as TerrainRegion;
      else delete elements[id];
    }
  }
  const q: Project = { ...p, elements };
  projetosTerrenoPerto.set(p, q);
  return q;
}

/** Projeto da vista 3D com o terreno próximo à casa e a ocultação permanente da própria vista (sem tocar no padrão do projeto). */
function projetoDaVista3d(p: Project, vp: SheetViewport): Project {
  if (vp.view.kind !== '3d') return p;
  const base = projetoTerrenoPerto(p);
  if (!vp.view.hidden) return base;
  const chave = JSON.stringify([vp.view.hidden.categories ? [...vp.view.hidden.categories].sort() : null, vp.view.hidden.elements ? [...vp.view.hidden.elements].sort() : null]);
  let porChave = projetosFiltrados.get(base);
  if (!porChave) {
    porChave = new Map();
    projetosFiltrados.set(base, porChave);
  }
  const guardado = porChave.get(chave);
  if (guardado) return guardado;
  const ocultos = new Set(hiddenElementIdsOf(base, vp.view.hidden));
  if (ocultos.size === 0) return base;
  const elements: Project['elements'] = {};
  for (const [id, e] of Object.entries(base.elements)) if (!ocultos.has(id)) elements[id] = e;
  const q: Project = { ...base, elements };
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