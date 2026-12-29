import { angularDimensionGeometry, dimensionFormatStyle, dimensionGeometry, dimensionLeaderPath, dimensionPoints, dimensionStyleFor, dimensionText, elementTagText, isOpening, isWall, levelDimensions, levelTexts, planViewAnnotationsOf, planViewFor, tagFamilyFor, unitsOf, type Dimension, type DimensionStyle, type DimTick, type ElementTag, type Id, type Project, type DetailRegion, detailLineSegments, filledRegionTypeFor } from '@hestia/model';
import { resolveAngularDimension } from '@hestia/engine';
import type { DxfPoint } from './dxf.ts';
import type { DxfTextEntity } from './dxfDoc.ts';
import { dxfHatchPatterns, type DxfHatchEntity } from './dxfHatch.ts';

/** Camadas das anotações da planta (decisão 0019): cotas em LINE e TEXT; textos livres em TEXT. */
export const DXF_LAYER_COTAS = 'COTAS';
export const DXF_LAYER_TEXTOS = 'TEXTOS';
export const DXF_LAYER_DETALHE = 'DETALHE';
export const DXF_LAYER_ETIQUETAS = 'ETIQUETAS';

export interface DxfNoteText {
  at: DxfPoint;
  text: string;
  /** Altura em metros de desenho (já na escala da vista). */
  height: number;
  /** Graus, anti-horário. */
  rotation: number;
  layer: string;
}

/** Anotações do nível para o DXF: linhas de cota (camada `COTAS`) e textos (`COTAS` para o valor, `TEXTOS` para o livre). */
export interface DxfNotes {
  lines: Array<[DxfPoint, DxfPoint]>;
  texts: DxfNoteText[];
  otherLines?: Array<{ a: DxfPoint; b: DxfPoint; layer: string }>;
  /** Polilinhas fechadas das anotações (contorno da etiqueta em círculo/hexágono/retângulo), na camada dada. */
  polylines?: Array<{ pts: DxfPoint[]; closed: boolean; layer: string }>;
  /** Contornos das regiões preenchidas (externo e furos), como polilinhas fechadas na camada de detalhe. */
  regions?: DxfPoint[][];
  /** Hachuras das regiões preenchidas (entidade HATCH). Em metros de desenho, já na escala da vista. */
  hatches?: Array<Omit<DxfHatchEntity, 'layer'>>;
}

/**
 * Contorno da etiqueta (círculo/hexágono/retângulo) no DXF, em metros de desenho, centrado no ponto do texto e girado
 * pela orientação da etiqueta. Mesma aproximação de tamanho do desenho na prancha (`convert.ts`), para o contorno da
 * família de esquadria sair também no DXF (antes só o texto saía).
 */
const larguraTextoCaixaMm = (texto: string, sizeMm: number): number => {
  let em = 0;
  for (const ch of texto) {
    if (ch === ' ' || ch === '.' || ch === ',') em += 0.28;
    else if (ch === 'Ø' || ch === 'ø') em += 0.78;
    else if (ch >= 'A' && ch <= 'Z') em += 0.67;
    else em += 0.56;
  }
  return em * sizeMm;
};

export function tagBadgePolyline(p: Project, tag: Pick<ElementTag, 'at' | 'orientation' | 'familyId' | 'property'>, value: string, mPerMm: number): { pts: DxfPoint[]; closed: boolean; layer: string } | null {
  const family = tagFamilyFor(p.settings, tag);
  if (family.shape === 'none' || value === '') return null;
  const size = family.textMm * mPerMm;
  const lines = value.split('\n');
  const textW = Math.max(size * 0.2, ...lines.map((s) => larguraTextoCaixaMm(s, size)));
  const textH = lines.length * size * 1.15;
  const local: DxfPoint[] = [];
  if (family.shape === 'circle') {
    const r = Math.max(textW + 0.8 * size, textH + 0.76 * size, 2.1 * size) / 2;
    for (let i = 0; i < 32; i++) {
      const a = (2 * Math.PI * i) / 32;
      local.push({ x: r * Math.cos(a), y: r * Math.sin(a) });
    }
  } else if (family.shape === 'hexagon') {
    const hw = (textW + 1.7 * size) / 2;
    const hh = (textH + 0.8 * size) / 2;
    local.push({ x: -hw / 2, y: hh }, { x: hw / 2, y: hh }, { x: hw, y: 0 }, { x: hw / 2, y: -hh }, { x: -hw / 2, y: -hh }, { x: -hw, y: 0 });
  } else {
    const hw = (textW + 1.0 * size) / 2;
    const hh = (textH + 0.56 * size) / 2;
    local.push({ x: -hw, y: hh }, { x: hw, y: hh }, { x: hw, y: -hh }, { x: -hw, y: -hh });
  }
  const rad = (((tag.orientation === 'vertical' ? 90 : 0)) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    pts: local.map((q) => ({ x: tag.at.x + q.x * cos - q.y * sin, y: tag.at.y + q.x * sin + q.y * cos })),
    closed: true,
    layer: DXF_LAYER_ETIQUETAS,
  };
}

