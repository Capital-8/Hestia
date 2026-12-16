import { add, closestOnSegment, dist, dot, mul, perp, sub, type Vec2 } from '@hestia/geom';
import {
  formatQuantity,
  insertSectionStep,
  insertSectionVertex,
  removeSectionVertex,
  sectionJogsOf,
  sectionLabelOf,
  sectionPath,
  sectionPathLengthPoints,
  sectionPoints,
  sectionViewIssue,
  SECTION_MIN_LENGTH,
  simplifySectionVertices,
  unitsOf,
  updateSectionJog,
  type Id,
  type Project,
  type SectionJogInfo,
  type SectionView,
} from '@hestia/model';
import type { GripHold } from './selectGrips.ts';
import { langOf, t as translate } from './i18n.ts';
import { lerComprimentoDigitado, pontoPorComprimento } from './desenhoPolilinha.ts';
import type { PreviewItem, ToolEnv } from './types.ts';

/** Alça da linha de corte/elevação: ponta `a`/`b`, vértice intermediário ou salto/degrau. */
export type SectionMarkGrip =
  | { id: Id; kind: 'end'; end: 'a' | 'b'; at: Vec2 }
  | { id: Id; kind: 'vertex'; index: number; at: Vec2 }
  | { id: Id; kind: 'jog'; segment: number; at: Vec2; jog: SectionJogInfo | null; fraction?: number };

/** Alvo de linha/alça de corte para o menu de contexto e o duplo clique. */
export type SectionMarkMenuTarget =
  | { kind: 'vertex'; id: Id; index: number }
  | { kind: 'line'; id: Id; segment: number; at: Vec2 };

/** Vistas selecionadas cuja marca está visível na planta. */
const selectedMarks = (p: Project, ids: readonly Id[]): SectionView[] => p.views.filter((v) => ids.includes(v.id) && v.mark?.visible !== false);

const atFraction = (a: Vec2, b: Vec2, f: number): Vec2 => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });

function candidatesOf(p: Project, v: SectionView): SectionMarkGrip[] {
  const path = sectionPath(p, v);
  const out: SectionMarkGrip[] = [];
  const a = path[0]!, b = path[path.length - 1]!;
  out.push({ id: v.id, kind: 'end', end: 'a', at: a }, { id: v.id, kind: 'end', end: 'b', at: b });
  (v.vertices ?? []).forEach((at, index) => out.push({ id: v.id, kind: 'vertex', index, at: { ...at } }));
  const jogs = sectionJogsOf(a, b, v.vertices);
  for (const jog of jogs) out.push({ id: v.id, kind: 'jog', segment: jog.offsetSegment, at: jog.center, jog });
  // Alças de inserir degrau: nas frações 1/4 e 3/4 de cada trecho fora de um salto existente (o meio continua sendo
  // agarrado para mover a linha inteira, como antes).
  for (let i = 0; i + 1 < path.length; i++) {
    const p0 = path[i]!, p1 = path[i + 1]!;
    if (dist(p0, p1) < 2 * SECTION_MIN_LENGTH) continue;
    if (jogs.some((j) => i >= j.vertexStart && i <= j.vertexStart + 4)) continue;
    out.push(
      { id: v.id, kind: 'jog', segment: i, at: atFraction(p0, p1, 0.25), jog: null, fraction: 0.25 },
      { id: v.id, kind: 'jog', segment: i, at: atFraction(p0, p1, 0.75), jog: null, fraction: 0.75 },
    );
  }
  return out;
}

/** Alça (ponta, vértice ou salto) de uma das vistas `ids` sob o cursor, ou null. */
export function sectionMarkGripAt(p: Project, ids: Id[], at: Vec2, mpp: number): SectionMarkGrip | null {
  const tol = 9 * mpp;
  for (const v of selectedMarks(p, ids)) {
    const candidates = candidatesOf(p, v);
    let best: SectionMarkGrip | null = null;
    let bestD = Infinity;
    for (const c of candidates) {
      const d = dist(c.at, at);
      if (d > tol || d >= bestD) continue;
      // Ponta e vértice ganham empate sobre o salto; a ponta tem a prioridade histórica.
      const prio = c.kind === 'end' ? 0 : c.kind === 'vertex' ? 1 : 2;
      const bestPrio = best === null ? 3 : best.kind === 'end' ? 0 : best.kind === 'vertex' ? 1 : 2;
      if (prio > bestPrio && best !== null) continue;
      best = c;
      bestD = d;
    }
    if (best) return best;
  }
  return null;
}

