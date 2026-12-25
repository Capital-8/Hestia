import type { Vec2 } from '@hestia/geom';
import { pointInPolygon } from '@hestia/geom';
import type { ResolvedRoom } from '@hestia/engine';
import { classePisoAntiderrapanteDe, roomLabelFamilyFor, roomLabelSizesFor, type DetailLevel, type Id, type Project, type ResolvedUnits, type TagField } from '@hestia/model';
import { belowFloorOps, fmtArea, labelPoint, type FloorOps } from './floors.ts';
import { roomTagLines } from './areaPlan.ts';
import { ambientesDoNivel, escadasDoNivel } from './resolucao.ts';
import { planViewOf } from './view.ts';
import { penOuMm } from './penas.ts';
import { surfaceColor, type PlanPaint } from './style.ts';
import type { LabelOp, PlanTheme } from './types.ts';
import { numeroLegendaPisoAntiderrapante, simboloPisoAntiderrapanteOps } from './pisoAntiderrapante.ts';
import { fmtNumLang, t, type Lang } from '../i18n.ts';
import { planFootprint } from './stairs.ts';
import { labelHitsObstacles, labelObstaclesOf, type LabelObstacle } from './labelAvoidance.ts';
import {
  caixaDasLinhasDoRotulo,
  caixaDasLinhasDoRotuloEmModelo,
  desvioVerticalGirado,
  type LinhaCaixaRotulo,
  type RetanguloRotulo,
} from './labelGeometry.ts';

/** Cor padrão do ambiente (sem cor própria): cinza-azulado claro, mais escuro no tema escuro. */
const ROOM_DEFAULT = '#b8c4d4';

/** Folga entre as duas linhas do rótulo, em mm de papel (papel do `TAG_GAP_MM` da planta de área). */
const ROOM_LINE_GAP_MM = 0.4;

/** Campos do rótulo quando o ambiente não configura nada: só o nome (decisão 0037). */
const DEFAULT_LABEL_FIELDS: TagField[] = ['name'];

const empty = (): FloorOps => ({ fills: [], strokes: [], labels: [] });

/**
 * Nome do ambiente para a planta de piso (decisão 0037): só o nome. Número e área ficam para a planta de área,
 * que tem campos configuráveis (`RoomTag`). Sem nome, cai em "Ambiente N" (ou "Ambiente").
 */
export function roomNameText(r: ResolvedRoom, lang: Lang = 'pt'): string {
  return r.name || (r.number ? t(lang, 'rn_room_default_name_numbered', { number: r.number }) : t(lang, 'rn_room_default_name'));
}

/**
 * Rótulo completo para o DXF da planta de piso, numa linha só (o DXF não tem segunda linha). Sem `fields` (ambiente
 * antigo) mantém o texto clássico `Sala (101) · 12,34 m2` (decisão 0037); com `fields` (o `labelFields` do modelo)
 * segue os mesmos campos da tela: `Sala · 101 · 12,34 m2`. Categoria, nível e personalizado exigem o `Project`
 * da planta de área e aqui não têm valor: saem de cena, como sairiam com `custom: ''` na tela.
 */
export function roomFullText(r: ResolvedRoom, u: ResolvedUnits, fields?: readonly TagField[], lang: Lang = 'pt'): string {
  if (!fields) {
    const num = r.number ? ` (${r.number})` : '';
    return `${roomNameText(r, lang)}${num} · ${fmtArea(u, r.area, 2)}`;
  }
  const parts: string[] = [];
  for (const f of fields) {
    if (f === 'name') parts.push(r.name);
    else if (f === 'number') parts.push(r.number);
    else if (f === 'area') parts.push(fmtArea(u, r.area, 2));
    else if (f === 'perimeter') parts.push(`${fmtNumLang(r.perimeter, 2, u.decimalSymbol)} m`);
    else if (f === 'volume') parts.push(`${fmtNumLang(r.volume, 3, u.decimalSymbol)} m³`); // units-ok: rótulo do DXF, o separador vem das unidades do projeto
  }
  // Só o nome e o ambiente não tem nome: o padrão "Ambiente N" da planta de piso, como na tela.
  if (fields.length === 1 && fields[0] === 'name') return roomNameText(r, lang);
  return parts.filter(Boolean).join(' · ');
}

