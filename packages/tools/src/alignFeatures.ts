/* eslint-disable max-lines */
import { arcFromSagitta, arcLocal, arcPointAt, arcTangentAt, closestOnSegment, dist, norm, sub, type SketchDraft, type Vec2 } from '@hestia/geom';
import { ceilingOutline, frameOfWall, normalAt, pointAt, tangentAt, toLocal, type WallFrame } from '@hestia/engine';
import { t as translate, type Lang } from './i18n.ts';
import {
  areaPlanOf, beamsOnLevel, brisePontoLocal, briseResolvido, columnsOnLevel, coreSpan, footingsOnLevel, pilesOnLevel, isBeam, isBrise,
  isCeiling, isColumn, isComponent, isEspalhamento, isFloor, isFooting, isPile, isGuardaCorpo, isPlanta, isRoof, isSlab, isTrepadeira, isWall, levelRoomSeparators, openingsOfWall, openingType,
  planAnnotationsOf, projectGrids, wallsOfPlan, type Id, type Project, type StairCurve,
} from '@hestia/model';
import type { EdgeRef } from './ringEdge.ts';
import { componentCurvesOf, type ComponentPartKey } from './componentEdge.ts';
import { planComponentsInLevel, type PlanComponent } from './componentLevels.ts';
import { distToCurve } from './stairPickLines.ts';
import { railingPolylines } from './railingPick.ts';
import { bordasDeTerreno } from './terrainHandles.ts';
import { bordasDeRegiao } from './terrainRegionHandles.ts';
import { bordasDoLote } from './lotHandles.ts';
import { gridPath } from './gridGeom.ts';
import { buildBeamFeatures, buildColumnFeatures, buildFootingFeatures, buildPileFeatures } from './structuralAlignFeatures.ts';
import { massFeatures } from './massAlinhar.ts';
import type { AlignPrefer } from './types.ts';
import { topFaceFeatures } from './alignTopFeatures.ts';

/** Feições que o Alinhar reconhece sob o cursor. */
export type AlignKind =
  | 'faceParede'
  | 'eixoParede'
  | 'nucleoParede'
  | 'faceSuperior'
  | 'nucleoSuperior'
  | 'extremidadeParede'
  | 'ombreiraAbertura'
  | 'centroAbertura'
  | 'arestaAnel'
  | 'linhaEsboco'
  | 'bordaTerreno'
  | 'bordaRegiao' | 'bordaLote'
  | 'arestaEscada'
  | 'arestaRampa'
  | 'caminhoGuardaCorpo'
  | 'caminhoBrise'
  | 'arestaMassa'
  | 'linhaGrade'
  | 'linhaDetalhe'
  | 'separador'
  | 'eixoPilar'
  | 'facePilar'
  | 'eixoViga'
  | 'faceViga'
  | 'extremidadeViga'
  | 'eixoSapata'
  | 'faceSapata'
  | 'eixoComponente'
  | 'centroPlanta'
  | 'bordaEspalhamento'
  | 'eixoVegetacao';

/** Reta de referência: um ponto e uma direção (unitária). */
export interface AlignLine {
  p: Vec2;
  d: Vec2;
}

/**
 * O que a feição admite no segundo passo. `transladar` move o elemento inteiro na perpendicular; `ponta` estica ou
 * encurta a parede até a referência; `abertura` desliza a abertura na hospedeira; `anel` projeta a aresta (os vértices
 * vizinhos acompanham); `esboco` move a linha do esboço; `nenhum` serve só como referência.
 */
export type AlignMove =
  | { policy: 'transladar'; target: 'parede' | 'escada' | 'rampa' | 'grade' | 'guardaCorpo' | 'brise' | 'pilar' | 'viga' | 'sapata' | 'estaca' | 'massa' | 'terreno' | 'regiao' | 'lote' | 'componente' | 'planta' | 'espalhamento' | 'trepadeira'; id: Id }
  | { policy: 'ponto'; target: 'planta'; id: Id; point: Vec2 }
  | { policy: 'ponta'; wallId: Id; end: 'a' | 'b' }
  | { policy: 'pontaViga'; beamId: Id; end: 'a' | 'b' }
  | { policy: 'abertura'; openingId: Id; hostId: Id; anchor: 'inicio' | 'fim' | 'centro'; width: number }
  | { policy: 'anel'; ref: EdgeRef }
  | { policy: 'esboco'; segId: string }
  | { policy: 'nenhum' };