/** Linha da marca de corte/elevação sob o cursor: trecho e ponto projetado. `ids` ausente considera todas as visíveis. */
export function sectionMarkLineAt(p: Project, ids: Id[] | undefined, at: Vec2, mpp: number): { viewId: Id; segment: number; at: Vec2 } | null {
  const tol = 9 * mpp;
  const views = ids ? selectedMarks(p, ids) : p.views.filter((v) => v.mark?.visible !== false);
  let best: { viewId: Id; segment: number; at: Vec2 } | null = null;
  let bestD = Infinity;
  for (const v of views) {
    const path = sectionPath(p, v);
    for (let i = 0; i + 1 < path.length; i++) {
      const proj = closestOnSegment(at, path[i]!, path[i + 1]!);
      const d = dist(at, proj);
      if (d <= tol && d < bestD) {
        best = { viewId: v.id, segment: i, at: { ...proj } };
        bestD = d;
      }
    }
  }
  return best;
}

/** Alça desenhada: pontas (pontos, como antes) e alças de vértice/salto. */
export function sectionMarkHandlePreview(p: Project, ids: Id[]): PreviewItem[] {
  return selectedMarks(p, ids).flatMap((v) => {
    const path = sectionPath(p, v);
    const out: PreviewItem[] = [
      { kind: 'point', at: path[0]! },
      { kind: 'point', at: path[path.length - 1]! },
    ];
    (v.vertices ?? []).forEach((at) => out.push({ kind: 'sectionHandle', at: { ...at } }));
    for (const c of candidatesOf(p, v)) if (c.kind === 'jog') out.push({ kind: 'sectionHandle', at: c.at });
    return out;
  });
}

/** Um passo de desfazer: grava a geometria da linha (pontas, vértices e referências). */
function commitPath(env: Pick<ToolEnv, 'exec'>, view: SectionView, patch: { a?: Vec2; b?: Vec2; vertices?: Vec2[]; refs?: SectionView['refs'] }): boolean {
  const next: SectionView = {
    ...view,
    ...patch,
    ...(patch.vertices !== undefined ? { vertices: patch.vertices.length > 0 ? patch.vertices : undefined } : {}),
  };
  const issue = sectionViewIssue(next);
  if (issue) {
    return false;
  }
  env.exec({ type: 'updateView', id: view.id, patch: patch.vertices !== undefined ? { ...patch, vertices: patch.vertices.length > 0 ? patch.vertices : undefined } : patch });
  return true;
}

/**
 * Grava só a ponta `end` em `to`, num único comando (um passo de desfazer). Como o `setA`/`setB` do painel de
 * propriedades, a ponta movida perde a associação com a parede (`refs`); a outra ponta, e a associação dela, ficam.
 */
export function moveSectionMarkEnd(env: Pick<ToolEnv, 'exec'>, view: SectionView, end: 'a' | 'b', to: Vec2): void {
  const refs = view.refs ? { ...view.refs, [end]: undefined } : undefined;
  const a = end === 'a' ? to : view.a;
  const b = end === 'b' ? to : view.b;
  const vertices = view.vertices ? simplifySectionVertices(a, b, view.vertices) : undefined;
  env.exec({
    type: 'updateView',
    id: view.id,
    patch: {
      [end]: to,
      refs,
      ...(vertices !== undefined ? { vertices: vertices.length > 0 ? vertices : undefined } : {}),
    },
  });
}

/** Remove o vértice `index` de uma vista (e limpa repetidos/colineares), em um passo de desfazer. */
export function removeSectionMarkVertex(env: ToolEnv, view: SectionView, index: number): boolean {
  const pathNow = sectionPath(env.project(), view);
  const a = pathNow[0]!, b = pathNow[pathNow.length - 1]!;
  const without = removeSectionVertex(view.vertices ?? [], index);
  if (!without) return false;
  const vertices = simplifySectionVertices(a, b, without);
  return commitPath(env, view, { vertices });
}