/**
 * Ponto da etiqueta: o centro do maior trecho interno do polígono (vale também para contornos em L).
 */
export const roomLabelAt = (r: ResolvedRoom): Vec2 | null => (r.polygon ? labelPoint([r.polygon]) : null);

/** Segmento de parede em planta (anel de camada/contorno já resolvido), em metros do modelo. */
interface SegmentoParede { a: Vec2; b: Vec2; minX: number; minY: number; maxX: number; maxY: number }

const SEGMENTOS_CACHE = new WeakMap<Project, Map<string, SegmentoParede[]>>();

/** Segmentos das paredes do nível (para o rótulo automático não cair sobre a linha da parede). */
export function segmentosDeParede(p: Project, levelId: Id): SegmentoParede[] {
  const chave = String(levelId);
  let porNivel = SEGMENTOS_CACHE.get(p);
  if (!porNivel) {
    porNivel = new Map();
    SEGMENTOS_CACHE.set(p, porNivel);
  }
  const hit = porNivel.get(chave);
  if (hit) return hit;
  const view = planViewOf(p, levelId);
  const out: SegmentoParede[] = [];
  const addAnel = (ring: readonly Vec2[]): void => {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) continue;
      out.push({
        a, b,
        minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y),
        maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y),
      });
    }
  };
  for (const rw of Object.values(view.geo.walls)) {
    for (const layer of rw.layers) for (const poly of layer.cut) for (const ring of poly) addAnel(ring);
  }
  for (const o of view.outlines) for (const poly of o.shape) for (const ring of poly) addAnel(ring);
  porNivel.set(chave, out);
  return out;
}

type RetanguloModelo = RetanguloRotulo;
type LinhaRotuloMm = LinhaCaixaRotulo;

function caixaDoRotulo(linhas: readonly LinhaRotuloMm[], rot: number): RetanguloModelo {
  return caixaDasLinhasDoRotulo(linhas, rot);
}

export function caixaDoRotuloEmModelo(at: Vec2, linhas: readonly LinhaRotuloMm[], rot: number, mPerMm: number): RetanguloModelo {
  return caixaDasLinhasDoRotuloEmModelo(at, linhas, rot, mPerMm);
}

function segmentoCruzaCaixa(s: SegmentoParede, box: RetanguloModelo): boolean {
  if (s.maxX < box.x0 || s.minX > box.x1 || s.maxY < box.y0 || s.minY > box.y1) return false;
  let t0 = 0;
  let t1 = 1;
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, s.a.x - box.x0) && clip(dx, box.x1 - s.a.x) && clip(-dy, s.a.y - box.y0) && clip(dy, box.y1 - s.a.y) && t0 <= t1;
}

function caixaDentroDoPoligono(box: RetanguloModelo, polygon: ResolvedRoom['polygon']): boolean {
  if (!polygon) return true;
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const pts: Vec2[] = [
    { x: box.x0, y: box.y0 }, { x: box.x1, y: box.y0 }, { x: box.x1, y: box.y1 }, { x: box.x0, y: box.y1 },
    { x: cx, y: cy }, { x: cx, y: box.y0 }, { x: cx, y: box.y1 }, { x: box.x0, y: cy }, { x: box.x1, y: cy },
  ];
  return pts.every((q) => pointInPolygon(q, polygon));
}

const caixasSobrepostas = (a: RetanguloModelo, b: RetanguloModelo, gap = 0): boolean =>
  a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;

interface PosicaoRotulo { at: Vec2; rot: number }

/**
 * Posição do rótulo automático de ambiente: mantém o ponto de referência quando a caixa cabe inteira no ambiente,
 * longe das paredes, das escadas e dos outros rótulos. Se não cabe, procura em anéis ao redor (primeiro mantendo a
 * orientação, depois girando 90° em ambiente estreito e comprido). A posição manual do usuário não passa por aqui.
 */
