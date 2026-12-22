import { sectionLineOf, type Project, type SheetViewSource } from '@hestia/model';
import { extensaoDaObra, prefetchViewportParts } from '@hestia/render';
import { useI18n } from './i18n.ts';

const medidas = new WeakMap<Project, Map<string, { w: number; h: number }>>();

/** Na colocação: a moldura de planta cresce para os marcadores quando ainda cabe na área útil `area`; senão fica `size`. */
export function tamanhoComMarcadores(p: Project, view: SheetViewSource, scale: number, size: { w: number; h: number }, area: { w: number; h: number }): { w: number; h: number } {
  if (view.kind !== 'plan') return size;
  // O arraste pergunta a cada movimento do ponteiro: a medida do desenho é guardada enquanto o projeto não muda.
  const chave = `${view.levelId}|${view.planId ?? ''}|${scale}|${size.w}|${size.h}`;
  let porProjeto = medidas.get(p);
  if (!porProjeto) medidas.set(p, (porProjeto = new Map()));
  let cheio = porProjeto.get(chave);
  if (!cheio) porProjeto.set(chave, (cheio = comMarcadoresInteiros(p, view, scale, size)));
  return cheio.w <= area.w + 1e-6 && cheio.h <= area.h + 1e-6 ? cheio : size;
}

/** Alcance, além da obra e das linhas de corte e elevação, onde ainda se procura desenho de anotação (mm de papel). */
const ALCANCE_MARCADOR_MM = 30;

/**
 * Cresce a moldura da planta para os marcadores de corte e de elevação saírem inteiros: mede o que a vista desenha em
 * volta da obra e das linhas das vistas (o sítio distante não conta).
 */
export function comMarcadoresInteiros(p: Project, view: Extract<SheetViewSource, { kind: 'plan' }>, scale: number, base: { w: number; h: number }): { w: number; h: number } {
  const obra = extensaoDaObra(p, view.levelId);
  const linhas = p.views.filter((v) => v.kind === 'section' || v.kind === 'elevation');
  if (!obra || linhas.length === 0) return base;
  const meio = 2000;
  const parts = prefetchViewportParts(p, { id: 'vp_medida', view, at: { x: 0, y: 0 }, size: { w: meio * 2, h: meio * 2 }, scale, clip: false }, useI18n.getState().lang);
  const k = 1000 / scale;
  const pontos = linhas.flatMap((v) => {
    const l = sectionLineOf(p, v);
    return [l.a, l.b];
  });
  // O desenho é centrado no nível: a obra dá a escala da busca, sem precisar do centro exato.
  const xs = [obra.minX, obra.maxX, ...pontos.map((q) => q.x)];
  const ys = [obra.minY, obra.maxY, ...pontos.map((q) => q.y)];
  const limX = ((Math.max(...xs) - Math.min(...xs)) * k) / 2 + ALCANCE_MARCADOR_MM;
  const limY = ((Math.max(...ys) - Math.min(...ys)) * k) / 2 + ALCANCE_MARCADOR_MM;
  let mx = 0;
  let my = 0;
  const ver = (q: { x: number; y: number }): void => {
    const dx = Math.abs(q.x - meio);
    const dy = Math.abs(q.y - meio);
    if (dx <= limX && dy <= limY) {
      mx = Math.max(mx, dx);
      my = Math.max(my, dy);
    }
  };
  for (const path of parts.paths) path.pts.forEach(ver);
  for (const fill of parts.fills) fill.polygons.forEach((pol) => pol.forEach((anel) => anel.forEach(ver)));
  for (const t of parts.texts) ver(t.at);
  return { w: Math.max(base.w, mx * 2 + 6), h: Math.max(base.h, my * 2 + 6) };
}