/** Insere um vértice na linha (projeção no trecho), sem limpar o colinear explicitamente inserido. */
export function insertSectionMarkVertex(env: ToolEnv, view: SectionView, segmentIndex: number, at: Vec2): boolean {
  const pathNow = sectionPath(env.project(), view);
  const a = pathNow[0]!, b = pathNow[pathNow.length - 1]!;
  const vertices = insertSectionVertex(a, b, view.vertices, segmentIndex, at);
  if (!vertices) return false;
  return commitPath(env, view, { vertices });
}

function linePreview(v: SectionView, path: Vec2[], u: ReturnType<typeof unitsOf>): PreviewItem[] {
  const a = path[0]!, b = path[path.length - 1]!;
  const vertices = path.slice(1, -1);
  return [
    { kind: 'sectionLine', a, b, ...(vertices.length > 0 ? { vertices } : {}), dashed: true, label: sectionLabelOf(v), elevation: v.kind === 'elevation' },
    { kind: 'label', at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, text: formatQuantity(u, 'length', sectionPathLengthPoints(path)) },
  ];
}

/** Alça de ponta/vértice/salto da linha de corte/elevação: prévia ao vivo e gravação em um passo ao soltar. */
export function sectionMarkHold(env: ToolEnv, g: SectionMarkGrip): GripHold {
  let point: Vec2 = g.at;
  // Distância digitada grava na hora (um passo); depois disso o arrasto e a soltura não mudam mais nada.
  let done = false;
  const viewOf = (): SectionView | undefined => env.project().views.find((v) => v.id === g.id);
  if (g.kind === 'end') return endHold(env, g, viewOf);
  const commit = (): void => {
    const v = viewOf();
    if (!v) return;
    const pathNow = sectionPath(env.project(), v);
    const a = pathNow[0]!, b = pathNow[pathNow.length - 1]!;
    let ok = false;
    if (g.kind === 'vertex') {
      const vertices = (v.vertices ?? []).map((q) => ({ ...q }));
      if (g.index < 0 || g.index >= vertices.length) return;
      vertices[g.index] = point;
      const simplified = simplifySectionVertices(a, b, vertices);
      ok = commitPath(env, v, { vertices: simplified });
    } else if (g.jog) {
      const next = updateSectionJog(a, b, v.vertices ?? [], g.jog.vertexStart, point);
      if (!next) return;
      const simplified = simplifySectionVertices(a, b, next);
      ok = commitPath(env, v, { vertices: simplified });
    } else {
      const step = insertSectionStep(a, b, v.vertices, g.segment, point, g.fraction);
      if (!step) return;
      const simplified = simplifySectionVertices(step.a, step.b, step.vertices);
      const patch: { a?: Vec2; b?: Vec2; vertices?: Vec2[]; refs?: SectionView['refs'] } = { vertices: simplified };
      if (step.movedA) patch.a = step.a;
      if (step.movedB) patch.b = step.b;
      if ((step.movedA || step.movedB) && v.refs) {
        patch.refs = { ...v.refs, ...(step.movedA ? { a: undefined } : {}), ...(step.movedB ? { b: undefined } : {}) };
      }
      ok = commitPath(env, v, patch);
    }
    if (!ok) {
      env.say(translate(langOf(env), 'tl_msg_section_zero_grip'));
    }
  };
  /** Ponto a `v` da origem da alça, na direção atual: vértice a partir do próprio ponto; salto e degrau só perpendicular. */
  const typedPoint = (v: number): Vec2 | null => {
    if (g.kind === 'vertex') return pontoPorComprimento(g.at, point, v);
    if (g.jog) {
      const j = g.jog;
      const s = dot(sub(point, j.baseStart), j.n) < 0 ? -1 : 1;
      return add(j.baseStart, mul(j.n, s * v));
    }
    const viewNow = viewOf();
    if (!viewNow) return null;
    const pathNow = sectionPath(env.project(), viewNow);
    const p0 = pathNow[g.segment], p1 = pathNow[g.segment + 1];
    if (!p0 || !p1) return null;
    const dseg = sub(p1, p0);
    const l = Math.hypot(dseg.x, dseg.y);
    if (l < 2 * SECTION_MIN_LENGTH) return null;
    const n = perp({ x: dseg.x / l, y: dseg.y / l });
    const off = dot(sub(point, p0), n);
    const s = off < 0 ? -1 : 1;
    return add(point, mul(n, s * v - off));
  };
  return {
    at: g.at,
    keepsFocus: false,
    drag(_p, snap) {
      if (done) return [];
      const v = viewOf();
      if (!v) return [];
      const pathNow = sectionPath(env.project(), v);
      const a = pathNow[0]!, b = pathNow[pathNow.length - 1]!;
      const u = unitsOf(env.project());
      if (g.kind === 'vertex') {
        const vertices = (v.vertices ?? []).map((q) => ({ ...q }));
        if (g.index < 0 || g.index >= vertices.length) return [];
        point = snap({ from: pathNow[g.index]! });
        vertices[g.index] = point;
        return linePreview(v, [a, ...vertices, b], u);
      }
      if (g.jog) {
        point = snap({ from: g.jog.baseStart });
        const vertices = updateSectionJog(a, b, v.vertices ?? [], g.jog.vertexStart, point) ?? [];
        return linePreview(v, [a, ...vertices, b], u);
      }
      point = snap({ from: g.at });
      const step = insertSectionStep(a, b, v.vertices, g.segment, point, g.fraction);
      return step ? linePreview(v, [step.a, ...step.vertices, step.b], u) : [];
    },
    type(text) {
      if (done) return false;
      const d = lerComprimentoDigitado(env, text);
      if (d === null) return false;
      const next = typedPoint(d);
      if (!next) return false;
      point = next;
      done = true;
      commit();
      return true;
    },
    release() {
      if (done || dist(point, g.at) <= 1e-6) return;
      commit();
    },
  };
}

