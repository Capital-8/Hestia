import type { Vec2 } from '@hestia/geom';
import {
  dimensionGeometry,
  dimensionPoints,
  dimensionStyleOf,
  dimensionText,
  effectiveDimStyle,
  levelGraphicsOf,
  roomLabelFamilyFor,
  roomLabelSizesFor,
  unitsOf,
  type Dimension,
  type ElementTag,
  type Id,
  type Project,
} from '@hestia/model';
import { labelPoint } from './labelPoint.ts';
import { levelFrames } from './resolveFrames.ts';
import { resolveRooms } from './rooms.ts';
import { pointAt } from './frame.ts';

/** Afastamento (m) da face da parede ao CENTRO da etiqueta: deixa folga para o contorno (círculo, hexágono). */
export const TAG_PLACE_GAP = 0.34;

/** Raio (mm de papel) do contorno de uma etiqueta de esquadria e folga mínima em volta dele. */
const RAIO_MM = 2.5;
const FOLGA_MM = 0.5;
/** Largura de um caractere em relação à altura do texto. */
const LARGURA_CHAR = 0.62;
/** Passos (m) tentados, nesta ordem de desvio: afastamento da parede e deslocamento ao longo dela. */
const PASSOS_GAP = [0, -0.07, -0.14, -0.2, 0.1, 0.2, 0.35];
const PASSOS_AO_LONGO = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75];

export interface OpeningTagOptions {
  /** Denominador da escala em que a etiqueta será lida; padrão: a escala gráfica do nível. */
  scale?: number;
  /** Planta (de disciplina) dona das cotas e etiquetas; sem ela, as do nível. */
  planId?: Id;
}

interface Caixa { x: number; y: number; hw: number; hh: number }
type Segmento = readonly [Vec2, Vec2];
interface Obstaculos { caixas: Caixa[]; segmentos: Segmento[]; etiquetas: Vec2[] }

const distCaixa = (q: Vec2, c: Caixa): number => Math.hypot(Math.max(Math.abs(q.x - c.x) - c.hw, 0), Math.max(Math.abs(q.y - c.y) - c.hh, 0));

function distSegmento(q: Vec2, [a, b]: Segmento): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy);
}

/** Texto de `chars` caracteres e altura `mm` centrado em `at`; girado perto de 90°, troca largura e altura. */
function caixaDeTexto(at: Vec2, chars: number, mm: number, graus: number, mPerMm: number, letraMm = mm): Caixa {
  const w = (chars * letraMm * LARGURA_CHAR * mPerMm) / 2;
  const h = (mm * mPerMm) / 2;
  const emPe = Math.abs(Math.sin((graus * Math.PI) / 180)) > 0.7;
  return { x: at.x, y: at.y, hw: emPe ? h : w, hh: emPe ? w : h };
}

function obstaculos(p: Project, levelId: Id, planId: Id | undefined, scale: number): Obstaculos {
  const mPerMm = scale / 1000;
  const nivel = p.levels.find((l) => l.id === levelId);
  const planta = planId ? (p.planViews ?? []).find((v) => v.id === planId) : undefined;
  const cotas: readonly Dimension[] = (planId ? planta?.annotations?.dimensions : nivel?.dimensions) ?? [];
  const etiquetas: readonly ElementTag[] = (planId ? planta?.annotations?.tags : nivel?.tags) ?? [];
  const out: Obstaculos = { caixas: [], segmentos: [], etiquetas: etiquetas.map((t) => t.at) };
  for (const d of cotas) {
    if (d.angular) continue;
    const style = effectiveDimStyle(dimensionStyleOf(p.settings), d);
    const { a, b } = dimensionPoints(p, d);
    const g = dimensionGeometry(a, b, d.offset, mPerMm, style.textHeight, d.textAt, { extensionGapMm: style.extensionGap, textGapMm: style.textGap });
    out.segmentos.push(g.line, ...g.extensions);
    // Na tela o valor é centrado em `textAt`; na prancha a linha de base fica nele. A caixa cobre os dois.
    const rad = (g.textRotation * Math.PI) / 180;
    const quarto = (style.textHeight * mPerMm) / 4;
    const meio = { x: g.textAt.x - Math.sin(rad) * quarto, y: g.textAt.y + Math.cos(rad) * quarto };
    out.caixas.push(caixaDeTexto(meio, dimensionText(p, d, unitsOf(p), style).length, style.textHeight * 1.5, g.textRotation, mPerMm, style.textHeight));
  }
  for (const r of resolveRooms(p, levelId)) {
    const room = p.elements[r.roomId];
    if (room?.kind !== 'room' || !r.polygon) continue;
    const at = room.labelPosition ?? labelPoint([r.polygon]);
    if (!at) continue;
    const mm = roomLabelSizesFor(roomLabelFamilyFor(p.settings, room.labelFamilyId), scale).nameMm;
    const xs = r.polygon[0]!.map((q) => q.x);
    const estreito = Math.max(...xs) - Math.min(...xs) < r.name.length * mm * LARGURA_CHAR * mPerMm;
    out.caixas.push(caixaDeTexto(at, r.name.length, mm, room.labelRotation ?? (estreito ? 90 : 0), mPerMm));
  }
  return out;
}

