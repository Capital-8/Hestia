import { levelFrames, pointAt } from '@hestia/engine';
import { caixaChamadaMm, ehEstriboPorPapel, elementTagText, elementTagValues, openingTypeById, posicaoDaChaveDoElemento, posicionarChamadasArmadura, projetoDaPlanta, tagFamilyFor, wallType, type ElementTag, type Id, type Project } from '@hestia/model';
export { elementTagText, elementTagValues };
import type { Vec2 } from '@hestia/geom';
import { aberturasDaParede } from './resolucao.ts';
import type { LabelOp, StrokeOp } from './types.ts';
import { espessuraDeProjecao, type PlanPaint } from './style.ts';
import { ancoraDaChamadaArmadura, FONTE_CHAMADA_ARMADURA_MM, liderDaChamadaOps, opsDaFormaDesdobrada, RESERVA_FORMA_ALTURA_MM, RESERVA_FORMA_MM } from '../armaduras/chamadas.ts';

/** Medidas em mm de papel (anotação, decisão 0019). */
const TAG_TEXT_MM = 1.6;
const CHAR_W_MM = 1;
const PAD_MM = 0.9;
/** Deslocamento vertical da etiqueta em mm de papel (positivo sobe). */
const TAG_DY_MM = 1.2;

/** Maior trecho livre de [lo, hi] depois de tirar os intervalos bloqueados. */
function longestFree(lo: number, hi: number, blocked: Array<[number, number]>): [number, number] | null {
  const sorted = [...blocked].sort((x, y) => x[0] - y[0]);
  let best: [number, number] | null = null;
  let cursor = lo;
  const consider = (a: number, b: number): void => {
    if (b - a > 0 && (!best || b - a > best[1] - best[0])) best = [a, b];
  };
  for (const [s, e] of sorted) {
    if (s > cursor) consider(cursor, Math.min(s, hi));
    cursor = Math.max(cursor, e);
  }
  if (hi > cursor) consider(cursor, hi);
  return best;
}

/**
 * Etiqueta com o código do tipo em cada parede do nível (G4). A etiqueta vai ao ponto médio do maior trecho livre
 * do eixo, deslocado ao longo da parede para não cair sobre um vão (com folga do tamanho do texto). A fonte segue
 * a categoria 'anotação' (visibilidade e tamanho em mm de papel).
 */
export function wallTagLabels(p: Project, levelId: Id, paint: PlanPaint, scale: number, hidden?: ReadonlySet<Id>): LabelOp[] {
  const out: LabelOp[] = [];
  if (!paint.visible) return out;
  const mPerMm = scale / 1000;
  const halfPad = PAD_MM * mPerMm;
  const chW = CHAR_W_MM * mPerMm;
  const taggedWalls = new Set((p.levels.find((l) => l.id === levelId)?.tags ?? []).map((tg) => tg.hostId));
  for (const f of levelFrames(projetoDaPlanta(p, levelId), levelId)) {
    if (hidden?.has(f.wall.id) || taggedWalls.has(f.wall.id)) continue;
    const code = wallType(p, f.wall).code;
    if (!code) continue;
    const halfText = (code.length * chW) / 2 + halfPad;
    const blocked = aberturasDaParede(p, f.wall.id).map((o): [number, number] => {
      const half = (openingTypeById(p, o.typeId)?.width ?? 0) / 2;
      return [o.offset - half - halfText, o.offset + half + halfText];
    });
    const span = longestFree(0, f.length, blocked);
    if (!span) continue;
    const t = (span[0] + span[1]) / 2;
    out.push({ at: pointAt(f, t, f.sMid), text: code, auto: true, papel: { escala: scale, fontMm: TAG_TEXT_MM, desvio: { mm: TAG_DY_MM, uy: -1 } } });
  }
  return out;
}

/** Rótulo de anotação (cota ou texto, decisão 0019): centrado em `at`, na fonte (mm de papel) e na rotação do papel. */
export const noteLabel = (at: Vec2, text: string, fontMm: number, escala: number, rotation: number): LabelOp => ({ at, text, rotation, center: true, papel: { escala, fontMm } });