export function posicionarRotuloAmbiente(
  ref: Vec2,
  linhas: readonly LinhaRotuloMm[],
  mPerMm: number,
  polygon: ResolvedRoom['polygon'],
  obstaculos: readonly LabelObstacle[],
  paredes: readonly SegmentoParede[],
  colocados: readonly RetanguloModelo[],
  rotacaoExplicita: number | undefined,
): PosicaoRotulo {
  const caixaEm = (at: Vec2, rot: number): RetanguloModelo => caixaDoRotuloEmModelo(at, linhas, rot, mPerMm);
  const valido = (at: Vec2, rot: number): RetanguloModelo | null => {
    const box = caixaEm(at, rot);
    if (!caixaDentroDoPoligono(box, polygon)) return null;
    if (paredes.some((s) => segmentoCruzaCaixa(s, box))) return null;
    const cx = (box.x0 + box.x1) / 2;
    const cy = (box.y0 + box.y1) / 2;
    if (labelHitsObstacles({ at: { x: cx, y: cy }, hw: (box.x1 - box.x0) / 2, hh: (box.y1 - box.y0) / 2 }, obstaculos)) return null;
    if (colocados.some((c) => caixasSobrepostas(box, c, 0.03))) return null;
    return box;
  };
  const rots = rotacaoExplicita !== undefined ? [rotacaoExplicita] : [0, 90];
  for (const rot of rots) if (valido(ref, rot)) return { at: ref, rot };
  // Ordem preferida para a busca: a orientação pedida ou a que aproveita a forma do ambiente.
  let ordem = rots;
  if (rotacaoExplicita === undefined) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const ring of polygon?.[0] ?? []) {
      x0 = Math.min(x0, ring.x); x1 = Math.max(x1, ring.x);
      y0 = Math.min(y0, ring.y); y1 = Math.max(y1, ring.y);
    }
    const largo = x1 - x0;
    const alto = y1 - y0;
    const c0 = caixaDoRotulo(linhas, 0);
    ordem = alto > largo * 1.25 && (c0.x1 - c0.x0) > (c0.y1 - c0.y0) ? [90, 0] : [0, 90];
  }
  const c0 = caixaDoRotulo(linhas, 0);
  const larguraM = Math.max(0.01, c0.x1 - c0.x0) * mPerMm;
  const alturaM = Math.max(0.01, c0.y1 - c0.y0) * mPerMm;
  const passo = Math.max(0.2, Math.min(larguraM, alturaM) * 1.5);
  let raioMax = 1;
  for (const ring of polygon?.[0] ?? []) {
    raioMax = Math.max(raioMax, Math.abs(ring.x - ref.x), Math.abs(ring.y - ref.y));
  }
  const maxPassos = Math.min(80, Math.max(8, Math.ceil((raioMax * 1.5 + passo) / passo)));
  const dirs: Vec2[] = [];
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    dirs.push({ x: Math.cos(a), y: Math.sin(a) });
  }
  for (const rot of ordem) {
    for (let k = 1; k <= maxPassos; k++) {
      const d = passo * k;
      for (const dir of dirs) {
        const at = { x: ref.x + dir.x * d, y: ref.y + dir.y * d };
        if (valido(at, rot)) return { at, rot };
      }
    }
  }
  return { at: ref, rot: rotacaoExplicita ?? 0 };
}

/** Rótulo calculado de um ambiente: ponto comum, ângulo, caixa reservada (modelo, m) e as linhas já prontas para desenhar. */
export interface RotuloAmbienteNoNivel {
  at: Vec2;
  rotation: number;
  caixa: RetanguloRotulo;
  linhas: string[];
  labels: LabelOp[];
}

interface EstadoPosicaoRotulos {
  mPerMm: number;
  polygon: ResolvedRoom['polygon'];
  obstaculos: readonly LabelObstacle[];
  paredes: readonly SegmentoParede[];
  colocados: RetanguloModelo[];
}