/** Marcas de ponta da cota no DXF (traço/ponto/seta), na escala da vista. Exportada para o DXF do corte/elevação. */
export function dimensionMarks(a: DxfPoint, b: DxfPoint, slash: Array<[DxfPoint, DxfPoint]>, style: DimTick | undefined, mPerMm: number): Array<[DxfPoint, DxfPoint]> {
  if (!style || style === 'slash') return slash;
  const dx = b.x - a.x; const dy = b.y - a.y; const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len; const uy = dy / len; const nx = -uy; const ny = ux;
  // `arrow-open`/`arrow-filled` saem como seta de duas linhas no DXF (o preenchimento é do desenho na tela).
  const r = (style === 'dot' ? 1.2 : 2.5) * mPerMm;
  if (style === 'arrow' || style === 'arrow-open' || style === 'arrow-filled') return [a, b].flatMap((tip, i) => {
    const inward = i === 0 ? 1 : -1;
    return [-1, 1].map((side): [DxfPoint, DxfPoint] => [tip, { x: tip.x + ux * inward * r + nx * r * 0.45 * side, y: tip.y + uy * inward * r + ny * r * 0.45 * side }]);
  });
  const circles = [a, b].flatMap((c) => Array.from({ length: 16 }, (_, i) => {
    const j = (i + 1) % 16;
    return [{ x: c.x + Math.cos(i * Math.PI / 8) * r, y: c.y + Math.sin(i * Math.PI / 8) * r }, { x: c.x + Math.cos(j * Math.PI / 8) * r, y: c.y + Math.sin(j * Math.PI / 8) * r }] as [DxfPoint, DxfPoint];
  }));
  return circles;
}

/**
 * Cotas de uma vista no DXF, com o estilo da família de cada cota (ou o global) e na escala da vista: as mesmas folgas,
 * marcas e convenção de leitura do desenho, e o valor formatado pela família. Geometria em metros de desenho. `levelId`
 * só serve às cotas angulares (a referência de parede da planta); no corte/elevação a geometria já vem resolvida.
 */