function tagAnchor(p: Project, tag: ElementTag): Vec2 | null {
  const e = p.elements[tag.hostId];
  if (!e) return null;
  if (e.kind === 'wall') {
    if (Math.abs(e.sag) > 1e-4) {
      const f = levelFrames(p, e.levelId).find((x) => x.wall.id === e.id);
      if (f) return pointAt(f, f.length / 2, f.sMid);
    }
    return { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
  }
  if (e.kind === 'door' || e.kind === 'window') {
    const host = p.elements[e.hostId];
    if (host?.kind === 'wall') {
      const f = levelFrames(p, host.levelId).find((x) => x.wall.id === host.id);
      if (f) return pointAt(f, e.offset, f.sMid);
    }
  }
  if (e.kind === 'room') return e.point;
  // Componente MEP (tomada, interruptor, luminária, quadro, caixa, tubo): a etiqueta nasce no ponto de inserção.
  if (e.kind === 'component') return { x: e.x, y: e.y };
  if ('boundary' in e && (e.boundary?.length ?? 0) > 0 && e.boundary) return { x: e.boundary.reduce((s, q) => s + q.x, 0) / e.boundary.length, y: e.boundary.reduce((s, q) => s + q.y, 0) / e.boundary.length };
  return null;
}

export interface TagOpsLook {
  selection?: readonly Id[];
  hover?: Id | null;
  selectColor?: string;
  /** Cor do papel (fundo opaco do texto das chamadas); ausente usa branco. */
  paper?: string;
  /** Âncoras já resolvidas das chamadas de armadura (corte/elevação); ausente = resolve na planta. */
  armaduraAnchors?: ReadonlyMap<Id, Vec2>;
  /** Visibilidade "Chamadas": `false` não desenha as chamadas de armadura (as demais etiquetas continuam). */
  mostrarArmaduraChamadas?: boolean;
  /** Chave estável para o cache do posicionamento (ex.: o objeto de anotações da vista); ausente = o projeto. */
  cacheKey?: object;
}

interface LayoutCacheArmadura {
  sig: string;
  posicoes: Map<Id, Vec2>;
}
const cacheLayoutArmadura = new WeakMap<object, LayoutCacheArmadura>();

/** Etiquetas persistentes da vista: rótulo e líder acompanham a posição do elemento associado, com destaque na seleção. */
export function elementTagOps(
  p: Project,
  levelId: Id,
  paint: PlanPaint,
  scale: number,
  look: TagOpsLook = {},
): { labels: LabelOp[]; strokes: StrokeOp[] } {
  const labels: LabelOp[] = [];
  const strokes: StrokeOp[] = [];
  if (!paint.visible) return { labels, strokes };
  const baseColor = paint.color ?? '#16181c';
  const selectColor = look.selectColor ?? '#2563eb';
  const selected = new Set(look.selection ?? []);
  const mPerMm = scale / 1000;
  const elbowMax = 3.5 * mPerMm;
  interface ChamadaArmadura {
    tag: ElementTag;
    text: string;
    anchor: Vec2 | null;
    isSel: boolean;
    isHover: boolean;
    color: string;
  }
  const chamadasArmadura: ChamadaArmadura[] = [];
  for (const tag of p.levels.find((l) => l.id === levelId)?.tags ?? []) {
    if (tag.armadura && look.mostrarArmaduraChamadas === false) continue;
    const text = elementTagText(p, tag);
    if (!text) continue;
    const isSel = selected.has(tag.id);
    const isHover = !isSel && look.hover === tag.id;
    const color = isSel || isHover ? selectColor : baseColor;
    if (tag.armadura) {
      const anchor = look.armaduraAnchors?.get(tag.id) ?? ancoraDaChamadaArmadura(p, tag);
      chamadasArmadura.push({ tag, text, anchor, isSel, isHover, color });
      continue;
    }
    const anchor = tagAnchor(p, tag);
    const family = tagFamilyFor(p.settings, tag);
    if (tag.leader && anchor) {
      const dx = tag.at.x - anchor.x;
      const elbow = Math.min(elbowMax, Math.abs(dx) * 0.45);
      const pts = elbow > 0.04
        ? [anchor, { x: tag.at.x - Math.sign(dx) * elbow, y: tag.at.y }, tag.at]
        : [anchor, tag.at];
      strokes.push({ pts, closed: false, ...espessuraDeProjecao(paint), color, alpha: 1 });
    }
    if (isSel || isHover) {
      const hw = Math.max(family.textMm * 1.6, (text.length * family.textMm * 0.65) / 2 + 1.8) * mPerMm;
      const hh = Math.max(family.textMm * 1.05, family.textMm * 0.72 + 1.2) * mPerMm;
      const vert = tag.orientation === 'vertical';
      const rx = vert ? hh : hw;
      const ry = vert ? hw : hh;
      strokes.push({
        pts: [
          { x: tag.at.x - rx, y: tag.at.y - ry },
          { x: tag.at.x + rx, y: tag.at.y - ry },
          { x: tag.at.x + rx, y: tag.at.y + ry },
          { x: tag.at.x - rx, y: tag.at.y + ry },
        ],
        closed: true,
        widthPx: isSel ? 2.2 : 1.2,
        color: selectColor,
        alpha: isSel ? 1 : 0.65,
        dash: isSel ? undefined : [4, 3],
      });
    }
    const label = noteLabel(tag.at, text, family.textMm, scale, tag.orientation === 'vertical' ? 90 : 0);
    const styled = isSel || isHover ? { ...label, color: selectColor, selected: isSel } : label;
    labels.push(family.shape === 'none' ? styled : { ...styled, align: 'center', badge: { shape: family.shape, fill: family.fill === true } });
  }
  // Chamadas de armadura: agrupa textos iguais num só rótulo com várias pontas, posiciona com anti-colisão e reserva
  // da forma ao lado, desenha fundo opaco atrás do texto, líder ortogonal que termina na borda e a forma real.
  if (chamadasArmadura.length > 0) {
    interface GrupoArmadura {
      id: Id;
      text: string;
      rep: ChamadaArmadura;
      membros: ChamadaArmadura[];
      isSel: boolean;
      isHover: boolean;
      color: string;
      ancora: Vec2;
      atual: Vec2;
      fixa: boolean;
    }
    const grupos: GrupoArmadura[] = [];
    const porTexto = new Map<string, GrupoArmadura>();
    chamadasArmadura.forEach((c, i) => {
      const manual = c.tag.armadura?.manual === true;
      if (!manual) {
        const existente = porTexto.get(c.text);
        if (existente) {
          existente.membros.push(c);
          existente.isSel = existente.isSel || c.isSel;
          existente.isHover = existente.isHover || c.isHover;
          if (existente.isSel || existente.isHover) existente.color = selectColor;
          return;
        }
      }
      const grupo: GrupoArmadura = {
        id: manual ? `m:${c.tag.id}` : `t:${c.text}`,
        text: c.text,
        rep: c,
        membros: [c],
        isSel: c.isSel,
        isHover: c.isHover,
        color: c.color,
        ancora: c.anchor ?? c.tag.at,
        atual: c.tag.at,
        fixa: manual,
      };
      grupos.push(grupo);
      if (!manual) porTexto.set(c.text, grupo);
      void i;
    });
    const entradas = grupos.map((g) => ({
      id: g.id,
      ancora: g.ancora,
      texto: g.text,
      ...(g.fixa ? { fixa: true } : {}),
      atual: g.atual,
    }));
    const cacheObj = look.cacheKey ?? p;
    const sig = `${scale}|${FONTE_CHAMADA_ARMADURA_MM}|${grupos
      .map((g) => `${g.id}:${g.atual.x.toFixed(4)},${g.atual.y.toFixed(4)}:${g.ancora.x.toFixed(4)},${g.ancora.y.toFixed(4)}:${g.fixa ? 1 : 0}:${g.text}`) // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
      .join(';')}`;
    let posicoes: Map<Id, Vec2>;
    const cache = cacheLayoutArmadura.get(cacheObj);
    if (cache && cache.sig === sig) {
      posicoes = cache.posicoes;
    } else {
      posicoes = posicionarChamadasArmadura(entradas, {
        escala: scale,
        fontMm: FONTE_CHAMADA_ARMADURA_MM,
        formaExtraMm: RESERVA_FORMA_MM,
        formaExtraAlturaMm: RESERVA_FORMA_ALTURA_MM,
      });
      cacheLayoutArmadura.set(cacheObj, { sig, posicoes });
    }
    const paper = look.paper ?? '#ffffff';
    const caixas: Array<{ x: number; y: number; hw: number; hh: number }> = [];
    const dados = grupos.map((g) => {
      const at = posicoes.get(g.id) ?? g.atual;
      const box = caixaChamadaMm(g.text, FONTE_CHAMADA_ARMADURA_MM);
      const hw = (box.w / 2) * mPerMm;
      const hh = (box.h / 2) * mPerMm;
      caixas.push({ x: at.x, y: at.y, hw, hh });
      return { g, at, hw, hh };
    });
    dados.forEach(({ g, at, hw, hh }, idx) => {
      const { rep, text, color, isSel, isHover } = g;
      // Fundo opaco atrás do texto: nada do desenho passa por cima da chamada.
      const pad = 0.35 * mPerMm;
      const x0 = at.x - hw - pad, x1 = at.x + hw + pad;
      const y0 = at.y - hh - pad, y1 = at.y + hh + pad;
      labels.push({
        at,
        text: '',
        maskBoundary: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
        maskColor: paper,
      });
      const outros = caixas.filter((_, j) => j !== idx);
      for (const m of g.membros) {
        if (m.anchor) {
          strokes.push(...liderDaChamadaOps({
            ancora: m.anchor,
            labelAt: at,
            escala: scale,
            cor: color,
            raioCaixa: { hw: hw + pad, hh: hh + pad },
            obstaculos: outros,
          }));
        }
      }
      const pos = posicaoDaChaveDoElemento(p, rep.tag.hostId, rep.tag.armadura!.chave);
      if (pos && rep.tag.armadura!.forma !== false) {
        const ops = opsDaFormaDesdobrada({
          forma: pos.forma,
          textoChamada: text,
          at,
          escala: scale,
          cor: color,
          ehEstribo: ehEstriboPorPapel(pos.papel),
          lado: 'direita',
          lang: p.lang ?? 'pt',
          ...(isSel || isHover ? { corDestaque: selectColor } : {}),
        });
        strokes.push(...ops.strokes);
        labels.push(...ops.labels);
      }
      if (isSel || isHover) {
        const selHw = Math.max(FONTE_CHAMADA_ARMADURA_MM * 1.6, hw + 1.2 * mPerMm);
        const selHh = Math.max(FONTE_CHAMADA_ARMADURA_MM * 1.05, hh + 1.0 * mPerMm);
        strokes.push({
          pts: [
            { x: at.x - selHw, y: at.y - selHh },
            { x: at.x + selHw, y: at.y - selHh },
            { x: at.x + selHw, y: at.y + selHh },
            { x: at.x - selHw, y: at.y + selHh },
          ],
          closed: true,
          widthPx: isSel ? 2.2 : 1.2,
          color: selectColor,
          alpha: isSel ? 1 : 0.65,
          dash: isSel ? undefined : [4, 3],
        });
      }
      const label = noteLabel(at, text, FONTE_CHAMADA_ARMADURA_MM, scale, 0);
      labels.push(isSel || isHover ? { ...label, color: selectColor, selected: isSel } : label);
    });
  }
  return { labels, strokes };
}