/**
 * Calcula o rótulo de um ambiente com a mesma regra da planta de piso: linha principal (nome/categoria/personalizado)
 * acima e secundária abaixo, ou as duas giradas juntas em torno do ponto comum quando o ambiente é estreito ou o
 * usuário escolheu `labelRotation`. A caixa reservada usa exatamente a geometria que tela, captura e folha desenham.
 */
function calcularRotuloAmbiente(
  p: Project,
  r: ResolvedRoom,
  room: Project['elements'][Id] | undefined,
  at: Vec2,
  scale: number,
  lang: Lang,
  estado: EstadoPosicaoRotulos,
): RotuloAmbienteNoNivel | null {
  const fields = room?.kind === 'room' ? room.labelFields ?? DEFAULT_LABEL_FIELDS : DEFAULT_LABEL_FIELDS;
  const lines = room?.kind === 'room' ? roomTagLines(p, room, r, { fields, custom: '' }) : [];
  if (fields.length === 1 && fields[0] === 'name' && lines.length === 0) lines.push(roomNameText(r, lang));
  if (lines.length === 0) return null;
  const family = roomLabelFamilyFor(p.settings, room?.kind === 'room' ? room.labelFamilyId : undefined);
  const sizes = roomLabelSizesFor(family, scale);
  const style = {
    ...(family.font ? { fontFamily: family.font } : {}),
    ...(family.bold ? { bold: true } : {}),
    ...(family.italic ? { italic: true } : {}),
    ...(family.color ? { color: family.color } : {}),
  };
  const duas = lines.length > 1;
  const manual = room?.kind === 'room' && room.labelPosition !== undefined && room.labelPosition !== null;
  const grausExplicitos = room?.kind === 'room' && room.labelRotation ? room.labelRotation : undefined;
  const linhas = lines.slice(0, 2);
  const linhasMm: LinhaRotuloMm[] = linhas.map((line, i) => ({
    larguraMm: Math.max(0.01, line.length * (i === 0 ? sizes.nameMm : sizes.infoMm) * 0.62),
    alturaMm: i === 0 ? sizes.nameMm : sizes.infoMm,
    dyMm: !duas ? 0 : i === 0 ? (sizes.nameMm + ROOM_LINE_GAP_MM) / 2 : -(sizes.infoMm + ROOM_LINE_GAP_MM) / 2,
  }));
  let labelAt = at;
  let graus = grausExplicitos ?? 0;
  if (!manual) {
    const pos = posicionarRotuloAmbiente(at, linhasMm, estado.mPerMm, r.polygon, estado.obstaculos, estado.paredes, estado.colocados, grausExplicitos);
    labelAt = pos.at;
    graus = pos.rot;
    estado.colocados.push(caixaDoRotuloEmModelo(labelAt, linhasMm, graus, estado.mPerMm));
  }
  const caixa = caixaDoRotuloEmModelo(labelAt, linhasMm, graus, estado.mPerMm);
  const rotation = graus ? { rotation: graus } : {};
  const labels: LabelOp[] = [];
  const desvio0 = !duas ? undefined : desvioVerticalGirado(Math.abs(linhasMm[0]!.dyMm), -1, graus);
  const desvio1 = !duas ? undefined : desvioVerticalGirado(Math.abs(linhasMm[1]!.dyMm), 1, graus);
  labels.push({
    at: labelAt,
    text: lines[0]!,
    ...rotation,
    ...style,
    ...(desvio0 ? { papel: { escala: scale, fontMm: sizes.nameMm, desvio: desvio0 } } : { papel: { escala: scale, fontMm: sizes.nameMm } }),
    tone: 'info',
  });
  if (lines[1]) {
    labels.push({ at: labelAt, text: lines[1], ...rotation, ...style, papel: { escala: scale, fontMm: sizes.infoMm, desvio: desvio1! }, tone: 'info' });
  }
  return { at: labelAt, rotation: graus, caixa, linhas: linhas.slice(), labels };
}

