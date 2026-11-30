import { add, mul, norm, perp, sub, type Vec2 } from '@hestia/geom';
import { DEFAULT_DIMENSION_STYLE, DIM_TEXT_MM, dimensionFormatStyle, dimensionGeometry, dimensionLaneOffsetMm, dimensionLeaderPath, leaderStyleOf, type AngularDimensionGeometry, type Dimension, type DimensionGeometry, type DimensionStyle, type DimTick } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { valorCabeNoTrecho } from './dimLabels.ts';
import { zoomAtinge } from './limiares.ts';
import { espessuraVezes } from './espessura.ts';
import { noteLabel } from './tags.ts';
import type { Espessura, FillOp, LabelOp, StrokeOp } from './types.ts';

/**
 * Desenho UNIVERSAL das cotas (planta, planta de área, corte e elevação): estilo CAD (marcadores, linhas de extensão com
 * folga e ultrapassagem), texto legível, linha de chamada quando o valor não cabe e anti-sobreposição dos rótulos.
 * Tudo em mm de papel (`DimensionStyle`) × escala da vista; a geometria fica em metros no plano da vista.
 */

export interface DimOps {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/** Uma cota pronta para desenhar: pontos medidos (ou a geometria angular) e o texto já formatado. */
export interface DimItem {
  d: Dimension;
  a: Vec2;
  b: Vec2;
  text: string;
  ang?: AngularDimensionGeometry;
  /** Estilo da família da cota (`Dimension.familyId`), já resolvido; ausente mantém o estilo global da vista. */
  style?: DimensionStyle;
}

export interface DimLayoutCtx {
  /** Escala de impressão (1:n) da vista. */
  scale: number;
  style?: DimensionStyle;
  /** Vista: decide "cabe no trecho" pelo zoom (e registra o limiar). Sem ela, vale a conta nominal. */
  v?: Viewport;
}

/** Largura média de um caractere do valor, em corpos da fonte (a mesma estimativa da seleção). */
const CARACTERE_EM = 0.6;
/** Altura da caixa do texto, em corpos da fonte. */
const ALTURA_EM = 1.25;
/** Respiro do texto em volta, em mm de papel (caixa de colisão). */
const RESPIRO_MM = 0.4;
/** Folga da interrupção da linha de cota em volta do texto, em mm de papel. */
export const MASCARA_MM = 0.45;
/** Número de pistas (alturas) tentadas antes de deslocar lateralmente. */
const PISTAS = 4;

/** Estilo efetivo: padrão + projeto (`style`) + família da cota + campos da própria cota (o último vence). */
export function effectiveDimStyle(style: DimensionStyle | undefined, d: Dimension, family?: DimensionStyle): DimensionStyle {
  const s = { ...DEFAULT_DIMENSION_STYLE, ...(style ?? {}), ...(family ?? {}) };
  const tick = (d.tickStyle ?? s.tick) as DimTick;
  return { ...s, tick, textHeight: d.textHeight ?? s.textHeight, unit: d.unit ?? s.unit, precision: d.precision ?? s.precision, prefix: d.prefix ?? s.prefix, suffix: d.suffix ?? s.suffix };
}

/**
 * Campos de formatação do estilo que valem como definidos pelo projeto: os iguais ao padrão não sobrepõem as unidades do
 * projeto (o padrão `precision: 2` não pode apagar as casas das unidades do projeto). Mesma regra do DXF e da prancha.
 */
export const styleFormatOf = dimensionFormatStyle;

/** Retângulo orientado do texto (centro, meia largura/altura e rotação em graus). */
export interface TextBox {
  c: Vec2;
  hw: number;
  hh: number;
  rot: number;
}

export interface DimLayout {
  item: DimItem;
  style: DimensionStyle;
  textMm: number;
  g?: DimensionGeometry;
  ang?: AngularDimensionGeometry;
  textAt: Vec2;
  rotation: number;
  /** Largura/altura do texto em metros. */
  w: number;
  h: number;
  /** O valor cabe no trecho entre as linhas de extensão. */
  fits: boolean;
  /** O texto foi afastado da posição padrão (linha de chamada). */
  moved: boolean;
  leader?: [Vec2, Vec2];
  /** Polilinha da linha de chamada: da origem (meio do trecho medido) até a borda do texto, com o trecho reto final. */
  leaderPath?: Vec2[];
  /** Como o valor foi colocado: `beside` = logo fora, junto à linha de chamada da ponta; `leader` = com linha de chamada. */
  placement?: 'beside' | 'leader';
  box: TextBox;
}

export const boxCorners = (b: TextBox, grow = 0): Vec2[] => {
  const r = (b.rot * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const hw = b.hw + grow;
  const hh = b.hh + grow;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: b.c.x + x! * c - y! * s, y: b.c.y + x! * s + y! * c }));
};