/** Candidata do Alinhar: a reta, o rótulo, o dono e a política de movimento. */
export interface AlignFeature {
  /** Chave estável entre passadas do mouse (não muda com o ponto do cursor). */
  key: string;
  line: AlignLine;
  kind: AlignKind;
  label: string;
  ownerId: Id;
  move: AlignMove;
  /** Pontas do segmento original, quando a feição é uma aresta/linha (anel, esboço, escada, rampa). */
  seg?: { a: Vec2; b: Vec2 };
  /** Curva lógica completa quando a aresta é um arco (escada/rampa); a prévia desenha o arco inteiro. */
  curve?: StairCurve;
  /** Distância do cursor à feição (m); serve só para ordenar. */
  distance: number;
}

/** Consulta do hover: projeto, nível, cursor, tolerância e a opção "Preferir". */
export interface AlignQuery {
  project: Project;
  levelId: Id;
  at: Vec2;
  metersPerPixel: number;
  prefer?: AlignPrefer;
  hidden?: ReadonlySet<Id>;
  /** Predicado de captura por elemento (oculto não entra; meio-tom entra). Vale no lugar de um conjunto pronto. */
  captura?: (id: Id) => boolean;
  /** Só linhas que servem como referência de cota (grade, detalhe, separador), sem política de movimento. */
  referenceOnly?: boolean;
  /** Planta de área da vista, para enxergar linhas de detalhe/separadores da vista. */
  planId?: Id;
  /** Esboço do perímetro em edição (opcional): as linhas entram como feições alinháveis. */
  draft?: SketchDraft;
  /** Idioma dos rótulos das feições (ausente = português). */
  lang?: Lang;
  /** Oferece as feições da FACE SUPERIOR das paredes (T-D). Ausente = só as da base, como antes. */
  topFaces?: boolean;
  /** Com `topFaces`: em parede cujo topo coincide com a base em planta, a feição única leva o rótulo "Face superior". */
  topLabel?: boolean;
}

const TOL_PX = 8;

const line = (p: Vec2, d: Vec2): AlignLine => ({ p, d: norm(d) });
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const segmentDistance = (at: Vec2, a: Vec2, b: Vec2): number => dist(at, closestOnSegment(at, a, b));
const degenerate = (a: Vec2, b: Vec2): boolean => dist(a, b) < 1e-9;

/** Tolerância lateral das feições de parede: pega o cursor em qualquer ponto da espessura. */
const wallTol = (mpp: number, f: WallFrame): number => Math.max(TOL_PX * mpp, f.thickness / 2 + 2 * mpp);

function feature(
  key: string,
  kind: AlignKind,
  label: string,
  ownerId: Id,
  l: AlignLine,
  move: AlignMove,
  distance: number,
  seg?: { a: Vec2; b: Vec2 },
  curve?: StairCurve,
): AlignFeature {
  return {
    key,
    kind,
    label,
    ownerId,
    line: l,
    move,
    distance,
    ...(seg ? { seg } : {}),
    ...(curve ? { curve } : {}),
  };
}