const ROTULOS_CACHE = new WeakMap<Project, Map<string, Map<Id, RotuloAmbienteNoNivel>>>();

/** Rótulos de todos os ambientes visíveis do nível, com a caixa girada que o cálculo reservou (modelo, m). */
export function rotulosDosAmbientesNoNivel(
  p: Project,
  levelId: Id,
  scale: number,
  lang: Lang = 'pt',
  hidden?: ReadonlySet<Id>,
  rotularOcultos?: ReadonlySet<Id>,
  hideLabelRoomId?: Id,
): Map<Id, RotuloAmbienteNoNivel> {
  const cacheavel = !(hidden?.size) && !(rotularOcultos?.size) && hideLabelRoomId === undefined;
  const chave = `${levelId}|${scale}|${lang}`;
  if (cacheavel) {
    const hit = ROTULOS_CACHE.get(p)?.get(chave);
    if (hit) return new Map(hit);
  }
  const out = new Map<Id, RotuloAmbienteNoNivel>();
  const escadas = escadasDoNivel(p, levelId).filter((s) => !hidden?.has(s.id));
  const estado: EstadoPosicaoRotulos = {
    mPerMm: scale / 1000,
    polygon: null,
    obstaculos: escadas.length > 0 ? labelObstaclesOf(escadas.map((s) => planFootprint(s))) : [],
    paredes: segmentosDeParede(p, levelId),
    colocados: [],
  };
  for (const r of ambientesDoNivel(p, levelId)) {
    if (!r.polygon) continue;
    const oculto = hidden?.has(r.roomId) === true;
    if (oculto && !rotularOcultos?.has(r.roomId)) continue;
    if (r.roomId === hideLabelRoomId) continue;
    const room = p.elements[r.roomId];
    const at = room?.kind === 'room' && room.labelPosition ? room.labelPosition : roomLabelAt(r);
    if (!at) continue;
    estado.polygon = r.polygon;
    const rotulo = calcularRotuloAmbiente(p, r, room, at, scale, lang, estado);
    if (rotulo) out.set(r.roomId, rotulo);
  }
  if (cacheavel) {
    let porChave = ROTULOS_CACHE.get(p);
    if (!porChave) {
      porChave = new Map();
      ROTULOS_CACHE.set(p, porChave);
    }
    porChave.set(chave, out);
    return new Map(out);
  }
  return out;
}

/**
 * Ambientes do nível na planta (D1, E3): preenchimento leve com a cor do ambiente (ou o padrão do tema) e rótulo no
 * centro com os campos configurados do ambiente (`Room.labelFields`, decisão 0037 ampliada: ausente = só o nome).
 * Até duas linhas, com a mesma técnica da planta de área: a primeira (nome/categoria/personalizado) acima do ponto
 * com a altura da família de rótulo (`RoomLabelFamily`; sem alturas, padrão legível pela escala), a segunda
 * (número/área/nível/perímetro/volume) abaixo com a altura secundária e `papel.desvio`.
 * Ambiente sem circuito (`polygon` nulo) não é desenhado; a validação aponta o problema. Os ambientes ficam sobre
 * os pisos e sob as paredes.
 */