function overlapBoxes(a: TextBox, b: TextBox): boolean {
  const pa = boxCorners(a);
  const pb = boxCorners(b);
  for (const poly of [pa, pb]) {
    for (let i = 0; i < 2; i++) {
      const e = sub(poly[i + 1]!, poly[i]!);
      const ax = norm(perp(e));
      let minA = Infinity; let maxA = -Infinity; let minB = Infinity; let maxB = -Infinity;
      for (const p of pa) { const t = p.x * ax.x + p.y * ax.y; minA = Math.min(minA, t); maxA = Math.max(maxA, t); }
      for (const p of pb) { const t = p.x * ax.x + p.y * ax.y; minB = Math.min(minB, t); maxB = Math.max(maxB, t); }
      if (maxA <= minB || maxB <= minA) return false;
    }
  }
  return true;
}

/** Ponto no referencial do retângulo (x ao longo do texto). */
function toLocal(b: TextBox, p: Vec2): Vec2 {
  const r = (-b.rot * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const dx = p.x - b.c.x;
  const dy = p.y - b.c.y;
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/**
 * Intervalo `[t0, t1]` de `p + t·(q−p)`, com `t` em [0,1], que fica DENTRO do retângulo orientado do texto (Liang–Barsky
 * no referencial do texto). `null` quando o segmento não toca a caixa.
 */
function clipIntervalBox(p: Vec2, q: Vec2, b: TextBox): [number, number] | null {
  const a = toLocal(b, p);
  const e = toLocal(b, q);
  const d = sub(e, a);
  let t0 = 0;
  let t1 = 1;
  const clip = (pp: number, qq: number): boolean => {
    if (pp === 0) return qq >= 0;
    const t = qq / pp;
    if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  return clip(-d.x, a.x + b.hw) && clip(d.x, b.hw - a.x) && clip(-d.y, a.y + b.hh) && clip(d.y, b.hh - a.y) && t0 <= t1 ? [t0, t1] : null;
}

/** O segmento p–q cruza o retângulo (Liang–Barsky no referencial do texto)? */
function segmentHitsBox(p: Vec2, q: Vec2, b: TextBox): boolean {
  return clipIntervalBox(p, q, b) !== null;
}

/**
 * Partes do segmento p–q que ficam FORA da caixa do texto: o segmento inteiro quando não a toca, dois trechos quando a
 * caixa está no meio, um trecho quando ela cobre uma das pontas e nenhum quando a cobre por inteiro.
 */
function segmentosForaDaCaixa(p: Vec2, q: Vec2, b: TextBox): Array<[Vec2, Vec2]> {
  const iv = clipIntervalBox(p, q, b);
  if (!iv) return [[p, q]];
  const [t0, t1] = iv;
  const d = sub(q, p);
  const em = (t: number): Vec2 => add(p, mul(d, t));
  const out: Array<[Vec2, Vec2]> = [];
  if (t0 > 1e-9) out.push([p, em(t0)]);
  if (t1 < 1 - 1e-9) out.push([em(t1), q]);
  return out;
}

export { dimensionLaneOffsetMm };

const laneHeight = dimensionLaneOffsetMm;

/**
 * Disposição das cotas de uma vista: posição do texto de cada uma, com linha de chamada quando o valor não cabe e
 * ANTI-SOBREPOSIÇÃO entre os rótulos (determinística: ordem pelo ponto médio e pelo id). Primeiro ficam os rótulos que
 * cabem e os fixos (angulares, `textAt` manual); depois os demais tentam, na ordem, a posição padrão, as pistas
 * alternadas de `LANE_HEIGHTS` (para fora da cota) e, por fim, deslocamentos laterais.
 */
export function layoutDimensions(items: readonly DimItem[], ctx: DimLayoutCtx): DimLayout[] {
  const mPerMm = ctx.scale / 1000;
  const layouts: DimLayout[] = items.map((item) => baseLayout(item, ctx, mPerMm));
  const order = [...layouts].sort((p, q) => {
    const mp = midOf(p); const mq = midOf(q);
    return mp.x - mq.x || mp.y - mq.y || (p.item.d.id < q.item.d.id ? -1 : p.item.d.id > q.item.d.id ? 1 : 0);
  });
  const placed: TextBox[] = [];
  const deferred: DimLayout[] = [];
  const livre = (b: TextBox): boolean => placed.every((o) => !overlapBoxes(grow(b, RESPIRO_MM * mPerMm), o));
  for (const l of order) {
    if (!l.g || l.item.d.textAt) { placed.push(l.box); continue; }
    // `textFit` da família decide o comportamento do valor apertado; 'inside' nunca sai do trecho.
    const fit = l.style.textFit;
    if (fit === 'inside') { placed.push(l.box); continue; }
    if (fit !== 'outside' && l.fits && livre(l.box)) placed.push(l.box);
    else deferred.push(l);
  }
  const decididas: Array<{ l: DimLayout; chave: string; lado: 0 | 1 }> = [];
  for (const l of deferred) {
    const g = l.g!;
    const sempreFora = l.style.textFit === 'outside';
    if (!sempreFora && !l.style.leaderWhenNoFit) { placed.push(l.box); continue; }
    // Regra de colocação do valor que não cabe: 1) dentro (já tentado acima); 2) logo fora, junto à linha de chamada da
    // ponta, do lado que tem espaço; 3) trechos curtos consecutivos alternam acima/abaixo da linha; 4) só então a linha
    // de chamada (abaixo).
    if (!sempreFora) {
      const chave = chaveDaCadeia(l);
      const anterior = [...decididas].reverse().find((x) => x.chave === chave && encosta(x.l, l));
      const preferido: 0 | 1 = anterior ? (anterior.lado === 0 ? 1 : 0) : 0;
      const obst = layouts.filter((o) => o !== l && o.g).flatMap((o) => [o.g!.line, ...o.g!.extensions]);
      const achou = ladoDoTrecho(l, preferido, mPerMm, (b) => livre(b) && !obst.some(([p, q]) => segmentHitsBox(p, q, grow(b, RESPIRO_MM * mPerMm))), placed);
      if (achou) {
        l.box = achou.box;
        l.textAt = achou.box.c;
        l.moved = true;
        l.placement = 'beside';
        placed.push(achou.box);
        decididas.push({ l, chave, lado: achou.lado });
        continue;
      }
    }
    const [ta, tb] = g.line;
    const u = norm(sub(tb, ta));
    const out = mul(perp(u), l.item.d.offset >= 0 ? 1 : -1);
    const mid = mul(add(ta, tb), 0.5);
    const ex = { x: Math.cos((l.box.rot * Math.PI) / 180), y: Math.sin((l.box.rot * Math.PI) / 180) };
    // Deslocamento lateral do texto: a folga junto ao valor, o trecho reto da chamada e meio texto.
    const recuo = l.style.textGap * mPerMm * 0.5 + leaderStyleOf(l.style).landingMm * mPerMm + l.box.hw;
    const linhas = layouts.filter((o) => o !== l && o.g).map((o) => o.g!.line);
    const chamadas = layouts.filter((o) => o !== l && o.g).flatMap((o) => o.g!.extensions);
    // Pistas de fora, uma por vez: o texto sai em cima da origem, deslocado de lado para o trecho reto da chamada caber;
    // primeiro sem cruzar linhas de cota nem de chamada, depois só sem cruzar as linhas de cota.
    const tentativas: Array<[number, number]> = [];
    for (let k = 0; k < PISTAS + 4; k++) for (const lado of [1, -1]) tentativas.push([k, lado]);
    const caixaEm = (k: number, lado: number): TextBox => ({ ...l.box, c: add(add(mid, mul(out, laneHeight(k, l.textMm, l.style.stackSpacing) * mPerMm)), mul(ex, lado * recuo)) });
    let escolhida: TextBox | null = null;
    for (const obst of [[...linhas, ...chamadas], linhas]) {
      for (const [k, lado] of tentativas) {
        const box = caixaEm(k, lado);
        if (!livre(box)) continue;
        const g2 = grow(box, RESPIRO_MM * mPerMm);
        if (obst.some(([p, q]) => segmentHitsBox(p, q, g2))) continue;
        // A própria chamada (da origem ao texto) também não pode cortar as linhas de outras cotas.
        const trilha = dimensionLeaderPath(box, mid, l.style, mPerMm, l.item.d.leaderElbow);
        if (trilha.some((t, i) => i + 1 < trilha.length && obst.some(([p, q]) => cruzaSegmentos(t, trilha[i + 1]!, p, q)))) continue;
        escolhida = box;
        break;
      }
      if (escolhida) break;
    }
    const box = escolhida ?? caixaEm(PISTAS, 1);
    l.box = box;
    l.textAt = box.c;
    l.moved = true;
    l.placement = 'leader';
    definirChamada(l, mid, mPerMm);
    placed.push(box);
  }
  return layouts;
}

function definirChamada(l: DimLayout, origem: Vec2, mPerMm: number): void {
  // `leader: false` na cota: o valor afastado fica sem linha de chamada.
  if (l.item.d.leader === false) return;
  const caminho = dimensionLeaderPath(l.box, origem, l.style, mPerMm, l.item.d.leaderElbow);
  l.leaderPath = caminho;
  l.leader = [origem, caminho[caminho.length - 1]!];
}

/** Os segmentos a–b e c–d se cruzam (cruzamento próprio, sem contar o encosto nas pontas)? */
function cruzaSegmentos(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o = (p: Vec2, q: Vec2, r: Vec2): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const e = 1e-9;
  const d1 = o(a, b, c);
  const d2 = o(a, b, d);
  const d3 = o(c, d, a);
  const d4 = o(c, d, b);
  return ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e));
}

/** Direção unitária da linha de cota (de `ta` para `tb`). */
const direcaoDaLinha = (l: DimLayout): Vec2 => norm(sub(l.g!.line[1], l.g!.line[0]));

/** Cotas da mesma cadeia: mesma direção e mesmo afastamento da linha (para alternar os textos curtos vizinhos). */
function chaveDaCadeia(l: DimLayout): string {
  const u = direcaoDaLinha(l);
  const s = u.x < -1e-9 || (Math.abs(u.x) <= 1e-9 && u.y < 0) ? -1 : 1;
  const d = { x: u.x * s, y: u.y * s };
  const c = d.x * l.g!.line[0].y - d.y * l.g!.line[0].x;
  return `${Math.round(d.x * 1000)}:${Math.round(d.y * 1000)}:${Math.round(c * 1000)}`;
}

/** Os trechos são consecutivos na mesma cadeia (uma ponta de um é ponta do outro)? */
function encosta(a: DimLayout, b: DimLayout): boolean {
  const pa = a.g!.line;
  const pb = b.g!.line;
  const perto = (p: Vec2, q: Vec2): boolean => Math.hypot(p.x - q.x, p.y - q.y) < 2e-3;
  return perto(pa[0], pb[0]) || perto(pa[0], pb[1]) || perto(pa[1], pb[0]) || perto(pa[1], pb[1]);
}

/** Meia extensão do retângulo orientado na direção `dir` (unitária). */
function meiaExtensao(b: TextBox, dir: Vec2): number {
  const r = (b.rot * Math.PI) / 180;
  const ex = { x: Math.cos(r), y: Math.sin(r) };
  const ey = { x: -Math.sin(r), y: Math.cos(r) };
  return b.hw * Math.abs(dir.x * ex.x + dir.y * ex.y) + b.hh * Math.abs(dir.x * ey.x + dir.y * ey.y);
}

/**
 * Posições "logo fora do trecho": o texto encostado na linha de chamada da ponta (à esquerda ou à direita do trecho), acima
 * ou abaixo da linha de cota. Tenta primeiro o lado `preferido` (0 = o lado padrão do texto, 1 = o oposto) e, nele, a ponta
 * que tem mais folga em relação aos textos já colocados; só depois o outro lado. `ok` diz se a posição está livre.
 */
function ladoDoTrecho(l: DimLayout, preferido: 0 | 1, mPerMm: number, ok: (b: TextBox) => boolean, placed: readonly TextBox[]): { box: TextBox; lado: 0 | 1 } | null {
  const [ta, tb] = l.g!.line;
  const u = norm(sub(tb, ta));
  const compr = Math.hypot(tb.x - ta.x, tb.y - ta.y);
  const r = (l.box.rot * Math.PI) / 180;
  const cima = { x: -Math.sin(r), y: Math.cos(r) };
  let n = perp(u);
  const dot = n.x * cima.x + n.y * cima.y;
  if (Math.abs(dot) < 1e-6) n = mul(perp(u), l.item.d.offset >= 0 ? 1 : -1);
  else if (dot < 0) n = mul(n, -1);
  const mid = mul(add(ta, tb), 0.5);
  const folga = l.style.textGap * mPerMm;
  const centrado = l.style.textPlacement === 'centered';
  const meioU = meiaExtensao(l.box, u);
  const meioN = meiaExtensao(l.box, n);
  const lados: Array<0 | 1> = preferido === 0 ? [0, 1] : [1, 0];
  const dist = (b: TextBox): number => placed.reduce((m, o) => Math.min(m, Math.hypot(o.c.x - b.c.x, o.c.y - b.c.y)), Infinity);
  for (const lado of lados) {
    const sinal = lado === 0 ? 1 : -1;
    const across = centrado && lado === 0 ? 0 : sinal * (folga + meioN);
    const candidatos = ([-1, 1] as const).map((ponta): TextBox => ({ ...l.box, c: add(add(mid, mul(u, ponta * (compr / 2 + folga + meioU))), mul(n, across)) }));
    const livres = candidatos.filter(ok).sort((p, q) => dist(q) - dist(p));
    if (livres[0]) return { box: livres[0], lado };
  }
  return null;
}

const grow = (b: TextBox, by: number): TextBox => ({ ...b, hw: b.hw + by, hh: b.hh + by });

function midOf(l: DimLayout): Vec2 {
  if (l.g) return mul(add(l.g.line[0], l.g.line[1]), 0.5);
  return l.item.ang?.textAt ?? l.item.a;
}

function baseLayout(item: DimItem, ctx: DimLayoutCtx, mPerMm: number): DimLayout {
  const d = item.d;
  const style = effectiveDimStyle(ctx.style, d, item.style);
  const textMm = style.textHeight > 0 ? style.textHeight : DIM_TEXT_MM;
  const w = Math.max(1, item.text.length) * textMm * CARACTERE_EM * mPerMm;
  const h = textMm * ALTURA_EM * mPerMm;
  if (item.ang) {
    const rotation = item.ang.textRotation;
    return { item, style, textMm, ang: item.ang, textAt: item.ang.textAt, rotation, w, h, fits: true, moved: false, box: { c: item.ang.textAt, hw: w / 2, hh: h / 2, rot: rotation } };
  }
  const centered = style.textPlacement === 'centered';
  const geomOpts = {
    extensionGapMm: style.extensionGap,
    extensionOvershootMm: style.extensionOvershoot,
    tickHalfMm: style.tickSize / 2,
    textGapMm: style.textGap,
    centered,
    readConvention: style.readConvention,
  };
  const base = dimensionGeometry(item.a, item.b, d.offset, mPerMm, textMm, undefined, geomOpts);
  const g = d.textAt ? dimensionGeometry(item.a, item.b, d.offset, mPerMm, textMm, d.textAt, geomOpts) : base;
  const nominal = w + (centered ? 2 * MASCARA_MM * mPerMm : 0) <= g.length + 1e-6;
  let fits = nominal;
  if (ctx.v) {
    const medida = valorCabeNoTrecho(item.text, g.length, textMm, ctx.scale, ctx.v.zoom);
    if (Number.isFinite(medida.limiar)) zoomAtinge(ctx.v, medida.limiar);
    fits = medida.cabe && nominal;
  }
  const layout: DimLayout = { item, style, textMm, g, textAt: g.textAt, rotation: g.textRotation, w, h, fits, moved: false, box: { c: g.textAt, hw: w / 2, hh: h / 2, rot: g.textRotation } };
  if (d.textAt && Math.hypot(d.textAt.x - base.textAt.x, d.textAt.y - base.textAt.y) > 0.002) definirChamada(layout, mul(add(g.line[0], g.line[1]), 0.5), mPerMm);
  return layout;
}

/** Aparência de uma cota no desenho. */
export interface DimLook {
  color: string;
  /** Peso de papel da linha fina (linha de cota, chamadas, extensão) e do marcador. */
  fina: Espessura;
  marcador: Espessura;
  /** Multiplicador de espessura (destaque de hover/seleção). */
  fator?: number;
  /** Texto em negrito (destaque). */
  bold?: boolean;
}

/** Marcador de ponta em `tip`, voltado para `inward` (unitário, para dentro da cota). */
function markerOps(tick: DimTick, tip: Vec2, inward: Vec2, tickMm: number, mPerMm: number, look: DimLook, mk: Espessura, out: DimOps): void {
  const size = tickMm * mPerMm;
  const n = perp(inward);
  const stroke = (pts: Vec2[], closed = false): StrokeOp => ({ pts, closed, ...mk, color: look.color, alpha: 1 });
  if (tick === 'arrow-filled') {
    const p1 = add(tip, add(mul(inward, size), mul(n, size * 0.17)));
    const p2 = add(tip, add(mul(inward, size), mul(n, -size * 0.17)));
    out.fills.push({ polygons: [[[tip, p1, p2]]], color: look.color, alpha: 1 });
    out.strokes.push(stroke([tip, p1, p2], true));
  } else if (tick === 'arrow' || tick === 'arrow-open') {
    for (const side of [-1, 1]) out.strokes.push(stroke([tip, add(tip, add(mul(inward, size), mul(n, size * 0.3 * side)))]));
  } else if (tick === 'dot') {
    const r = size * 0.3;
    const pts = Array.from({ length: 16 }, (_, i) => ({ x: tip.x + Math.cos((i * Math.PI) / 8) * r, y: tip.y + Math.sin((i * Math.PI) / 8) * r }));
    out.fills.push({ polygons: [[pts]], color: look.color, alpha: 1 });
    out.strokes.push(stroke(pts, true));
  }
}

/**
 * Linha de chamada do valor: traço mais fino que a linha de cota (`leaderWeight`), símbolo na origem (ponto, traço ou
 * seta, `leaderOrigin`) e o trecho reto final até o texto. Visualmente distinta da linha de cota.
 */
function leaderOps(l: DimLayout, u: Vec2, mPerMm: number, look: DimLook, fina: Espessura, out: DimOps): void {
  const pts = l.leaderPath!;
  const lider = leaderStyleOf(l.style);
  const fino = espessuraVezes(fina, lider.weight);
  const stroke = (p: Vec2[], closed = false): StrokeOp => ({ pts: p, closed, ...fino, color: look.color, alpha: 1 });
  out.strokes.push(stroke([...pts]));
  const o = pts[0]!;
  const tam = l.style.tickSize * mPerMm;
  if (lider.origin === 'dot') {
    const r = tam * 0.18;
    const c = Array.from({ length: 16 }, (_, i) => ({ x: o.x + Math.cos((i * Math.PI) / 8) * r, y: o.y + Math.sin((i * Math.PI) / 8) * r }));
    out.fills.push({ polygons: [[c]], color: look.color, alpha: 1 });
    out.strokes.push(stroke(c, true));
  } else if (lider.origin === 'tick') {
    const n = perp(u);
    const t = mul({ x: u.x + n.x, y: u.y + n.y }, (tam * 0.5) / Math.SQRT2);
    out.strokes.push(stroke([sub(o, t), add(o, t)]));
  } else if (lider.origin === 'arrow') {
    const d = norm(sub(pts[1]!, o));
    const n = perp(d);
    const sz = tam * 0.7;
    const p1 = add(o, add(mul(d, sz), mul(n, sz * 0.17)));
    const p2 = add(o, add(mul(d, sz), mul(n, -sz * 0.17)));
    out.fills.push({ polygons: [[[o, p1, p2]]], color: look.color, alpha: 1 });
    out.strokes.push(stroke([o, p1, p2], true));
  }
}

/** Desenha uma cota disposta por `layoutDimensions`. */
export function drawDimension(l: DimLayout, scale: number, look: DimLook): DimOps {
  const out: DimOps = { fills: [], strokes: [], labels: [] };
  const mPerMm = scale / 1000;
  const f = look.fator ?? 1;
  const fina = f === 1 ? look.fina : espessuraVezes(look.fina, f);
  const mk = f === 1 ? look.marcador : espessuraVezes(look.marcador, f);
  const st = (pts: Vec2[], esp: Espessura = fina): StrokeOp => ({ pts, closed: false, ...esp, color: look.color, alpha: 1 });
  const { style } = l;
  if (l.g) {
    const g = l.g;
    for (const seg of g.extensions) out.strokes.push(st([...seg]));
    const [ta, tb] = g.line;
    const u = norm(sub(tb, ta));
    const tick = style.tick;
    // Linha de cota: o marcador de 45° ultrapassa a linha. O traço é interrompido onde passa por baixo do valor (com a
    // folga de papel de `MASCARA_MM`); quando o texto está acima/ao lado da linha, ela sai inteira.
    const sobra = tick === 'slash' ? style.tickSize * 0.35 * mPerMm : 0;
    const p0 = sub(ta, mul(u, sobra));
    const p1 = add(tb, mul(u, sobra));
    const caixa = grow(l.box, MASCARA_MM * mPerMm);
    for (const [a, b] of segmentosForaDaCaixa(p0, p1, caixa)) out.strokes.push(st([a, b]));
    if (tick === 'slash') for (const t of g.ticks) out.strokes.push(st([...t], mk));
    else {
      markerOps(tick, ta, u, style.tickSize, mPerMm, look, mk, out);
      markerOps(tick, tb, mul(u, -1), style.tickSize, mPerMm, look, mk, out);
    }
    if (l.leaderPath && l.leaderPath.length >= 2) leaderOps(l, u, mPerMm, look, fina, out);
  } else if (l.ang) {
    const g = l.ang;
    // Arco: os subtrechos que passam por baixo do valor são omitidos e os vizinhos contíguos voltam a formar uma polilinha
    // (sem interrupção, o desenho é o mesmo arco único de antes).
    const caixa = grow(l.box, MASCARA_MM * mPerMm);
    const partes: Vec2[][] = [];
    for (let i = 1; i < g.arc.length; i++) {
      for (const [p, q] of segmentosForaDaCaixa(g.arc[i - 1]!, g.arc[i]!, caixa)) {
        const ultima = partes[partes.length - 1];
        const fim = ultima?.[ultima.length - 1];
        if (fim && Math.abs(fim.x - p.x) < 1e-12 && Math.abs(fim.y - p.y) < 1e-12) ultima!.push(q);
        else partes.push([p, q]);
      }
    }
    for (const pts of partes) out.strokes.push(st(pts));
    for (const seg of g.extensions) out.strokes.push(st([...seg]));
    if (style.tick === 'slash') for (const t of g.ticks) out.strokes.push(st([...t], mk));
    else if (g.arc.length >= 2) {
      const n = g.arc.length;
      markerOps(style.tick, g.arc[0]!, norm(sub(g.arc[1]!, g.arc[0]!)), style.tickSize, mPerMm, look, mk, out);
      markerOps(style.tick, g.arc[n - 1]!, norm(sub(g.arc[n - 2]!, g.arc[n - 1]!)), style.tickSize, mPerMm, look, mk, out);
    }
  }
  if (l.item.text !== '') {
    const label: LabelOp = { ...noteLabel(l.textAt, l.item.text, l.textMm, scale, l.rotation), color: look.color };
    if (look.bold) label.bold = true;
    if (style.font) label.fontFamily = style.font;
    out.labels.push(label);
  }
  return out;
}