function livre(q: Vec2, o: Obstaculos, mPerMm: number): boolean {
  const r = (RAIO_MM + FOLGA_MM) * mPerMm;
  return o.caixas.every((c) => distCaixa(q, c) >= r)
    && o.segmentos.every((s) => distSegmento(q, s) >= RAIO_MM * mPerMm)
    && o.etiquetas.every((t) => Math.hypot(q.x - t.x, q.y - t.y) >= (2 * RAIO_MM + FOLGA_MM) * mPerMm);
}

/**
 * Posição inicial inteligente da etiqueta de uma porta ou janela: na linha do vão, do lado oposto ao arco de abertura
 * da porta e do lado externo da parede na janela, para nunca cair sobre o símbolo de giro. Se ali ela encostar em
 * texto ou linha de cota, nome de ambiente ou outra etiqueta, procura no mesmo lado da parede a posição livre de menor
 * desvio (também sem cruzar parede); sem nenhuma, fica na posição de partida. Devolve null se o vão não estiver numa
 * parede de nível conhecido.
 */
export function openingTagPoint(p: Project, openingId: Id, opts: OpeningTagOptions = {}): Vec2 | null {
  const o = p.elements[openingId];
  if (!o || (o.kind !== 'door' && o.kind !== 'window')) return null;
  const host = p.elements[o.hostId];
  if (!host || host.kind !== 'wall') return null;
  const frames = levelFrames(p, host.levelId);
  const f = frames.find((x) => x.wall.id === host.id);
  if (!f) return null;
  const lado = o.kind === 'window' ? f.sign : o.flipFacing ? 1 : -1;
  const face = o.kind === 'window' ? f.sExt : f.sMid + lado * (f.thickness / 2);
  const em = (gap: number, aoLongo: number): Vec2 => pointAt(f, o.offset + aoLongo, face + lado * gap);
  const scale = opts.scale ?? levelGraphicsOf(p, host.levelId).scale;
  const mPerMm = scale / 1000;
  const obs = obstaculos(p, host.levelId, opts.planId, scale);
  const partida = em(TAG_PLACE_GAP, 0);
  if (livre(partida, obs, mPerMm)) return partida;
  const candidatos = PASSOS_GAP.flatMap((dg) => PASSOS_AO_LONGO.map((s) => ({ gap: TAG_PLACE_GAP + dg, s, custo: Math.abs(dg) + Math.abs(s) })))
    .filter((c) => c.gap >= RAIO_MM * mPerMm)
    .sort((a, b) => a.custo - b.custo);
  const paredes = frames.filter((x) => x !== f).map((x) => ({ eixo: [x.wall.a, x.wall.b] as const, meia: x.thickness / 2 }));
  for (const c of candidatos) {
    const q = em(c.gap, c.s);
    if (livre(q, obs, mPerMm) && paredes.every((w) => distSegmento(q, w.eixo) >= w.meia + RAIO_MM * mPerMm)) return q;
  }
  return partida;
}