function endHold(
  env: ToolEnv,
  g: Extract<SectionMarkGrip, { kind: 'end' }>,
  viewOf: () => SectionView | undefined,
): GripHold {
  let point: Vec2 = g.at;
  let done = false;
  const commit = (): void => {
    const v = viewOf();
    if (!v) return;
    const pts = sectionPoints(env.project(), v);
    const other = g.end === 'a' ? pts.b : pts.a;
    if (dist(point, other) < SECTION_MIN_LENGTH) {
      env.say(translate(langOf(env), 'tl_msg_section_zero_grip'));
      return;
    }
    const nextA = g.end === 'a' ? point : pts.a;
    const nextB = g.end === 'b' ? point : pts.b;
    const vertices = simplifySectionVertices(nextA, nextB, v.vertices);
    const refs = v.refs ? { ...v.refs, [g.end]: undefined } : undefined;
    if (!commitPath(env, v, { ...(g.end === 'a' ? { a: point } : { b: point }), vertices, refs })) {
      env.say(translate(langOf(env), 'tl_msg_section_zero_grip'));
    }
  };
  return {
    at: g.at,
    keepsFocus: false,
    drag(_p, snap) {
      if (done) return [];
      const v = viewOf();
      if (!v) return [];
      const pts = sectionPoints(env.project(), v);
      const other = g.end === 'a' ? pts.b : pts.a;
      point = snap({ from: other });
      const a = g.end === 'a' ? point : pts.a;
      const b = g.end === 'b' ? point : pts.b;
      const u = unitsOf(env.project());
      const vertices = v.vertices ?? [];
      return [
        { kind: 'sectionLine', a, b, ...(vertices.length > 0 ? { vertices } : {}), dashed: true, label: sectionLabelOf(v), elevation: v.kind === 'elevation' },
        { kind: 'label', at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, text: formatQuantity(u, 'length', dist(a, b)) },
      ];
    },
    type(text) {
      if (done) return false;
      const v = viewOf();
      if (!v) return false;
      const d = lerComprimentoDigitado(env, text);
      if (d === null) return false;
      // Comprimento a partir da outra ponta, na direção atual do cursor (como o comprimento digitado da parede).
      const pts = sectionPoints(env.project(), v);
      point = pontoPorComprimento(g.end === 'a' ? pts.b : pts.a, point, d);
      done = true;
      commit();
      return true;
    },
    release() {
      if (done || dist(point, g.at) <= 1e-6) return;
      commit();
    },
  };
}