/** Feições retas de uma parede: face, eixo, face do núcleo e as duas extremidades. */
function wallFeatures(f: WallFrame, at: Vec2, mpp: number, prefer: AlignPrefer): AlignFeature[] {
  const tol = wallTol(mpp, f);
  const local = toLocal(f, at);
  if (local.t < -tol || local.t > f.length + tol) return [];
  const t = clamp(local.t, 0, f.length);
  const candidates: Array<{ key: string; kind: AlignKind; s: number; label: string }> = [];
  const addLine = (key: string, kind: AlignKind, s: number, label: string): void => {
    candidates.push({ key, kind, s, label });
  };
  addLine(`${f.wall.id}:face:hi`, 'faceParede', f.sHi, 'face da parede');
  addLine(`${f.wall.id}:face:lo`, 'faceParede', f.sLo, 'face da parede');
  addLine(`${f.wall.id}:eixo`, 'eixoParede', 0, 'eixo da parede');
  const core = coreSpan(f.type);
  const sCoreA = f.sign * (f.extOffset - core.from);
  const sCoreB = f.sign * (f.extOffset - core.to);
  addLine(`${f.wall.id}:nucleo:a`, 'nucleoParede', sCoreA, 'face do núcleo');
  addLine(`${f.wall.id}:nucleo:b`, 'nucleoParede', sCoreB, 'face do núcleo');

  const measured = candidates.map((c) => {
    const p = pointAt(f, t, c.s);
    const d = tangentAt(f, t);
    const distance = f.arc ? dist(at, p) : Math.abs(local.s - c.s);
    return { ...c, p, d, distance, l: line(p, d) };
  });
  const near = measured.filter((c) => c.distance <= tol);
  const prefKind: AlignKind = prefer === 'eixos' ? 'eixoParede' : prefer === 'nucleo' ? 'nucleoParede' : 'faceParede';
  const pref = near.filter((c) => c.kind === prefKind);
  const kept = pref.length ? pref : near;
  const out = kept.map((c) =>
    feature(c.key, c.kind, c.label, f.wall.id, c.l, { policy: 'transladar', target: 'parede', id: f.wall.id }, c.distance),
  );

  for (const end of ['a', 'b'] as const) {
    const endT = end === 'a' ? 0 : f.length;
    const segA = pointAt(f, endT, f.sLo);
    const segB = pointAt(f, endT, f.sHi);
    const dEnd = segmentDistance(at, segA, segB);
    if (dEnd > tol) continue;
    out.push(
      feature(
        `${f.wall.id}:ponta:${end}`,
        'extremidadeParede',
        'extremidade da parede',
        f.wall.id,
        line(pointAt(f, endT, 0), normalAt(f, endT)),
        { policy: 'ponta', wallId: f.wall.id, end },
        dEnd,
      ),
    );
  }
  return out;
}

/** Ombreiras e centro das aberturas da parede. Clicar em qualquer ponto do vão já oferece as três. */
function openingFeatures(p: Project, f: WallFrame, at: Vec2, mpp: number): AlignFeature[] {
  const tol = wallTol(mpp, f);
  const local = toLocal(f, at);
  const out: AlignFeature[] = [];
  for (const o of openingsOfWall(p, f.wall.id)) {
    const tipo = openingType(p, o);
    const half = tipo.width / 2;
    const inOpening =
      local.t >= o.offset - half - tol &&
      local.t <= o.offset + half + tol &&
      local.s >= f.sLo - tol &&
      local.s <= f.sHi + tol;
    for (const anchor of ['inicio', 'fim', 'centro'] as const) {
      const t = o.offset + (anchor === 'inicio' ? -half : anchor === 'fim' ? half : 0);
      if (t < -tol || t > f.length + tol) continue;
      const segA = pointAt(f, t, f.sLo);
      const segB = pointAt(f, t, f.sHi);
      const d = segmentDistance(at, segA, segB);
      if (!inOpening && d > tol) continue;
      const nome = o.kind === 'door' ? 'porta' : 'janela';
      const label =
        anchor === 'centro' ? `centro da ${nome}` : anchor === 'inicio' ? `ombreira inicial da ${nome}` : `ombreira final da ${nome}`;
      out.push(
        feature(
          `${o.id}:${anchor}`,
          anchor === 'centro' ? 'centroAbertura' : 'ombreiraAbertura',
          label,
          o.id,
          line(pointAt(f, t, 0), normalAt(f, t)),
          { policy: 'abertura', openingId: o.id, hostId: f.wall.id, anchor, width: tipo.width },
          inOpening ? Math.min(d, 0.001) : d,
        ),
      );
    }
  }
  return out;
}

const RING_LABEL_KEY = {
  floor: 'tl_af_floor',
  slab: 'tl_af_slab',
  roof: 'tl_af_roof',
  ceiling: 'tl_af_ceiling',
} as const;

const ringLabel = (kind: string, lang: Lang = 'pt'): string =>
  translate(lang, RING_LABEL_KEY[kind as keyof typeof RING_LABEL_KEY] ?? 'tl_af_floor');

