/** Realce da seleção e do cursor na planta: preenchimento e contornos de paredes, vãos e componentes. */
import { union, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { frameOfWall, openingBandRing, openingGeometry, pegadaDoComponente, wallEndCorners, type ResolvedLevel } from '@hestia/engine';
import { isComponent, isOpening, isWall, conjuntoSimbolosAtivo, ID_QUADRO_ELETRICO, type Component, type Id, type Project } from '@hestia/model';
import type { PlanInput } from './build.ts';
import { contornoDaCortina } from './cortina.ts';
import { ALCA_PX, quadradoEm } from './marcadores.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import type { PlanContext } from './planContext.ts';
import type { FillOp, PlanOps } from './types.ts';
import type { PlanView } from './view.ts';

const ringsOf = (m: MultiPolygon): Ring[] => m.flatMap((p) => p);

/**
 * Forma da parede na planta: as camadas cortadas (`cut`) ou, para parede só de contorno, os fragmentos inteiros
 * (`fragment`, sem as aberturas).
 */
export function wallUnion(geo: ResolvedLevel, id: Id, outline = false, p?: Project, cutZ?: number): MultiPolygon {
  const rw = geo.walls[id];
  // Parede cortina não tem camadas: o contorno vem do kernel (`cortina_planta`, detalhe grosso).
  if (!rw) return p ? contornoDaCortina(p, geo.levelId, id, cutZ) : [];
  return outline ? union(...rw.layers.map((l) => l.fragment)) : union(...rw.layers.map((l) => l.cut));
}

export function elementHighlight(p: Project, geo: ResolvedLevel, ids: Id[], color: string, alpha: number, view: PlanView | null): FillOp[] {
  const out: FillOp[] = [];
  for (const id of ids) {
    if (view?.hidden.has(id)) continue;
    const e = p.elements[id];
    if (isWall(e)) {
      // Parede fora da geometria (oculta ou fora do intervalo): nada a destacar.
      const m = wallUnion(geo, id, view?.outlineWalls.has(id) === true, p, view?.cutZ);
      if (m.length > 0) out.push({ polygons: m, color, alpha });
    } else if (isOpening(e) && vaoNaPlanta(p, geo, e.hostId)) {
      const f = frameOfWall(p, e.hostId);
      if (!f) continue;
      const g = openingGeometry(p, e, f);
      out.push({ polygons: [[openingBandRing(g)]], color, alpha });
    }
  }
  return out;
}

/** Vão cuja parede a planta deste nível desenha; o de outro nível não aparece, nem como realce. */
const vaoNaPlanta = (p: Project, geo: ResolvedLevel, hostId: Id): boolean => {
  const host = p.elements[hostId];
  return geo.walls[hostId] !== undefined || (isWall(host) && host.levelId === geo.levelId);
};

/**
 * Contorno do componente selecionado: a pegada. No quadro, a planta mostra o símbolo (tamanho de papel) no lugar da
 * geometria, e a pegada incluiria a porta aberta que não aparece; ali o contorno é o do próprio símbolo.
 */
function contornoDaSelecao(input: PlanInput, c: Component, escala: number): Vec2[][] {
  const p = input.project;
  if (c.familyId === ID_QUADRO_ELETRICO) {
    const simbolo = simbolosDePlanta(p, c, input.theme.select, 'medium', input.theme.bg, escala, conjuntoSimbolosAtivo(p, { planId: input.planId }));
    if (simbolo.substituiGeometria && simbolo.fills.length > 0) return simbolo.fills.flatMap((f) => f.polygons.flat());
  }
  return pegadaDoComponente(p, c).flat();
}

/** Contornos firmes e alças dos selecionados (componentes, vãos e paredes): regra única das duas sobreposições. */
export function contornosDaSelecao(out: PlanOps, input: PlanInput, ctx: PlanContext): void {
  const { project: p, theme, selection } = input;
  const { geo, hidden, view, style } = ctx;
  // A planta de área é de análise/anotação: não desenha alças de mover.
  const alcasDeModelo = input.areaPlan === undefined;
  for (const id of selection) {
    const e = p.elements[id];
    // Componentes: contorno da pegada, como o genérico, um pouco mais grosso que o desenho normal.
    if (isComponent(e) && !hidden?.has(id)) {
      for (const ring of contornoDaSelecao(input, e, style.scale)) out.strokes.push({ pts: ring, closed: true, widthPx: 2, color: theme.select, alpha: 1 });
      continue;
    }
    // Portas e janelas: contorno firme da faixa do vão, para aparecer na planta afastada e em seleção de várias peças.
    if (isOpening(e) && !hidden?.has(id) && vaoNaPlanta(p, geo, e.hostId)) {
      const f = frameOfWall(p, e.hostId);
      if (f) out.strokes.push({ pts: openingBandRing(openingGeometry(p, e, f)), closed: true, widthPx: 2, color: theme.select, alpha: 1 });
      continue;
    }
    if (!isWall(e) || hidden?.has(id)) continue;
    for (const ring of ringsOf(wallUnion(geo, id, view?.outlineWalls.has(id) === true, p, view?.cutZ))) out.strokes.push({ pts: ring, closed: true, widthPx: 2, color: theme.select, alpha: 1 });
    // Alças nas pontas do eixo e nos cantos visíveis (a ponta que se vê): é lá que o arrasto pega a parede.
    if (!alcasDeModelo) continue;
    const corners = wallEndCorners(p, e);
    for (const pt of [e.a, e.b, ...corners.a, ...corners.b] as Vec2[]) {
      const q = quadradoEm(pt, ALCA_PX);
      out.fills.push({ ...q.fill, color: '#ffffff', alpha: 1 });
      out.strokes.push({ ...q.traco, widthPx: 1.6, color: theme.select, alpha: 1 });
    }
  }
}