export function dimensionLinesDxfOf(
  p: Project,
  levelId: Id | null,
  dims: readonly Dimension[],
  scale: number,
  out: DxfNotes,
): void {
  const mPerMm = scale / 1000;
  const units = unitsOf(p);
  out.otherLines ??= [];
  const styleOf = (d: Dimension): DimensionStyle => dimensionStyleFor(p.settings, d);
  for (const d of dims) {
    const style = styleOf(d);
    const textMm = d.textHeight ?? style.textHeight;
    const value = dimensionText(p, d, units, dimensionFormatStyle(style));
    if (d.angular) {
      const rd = levelId ? resolveAngularDimension(p, levelId, d) : d;
      const g = angularDimensionGeometry(rd);
      if (!g) continue;
      for (let i = 1; i < g.arc.length; i++) out.lines.push([g.arc[i - 1]!, g.arc[i]!]);
      out.lines.push(...g.extensions, ...g.ticks);
      out.texts.push({ at: d.textAt ?? g.textAt, text: value, height: textMm * mPerMm, rotation: g.textRotation, layer: DXF_LAYER_COTAS });
      continue;
    }
    const { a, b } = dimensionPoints(p, d);
    const g = dimensionGeometry(a, b, d.offset, mPerMm, textMm, d.textAt, {
      extensionGapMm: style.extensionGap,
      extensionOvershootMm: style.extensionOvershoot,
      tickHalfMm: style.tickSize / 2,
      textGapMm: style.textGap,
      centered: style.textPlacement === 'centered',
      readConvention: style.readConvention,
    });
    out.lines.push(g.line, ...g.extensions, ...dimensionMarks(g.line[0], g.line[1], g.ticks, d.tickStyle ?? style.tick, mPerMm));
    if (d.textAt && d.leader !== false && Math.hypot(d.textAt.x - g.textAt.x, d.textAt.y - g.textAt.y) > 0.002) {
      // Chamada do valor: origem no meio da linha de cota, cotovelo (se houver) e trecho reto junto ao texto (mesma regra do desenho).
      const origem = { x: (g.line[0].x + g.line[1].x) / 2, y: (g.line[0].y + g.line[1].y) / 2 };
      const hw = (Math.max(1, value.length) * textMm * 0.6 * mPerMm) / 2;
      const caminho = dimensionLeaderPath({ c: d.textAt, hw, rot: g.textRotation }, origem, style, mPerMm, d.leaderElbow);
      for (let i = 0; i + 1 < caminho.length; i++) out.otherLines!.push({ a: caminho[i]!, b: caminho[i + 1]!, layer: DXF_LAYER_COTAS });
    }
    out.texts.push({ at: d.textAt ?? g.textAt, text: value, height: textMm * mPerMm, rotation: g.textRotation, layer: DXF_LAYER_COTAS });
  }
}

/** Texto de uma etiqueta de elemento (o mesmo valor da tela), ou vazio quando o hóspede sumiu. Planta e corte/elevação. */
export function tagValueText(p: Project, tag: ElementTag): string {
  return elementTagText(p, tag);
}

/**
 * Anotações do nível em metros de desenho. `scale` é o denominador da vista (1:100 → 100): 1 mm de papel = scale/1000 m.
 * Quem chama decide a visibilidade da categoria (a geometria sai inteira aqui). `planId` (decisão 0060 §7): planta de
 * disciplina resolvida neste nível sai só com as anotações dela; ausente ou que não resolve = as do nível, como antes.
 */
export function notesDxfOf(p: Project, levelId: Id, scale: number, planId?: Id): DxfNotes {
  const mPerMm = scale / 1000;
  const out: DxfNotes = { lines: [], texts: [], otherLines: [] };
  const pv = planViewFor(p, levelId, planId);
  const own = pv ? planViewAnnotationsOf(pv) : undefined;
  dimensionLinesDxfOf(p, levelId, own ? own.dimensions : levelDimensions(p, levelId), scale, out);
  for (const t of own ? own.texts : levelTexts(p, levelId)) {
    if (t.leader) for (let i = 1; i < t.leader.length; i++) out.otherLines!.push({ a: t.leader[i - 1]!, b: t.leader[i]!, layer: DXF_LAYER_TEXTOS });
    out.texts.push({ at: t.at, text: t.text, height: t.height * mPerMm, rotation: t.rotation, layer: DXF_LAYER_TEXTOS });
  }
  const level = p.levels.find((l) => l.id === levelId);
  for (const line of own ? own.detailLines : level?.detailLines ?? []) for (const [a, b] of detailLineSegments(line)) out.otherLines!.push({ a, b, layer: DXF_LAYER_DETALHE });
  for (const tag of own ? own.tags : level?.tags ?? []) {
    if (!p.elements[tag.hostId]) continue;
    const value = tagValueText(p, tag);
    if (tag.leader) {
      const e = p.elements[tag.hostId]!;
      const host = isOpening(e) ? p.elements[e.hostId] : e;
      const anchor = host ? isWall(host) ? { x: (host.a.x + host.b.x) / 2, y: (host.a.y + host.b.y) / 2 } : 'point' in host ? host.point : 'boundary' in host && (host.boundary?.length ?? 0) > 0 && host.boundary ? { x: host.boundary.reduce((s, q) => s + q.x, 0) / host.boundary.length, y: host.boundary.reduce((s, q) => s + q.y, 0) / host.boundary.length } : null : null;
      if (anchor) out.otherLines!.push({ a: anchor, b: tag.at, layer: DXF_LAYER_ETIQUETAS });
    }
    if (value) {
      const family = tagFamilyFor(p.settings, tag);
      const rot = tag.orientation === 'vertical' ? 90 : 0;
      const rad = (rot * Math.PI) / 180;
      const size = family.textMm * mPerMm;
      const lines = value.split('\n');
      const lineH = size * 1.15;
      const badge = tagBadgePolyline(p, tag, value, mPerMm);
      if (badge) (out.polylines ??= []).push(badge);
      lines.forEach((line, i) => {
        const dy = lines.length > 1 ? ((lines.length - 1) / 2 - i) * lineH : 0;
        out.texts.push({
          at: { x: tag.at.x - dy * Math.sin(rad), y: tag.at.y + dy * Math.cos(rad) },
          text: line,
          height: size,
          rotation: rot,
          layer: DXF_LAYER_ETIQUETAS,
        });
      });
    }
  }
  return { ...out, ...regionsDxfOf(p, own ? own.detailRegions : level?.detailRegions ?? [], scale) };
}