/** Arestas dos anéis de piso, laje, telhado e forro sob o cursor (contorno e furos). */
function ringFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  const tol = TOL_PX * mpp;
  const out: AlignFeature[] = [];
  for (const e of Object.values(p.elements)) {
    if (!(isFloor(e) || isSlab(e) || isRoof(e) || isCeiling(e))) continue;
    if (e.levelId !== levelId || hidden?.has(e.id)) continue;
    const shape = isCeiling(e) ? ceilingOutline(p, e) : e;
    const rings: Array<{ ring: Vec2[]; hole: number | null }> = [
      { ring: shape.boundary, hole: null },
      ...shape.holes.map((h, i) => ({ ring: h, hole: i })),
    ];
    for (const { ring, hole } of rings) {
      const n = ring.length;
      for (let i = 0; i < n; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % n]!;
        if (degenerate(a, b)) continue;
        const d = segmentDistance(at, a, b);
        if (d > tol) continue;
        const nome = ringLabel(e.kind, lang);
        const label = hole === null ? translate(lang, 'tl_msg_af_edge', { type: nome }) : translate(lang, 'tl_msg_af_hole_edge', { type: nome });
        const ref: EdgeRef = { elementId: e.id, hole, index: i };
        out.push(
          feature(
            `${e.id}:${hole}:${i}`,
            'arestaAnel',
            label,
            e.id,
            line(a, sub(b, a)),
            { policy: 'anel', ref },
            d,
            { a, b },
          ),
        );
      }
    }
  }
  return out;
}

/** Campos de curva de cada tipo de componente, na ordem em que entram no pick. */
const partKeysOf = (isLanding: boolean): ComponentPartKey[] =>
  isLanding ? ['boundary'] : ['boundaryLeft', 'boundaryRight', 'risers', 'path'];

/** Rótulo da feição conforme o campo da curva: limites, espelhos, caminhada ou contorno de patamar. */
function componentLabel(c: PlanComponent, key: ComponentPartKey, lang: Lang = 'pt'): string {
  const nome = c.kind === 'stair' ? translate(lang, 'tl_kind_stair') : translate(lang, 'tl_kind_ramp');
  switch (key) {
    case 'boundary':
      return translate(lang, 'tl_msg_af_component_landing');
    case 'boundaryLeft':
    case 'boundaryRight':
      return translate(lang, 'tl_msg_af_component_boundary', { type: nome });
    case 'risers':
      return translate(lang, 'tl_msg_af_component_riser', { type: nome });
    case 'path':
      return translate(lang, 'tl_stt_sub_walk');
  }
}

/**
 * Feições de escada/rampa visíveis no nível, uma por CURVA LÓGICA (limite, espelho, caminhada ou contorno de
 * patamar). Inclui a que nasce no nível, a que chega nele e a que o atravessa, via `planComponentsInLevel`.
 * Arcos entram com a curva inteira em `curve` e a tangente no ponto mais próximo do cursor em `line`.
 */
function componentFeatures(c: PlanComponent, at: Vec2, tol: number, lang: Lang = 'pt'): AlignFeature[] {
  const out: AlignFeature[] = [];
  const kind: AlignKind = c.kind === 'stair' ? 'arestaEscada' : 'arestaRampa';
  const move: AlignMove = { policy: 'transladar', target: c.kind === 'stair' ? 'escada' : 'rampa', id: c.id };
  c.components.forEach((part, partIndex) => {
    for (const key of partKeysOf(part.kind === 'landing')) {
      const curves = componentCurvesOf(part, key);
      if (!curves) continue;
      curves.forEach((curve, index) => {
        if (degenerate(curve.a, curve.b)) return;
        const distance = distToCurve(curve, at);
        if (distance > tol) return;
        const isArc = Math.abs(curve.sag) >= 1e-9;
        let l: AlignLine;
        if (isArc) {
          const arc = arcFromSagitta(curve.a, curve.b, curve.sag);
          if (arc) {
            // Ponto mais próximo no arco: projeta no sistema do arco, limita ao trecho e lê a tangente ali.
            const t = clamp(arcLocal(arc, at).t, 0, arc.length);
            l = line(arcPointAt(arc, t), arcTangentAt(arc, t));
          } else {
            l = line(curve.a, sub(curve.b, curve.a));
          }
        } else {
          l = line(curve.a, sub(curve.b, curve.a));
        }
        const seg = { a: { ...curve.a }, b: { ...curve.b } };
        const whole: StairCurve | undefined = isArc ? { a: seg.a, b: seg.b, sag: curve.sag } : undefined;
        out.push(
          feature(
            `${c.id}:${partIndex}:${key}:${index}`,
            kind,
            componentLabel(c, key, lang),
            c.id,
            l,
            move,
            distance,
            seg,
            whole,
          ),
        );
      });
    }
  });
  return out;
}

/** Arestas de escadas e rampas visíveis no nível (limites, espelhos, caminhada e patamares). */
function stairRampFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  const tol = TOL_PX * mpp;
  const out: AlignFeature[] = [];
  for (const c of planComponentsInLevel(p, levelId)) {
    if (hidden?.has(c.id)) continue;
    out.push(...componentFeatures(c, at, tol, lang));
  }
  return out;
}