export function roomOps(
  p: Project,
  levelId: Id,
  theme: PlanTheme,
  dark: boolean,
  detail: DetailLevel,
  scale: number,
  hidden: ReadonlySet<Id> | undefined,
  paint: PlanPaint,
  hideLabelRoomId?: Id,
  lang: Lang = 'pt',
  /** Ambientes fora do desenho normal (meio-tom) que ainda devem mostrar o rótulo do nome na planta. */
  rotularOcultos?: ReadonlySet<Id>,
): FloorOps {
  const out = empty();
  const fillBase = dark ? theme.bg : '#ffffff';
  // Pegadas das escadas visíveis: o rótulo automático do ambiente desvia delas; o posicionado à mão fica onde está.
  const escadas = escadasDoNivel(p, levelId).filter((s) => !hidden?.has(s.id));
  const obstaculos = escadas.length > 0 ? labelObstaclesOf(escadas.map((s) => planFootprint(s))) : [];
  const estado: EstadoPosicaoRotulos = { mPerMm: scale / 1000, polygon: null, obstaculos, paredes: segmentosDeParede(p, levelId), colocados: [] };
  for (const r of ambientesDoNivel(p, levelId)) {
    if (!r.polygon) continue;
    const oculto = hidden?.has(r.roomId) === true;
    if (oculto && !rotularOcultos?.has(r.roomId)) continue;
    if (!oculto) {
      const color = surfaceColor(ROOM_DEFAULT, fillBase, dark ? 0.6 : 0.78, paint);
      out.fills.push({ polygons: [r.polygon], color, alpha: 0.7 });
    }
    if (r.roomId === hideLabelRoomId) continue;
    const room = p.elements[r.roomId];
    const at = room?.kind === 'room' && room.labelPosition ? room.labelPosition : roomLabelAt(r);
    if (at) {
      estado.polygon = r.polygon;
      const rotulo = calcularRotuloAmbiente(p, r, room, at, scale, lang, estado);
      if (rotulo) out.labels.push(...rotulo.labels);
    }
    if (!oculto && room?.kind === 'room') {
      const classe = classePisoAntiderrapanteDe(room);
      if (classe !== undefined) {
        const simboloAt = room.labelPosition ?? at ?? room.point;
        simboloPisoAntiderrapanteOps(out, simboloAt, classe, paint, scale, { x: 0, y: -5.5 }, {
          elemento: room,
          numero: numeroLegendaPisoAntiderrapante(p, levelId, lang, room.id),
          theme,
          lang,
        });
      }
    }
    // Rótulo fora do ambiente: chamada reta até o ponto de referência (o rótulo é compartilhado por todas as vistas).
    if (!oculto && room?.kind === 'room' && room.labelPosition && r.polygon && !pointInPolygon(room.labelPosition, r.polygon)) {
      const anchor = room.referencePoint ?? roomLabelAt(r);
      if (anchor) out.strokes.push({ pts: [room.labelPosition, anchor], closed: false, widthPx: 1, papel: { mm: penOuMm(paint, 'dim', 0.13), escala: scale }, color: theme.ink, alpha: 0.95 });
    }
  }
  // O detalhe não muda mais o texto: o que entra no rótulo são os campos do ambiente (decisão 0037).
  void detail;
  return out;
}

/**
 * Ambientes do nível abaixo, como referência apagada (D3): mesma linguagem dos pisos de referência (D4), só o contorno
 * e o preenchimento leve do tema, sem etiqueta. Ambiente sem circuito não entra.
 */
export function belowRoomOps(rooms: ResolvedRoom[], theme: PlanTheme): FloorOps {
  return belowFloorOps(
    rooms.flatMap((r) => (r.polygon ? [{ polygon: [r.polygon] }] : [])),
    theme,
  );
}

/** Destaque de seleção e de hover dos ambientes: azul translúcido e contorno de 2 px; sem circuito, não há destaque. */
export function roomSelectionOps(p: Project, levelId: Id, selection: Id[], hover: Id | null, theme: PlanTheme, hidden?: ReadonlySet<Id>): FloorOps {
  const out = empty();
  const sel = new Set(selection);
  for (const r of ambientesDoNivel(p, levelId)) {
    if (!r.polygon || hidden?.has(r.roomId)) continue;
    const isSel = sel.has(r.roomId);
    const isHover = !isSel && hover === r.roomId;
    if (!isSel && !isHover) continue;
    out.fills.push({ polygons: [r.polygon], color: theme.select, alpha: isSel ? 0.22 : 0.14 });
    if (!isSel) continue;
    for (const ring of r.polygon) out.strokes.push({ pts: ring, closed: true, widthPx: 2, color: theme.select, alpha: 1 });
  }
  return out;
}