/**
 * Regiões preenchidas no DXF: o contorno de cada uma (externo e furos) e a HATCH do tipo (fundo sólido e hachura, com o
 * passo em mm de papel na escala da vista e o ângulo do tipo). A Máscara não tem HATCH (ela só esconde o modelo na tela).
 */
export function regionsDxfOf(p: Project, regions: readonly DetailRegion[], scale: number): Pick<DxfNotes, 'regions' | 'hatches'> {
  const rings: DxfPoint[][] = [];
  const hatches: NonNullable<DxfNotes['hatches']> = [];
  const mPerMm = scale / 1000;
  for (const r of regions) {
    if (r.boundary.length < 3) continue;
    const type = filledRegionTypeFor(p, r.typeId || r.mask || r.color !== undefined ? r : { ...r, color: '#f5d782' });
    const loops = [r.boundary, ...(r.holes ?? [])].filter((x) => x.length >= 3);
    if (type.borderStyleId !== null) rings.push(...loops);
    const rgb = (c: string): { rgb?: string } => (/^#[0-9a-fA-F]{6}$/.test(c) ? { rgb: c } : {});
    if (type.background !== null && type.background !== 'paper' && type.hatch !== 'solid') hatches.push({ kind: 'hatch', loops, pattern: 'SOLID', solid: true, ...rgb(type.background) });
    if (type.hatch === 'solid') hatches.push({ kind: 'hatch', loops, pattern: 'SOLID', solid: true, ...rgb(type.hatchColor) });
    else if (type.hatch !== 'none') {
      for (const h of dxfHatchPatterns(type.hatch, type.hatchSpacingMm * mPerMm, type.hatchAngleDeg)) {
        hatches.push({ kind: 'hatch', loops, pattern: h.pattern, scale: h.scale, angle: type.hatchAngleDeg, lines: h.lines, ...rgb(type.hatchColor) });
      }
    }
  }
  return { regions: rings, ...(hatches.length ? { hatches } : {}) };
}

/**
 * Texto para o grupo 1 do DXF: o que não é ASCII visível vira `\U+XXXX`. O AutoCAD lê o R2000 (AC1015) em página de código legada (com
 * `$DWGCODEPAGE` da página 1252), então o UTF-8 cru sairia como dois caracteres por acento; e uma quebra de linha no valor
 * partiria o par código/valor do arquivo. O `\U+XXXX` é lido por todas as versões do AutoCAD.
 */
export function dxfEscapeText(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, (ch) => `\\U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
}

/** Entidade TEXT do documento R2000 para uma anotação: centrada no ponto (72 = 1 e 73 = 2), o escritor escapa o texto. */
export function dxfTextEntity(t: DxfNoteText): DxfTextEntity {
  return { kind: 'text', layer: t.layer, at: t.at, height: t.height, text: t.text, rotation: t.rotation, centered: true };
}