/** Linha do eixo local X dos componentes de família no nível: o Alinhar translada a instância na perpendicular. */
function familyComponentFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  const tol = TOL_PX * mpp;
  const out: AlignFeature[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || e.levelId !== levelId || hidden?.has(e.id)) continue;
    const d = { x: Math.cos(e.rotation), y: Math.sin(e.rotation) };
    const a = { x: e.x - d.x * 0.75, y: e.y - d.y * 0.75 };
    const b = { x: e.x + d.x * 0.75, y: e.y + d.y * 0.75 };
    const distance = segmentDistance(at, a, b);
    if (distance > tol) continue;
    out.push(
      feature(
        `${e.id}:eixo`,
        'eixoComponente',
        translate(lang, 'tl_af_component_axis'),
        e.id,
        line(e, d),
        { policy: 'transladar', target: 'componente', id: e.id },
        distance,
        { a, b },
      ),
    );
  }
  return out;
}

/**
 * Caminho do guarda-corpo, segmento a segmento. O manual se move (transladar, como uma parede); o hospedado serve de
 * referência, mas não se move sozinho: ele acompanha a escada ou rampa (ADR 0055 §25).
 */
function railingFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  const tol = TOL_PX * mpp;
  const out: AlignFeature[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isGuardaCorpo(e) || e.levelId !== levelId || hidden?.has(e.id)) continue;
    const manual = e.hospedeiro.tipo === 'manual';
    railingPolylines(p, e).forEach((pl, k) => {
      for (let i = 1; i < pl.length; i++) {
        const a = pl[i - 1]!;
        const b = pl[i]!;
        if (degenerate(a, b)) continue;
        const d = segmentDistance(at, a, b);
        if (d > tol) continue;
        const move: AlignMove = manual ? { policy: 'transladar', target: 'guardaCorpo', id: e.id } : { policy: 'nenhum' };
        out.push(feature(`${e.id}:gc:${k}:${i}`, 'caminhoGuardaCorpo', translate(lang, 'tl_af_railing'), e.id, line(a, sub(b, a)), move, d, { a, b }));
      }
    });
  }
  return out;
}

/** Traçado e face das ripas do brise em planta: translada como parede ou guarda-corpo manual. */
function briseFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  const tol = TOL_PX * mpp;
  const out: AlignFeature[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isBrise(e) || e.levelId !== levelId || hidden?.has(e.id)) continue;
    const r = briseResolvido(p, e);
    const segs: Array<{ tag: string; a: Vec2; b: Vec2 }> = [{ tag: 'eixo', a: e.a, b: e.b }];
    if (Math.abs(r.afastamento) > 1e-6 && r.comprimento > 1e-9) {
      segs.push({ tag: 'painel', a: brisePontoLocal(e, 0, r.afastamento), b: brisePontoLocal(e, r.comprimento, r.afastamento) });
    }
    const move: AlignMove = { policy: 'transladar', target: 'brise', id: e.id };
    for (const s of segs) {
      if (degenerate(s.a, s.b)) continue;
      const d = segmentDistance(at, s.a, s.b);
      if (d > tol) continue;
      out.push(feature(`${e.id}:br:${s.tag}`, 'caminhoBrise', translate(lang, 'tl_af_brise'), e.id, line(s.a, sub(s.b, s.a)), move, d, { a: s.a, b: s.b }));
    }
  }
  return out;
}

/** Linhas do esboço do perímetro em edição (retas; arcos ficam de fora do Alinhar). */
function draftFeatures(draft: SketchDraft | undefined, at: Vec2, mpp: number): AlignFeature[] {
  if (!draft) return [];
  const tol = TOL_PX * mpp;
  const out: AlignFeature[] = [];
  for (const s of draft.segs) {
    if (s.sag || degenerate(s.a, s.b)) continue;
    const d = segmentDistance(at, s.a, s.b);
    if (d > tol) continue;
    out.push(
      feature(
        `esboco:${s.id}`,
        'linhaEsboco',
        'linha do esboço',
        s.id,
        line(s.a, sub(s.b, s.a)),
        { policy: 'esboco', segId: s.id },
        d,
        { a: s.a, b: s.b },
      ),
    );
  }
  return out;
}

/**
 * Todas as feições alinháveis perto do cursor, ordenadas para o primeiro Tab. As paredes oferecem face, eixo e núcleo;
 * a opção "Preferir" decide qual dessas é a inicial (as demais continuam no Tab). Aberturas, extremidades, arestas de
 * anel, linhas do esboço e escadas entram junto, permitindo misturar tipos no mesmo alinhamento.
 */
/** Linhas de referência para cotas: grades, detalhes e separadores. */
function referenceLineFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, planId?: Id): AlignFeature[] {
  const tol = TOL_PX * mpp;
  const out: AlignFeature[] = [];
  for (const g of projectGrids(p)) {
    const path = gridPath(g);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      if (degenerate(a, b)) continue;
      const d = segmentDistance(at, a, b);
      if (d > tol) continue;
      out.push(feature(`${g.id}:grade:${i - 1}`, 'linhaGrade', `grade ${g.name}`, g.id, line(closestOnSegment(at, a, b), sub(b, a)), { policy: 'nenhum' }, d, { a, b }));
    }
  }
  const level = p.levels.find((l) => l.id === levelId);
  const plan = planId ? areaPlanOf(p, planId) : undefined;
  const details = plan ? planAnnotationsOf(plan).detailLines : (level?.detailLines ?? []);
  for (const l of details) {
    const d = segmentDistance(at, l.a, l.b);
    if (d > tol) continue;
    out.push(feature(`${l.id}:detalhe`, 'linhaDetalhe', 'linha de detalhe', l.id, line(closestOnSegment(at, l.a, l.b), sub(l.b, l.a)), { policy: 'nenhum' }, d, { a: l.a, b: l.b }));
  }
  for (const r of levelRoomSeparators(p, levelId)) {
    const d = segmentDistance(at, r.a, r.b);
    if (d > tol) continue;
    out.push(feature(`${r.id}:separador`, 'separador', 'separador de ambiente', r.id, line(closestOnSegment(at, r.a, r.b), sub(r.b, r.a)), { policy: 'nenhum' }, d, { a: r.a, b: r.b }));
  }
  return out;
}

/**
 * Contorno de terreno, região de terreno e lote: a aresta translada o elemento (o terreno leva as regiões, no `applyAlign`; região e lote
 * andam sós). O rótulo reusa "aresta do {type}".
 */
function bordasDoSitio(q: AlignQuery): AlignFeature[] {
  const tol = TOL_PX * q.metersPerPixel; const mk = (id: Id, i: number, nome: string, a: Vec2, b: Vec2, d: number, kind: AlignKind, target: 'terreno' | 'regiao' | 'lote'): AlignFeature =>
    feature(`${id}:borda:${i}`, kind, translate(q.lang ?? 'pt', 'tl_msg_af_edge', { type: nome }), id, line(a, sub(b, a)), { policy: 'transladar', target, id }, d, { a, b });
  return [...bordasDeTerreno(q.project, q.levelId, q.at, tol, q.hidden).map((r) => mk(r.terrenoId, r.i, r.nome, r.a, r.b, r.d, 'bordaTerreno', 'terreno')), ...bordasDeRegiao(q.project, q.levelId, q.at, tol, q.hidden).map((r) => mk(r.regiaoId, r.i, r.nome, r.a, r.b, r.d, 'bordaRegiao', 'regiao')), ...bordasDoLote(q.project, q.levelId, q.at, tol, q.hidden).map((r) => mk(r.loteId, r.i, r.nome, r.a, r.b, r.d, 'bordaLote', 'lote'))];
}

/** Feições de pilares visíveis no nível: eixos e faces. */
export function columnFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  return columnsOnLevel(p, levelId).filter(isColumn).flatMap((c) => buildColumnFeatures(p, c, at, mpp, hidden, lang));
}

/** Feições de vigas visíveis no nível: eixo e faces. */
export function beamFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  return beamsOnLevel(p, levelId).filter(isBeam).flatMap((b) => buildBeamFeatures(p, b, at, mpp, hidden, lang));
}

/** Feições de sapatas visíveis no nível: eixos e faces. */
export function footingFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  return footingsOnLevel(p, levelId).filter(isFooting).flatMap((f) => buildFootingFeatures(p, f, at, mpp, hidden, lang));
}

/** Feições de estacas isoladas visíveis no nível: eixos e faces. */
export function pileFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  return pilesOnLevel(p, levelId).filter(isPile).flatMap((pl) => buildPileFeatures(p, pl, at, mpp, hidden, lang));
}

/**
 * Feições de vegetação (0.3.0): a planta oferece o centro (política de ponto, encosta em qualquer reta de referência);
 * o espalhamento e a trepadeira oferecem os segmentos do traçado/parede (translada como o brise; a trepadeira leva a
 * parede hospedeira junto pelo comando `transform`).
 */
function vegetacaoFeatures(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>, lang: Lang = 'pt'): AlignFeature[] {
  const tol = TOL_PX * mpp;
  const out: AlignFeature[] = [];
  for (const e of Object.values(p.elements)) {
    if (!('levelId' in e) || e.levelId !== levelId || hidden?.has(e.id)) continue;
    if (isPlanta(e)) {
      const d = dist(at, e.at);
      if (d > Math.max(e.copa / 2, tol)) continue;
      out.push(feature(`${e.id}:centro`, 'centroPlanta', translate(lang, 'tl_af_planta'), e.id, line(e.at, { x: 1, y: 0 }), { policy: 'ponto', target: 'planta', id: e.id, point: e.at }, d));
    } else if (isEspalhamento(e)) {
      const segs: Array<[Vec2, Vec2, string]> = [];
      for (let i = 1; i < e.tracado.length; i++) segs.push([e.tracado[i - 1]!, e.tracado[i]!, String(i)]);
      if (e.forma === 'regiao' && e.tracado.length > 2) segs.push([e.tracado[e.tracado.length - 1]!, e.tracado[0]!, 'fim']);
      for (const [a, b, tag] of segs) {
        if (degenerate(a, b)) continue;
        const d = segmentDistance(at, a, b);
        if (d > tol) continue;
        out.push(feature(`${e.id}:veg:${tag}`, 'bordaEspalhamento', translate(lang, 'tl_af_espalhamento'), e.id, line(a, sub(b, a)), { policy: 'transladar', target: 'espalhamento', id: e.id }, d, { a, b }));
      }
    } else if (isTrepadeira(e)) {
      const w = p.elements[e.hostId];
      if (!isWall(w) || degenerate(w.a, w.b)) continue;
      const d = segmentDistance(at, w.a, w.b);
      if (d > tol) continue;
      out.push(feature(`${e.id}:veg`, 'eixoVegetacao', translate(lang, 'tl_af_trepadeira'), e.id, line(w.a, sub(w.b, w.a)), { policy: 'transladar', target: 'trepadeira', id: e.id }, d, { a: w.a, b: w.b }));
    }
  }
  return out;
}

export function alignFeaturesAt(q: AlignQuery): AlignFeature[] {
  // Um predicado de captura vira o conjunto de ocultos uma vez: as funções internas já filtram por conjunto.
  if (q.captura) {
    const captura = q.captura;
    q = { ...q, hidden: new Set<Id>(Object.keys(q.project.elements).filter((id) => !captura(id))) };
  }
  const prefer = q.prefer ?? 'faces';
  const out: AlignFeature[] = [];
  for (const w of wallsOfPlan(q.project, q.levelId)) {
    if (q.hidden?.has(w.id)) continue;
    const frame = frameOfWall(q.project, w.id);
    if (!frame) continue;
    out.push(...wallFeatures(frame, q.at, q.metersPerPixel, prefer));
    out.push(...openingFeatures(q.project, frame, q.at, q.metersPerPixel));
  }
  const top = q.topFaces ? topFaceFeatures(q, prefer, TOL_PX) : null;
  if (top) out.push(...top.features);
  out.push(...ringFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang));
  out.push(...stairRampFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang));
  out.push(...familyComponentFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang));
  out.push(...railingFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang), ...briseFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang), ...bordasDoSitio(q));
  out.push(...columnFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang));
  out.push(...beamFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang));
  out.push(...footingFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang));
  out.push(...pileFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang));
  out.push(...massFeatures(q.project, q.levelId, q.at, q.metersPerPixel, TOL_PX, q.hidden));
  out.push(...vegetacaoFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.hidden, q.lang));
  if (q.referenceOnly) out.push(...referenceLineFeatures(q.project, q.levelId, q.at, q.metersPerPixel, q.planId));
  out.push(...draftFeatures(q.draft, q.at, q.metersPerPixel));
  return out.filter((f) => !top?.drop.has(f.key)).sort((a, b) => a.distance - b.distance);
}
