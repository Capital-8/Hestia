import { pointInPolygon, ringArea, type Polygon, type Vec2 } from '@hestia/geom';
import { t, type Lang } from './i18n.ts';
import { LINE_STYLE_AUTO_COLOR, LINE_STYLE_FINA } from './lineStyles.ts';
import type { DetailRegion, HatchKind, Id, Project } from './types.ts';
import { unitsOf } from './units.ts';
import { formatQuantity } from './unitsFormat.ts';

/** O que o rótulo da região exibe no centro livre do contorno. */
export type FilledRegionLabelMode = 'none' | 'name' | 'area' | 'both';
export const FILLED_REGION_LABEL_MODES: readonly FilledRegionLabelMode[] = ['none', 'name', 'area', 'both'];

/** Fundo da região: `null` (transparente), `'paper'` (cor do papel/vista — Máscara) ou `#rrggbb`. */
export type FilledRegionBackground = 'paper' | string | null;

/** Todos os padrões de hachura válidos para a região preenchida. */
export const FILLED_REGION_HATCHES: readonly HatchKind[] = [
  'none', 'solid', 'diagonal', 'cross', 'horizontal', 'vertical',
  'concrete', 'earth', 'fill', 'grass', 'timber', 'glass', 'sand', 'gravel',
  'brick', 'insulation', 'gesso', 'dots',
  'cmu', 'exposedBrick', 'rcConcrete', 'stone', 'eps', 'woolZigzag', 'gypsum', 'timberEnd', 'steel', 'aluminum', 'water',
];

/** Tipo (família) de Região preenchida. */
export interface FilledRegionType {
  id: Id;
  name: string;
  /** Padrão de hachura (`'none'`, `'solid'` ou qualquer `HatchKind`). */
  hatch: HatchKind;
  /** Cor da hachura ou do preenchimento sólido (`#rrggbb` ou `'auto'` = tinta do tema). */
  hatchColor: string;
  /** Espaçamento da hachura, em mm no papel (0,2–50 mm). */
  hatchSpacingMm: number;
  /** Ângulo de rotação da hachura, em graus (−360–360°). */
  hatchAngleDeg: number;
  /** Espessura da linha da hachura, em mm no papel (0,05–2,0 mm). */
  hatchLineMm: number;
  /** Fundo: transparente (`null`), cor do papel (`'paper'`) ou `#rrggbb`. */
  background: FilledRegionBackground;
  /** Opacidade do preenchimento (0–1); também se aplica a `hatch: 'solid'`. */
  backgroundOpacity: number;
  /** Estilo de linha do contorno (`Project.lineStyles`), ou `null` para sem contorno. */
  borderStyleId: Id | null;
  /** Rótulo automático exibido na região. */
  labelMode: FilledRegionLabelMode;
  /** Altura do texto do rótulo, em mm no papel (0,5–20 mm). */
  labelHeightMm: number;
}

export const FILLED_REGION_TYPE_DEFAULT: Id = 'frt_solida';
export const FILLED_REGION_TYPE_MASK: Id = 'frt_mascara';
export const LEGACY_REGION_DEFAULT_COLOR = '#f5d782';
/** Cor inicial do fundo quando o tipo sai de "transparente"/"papel" para uma cor escolhida (dado do tipo, não da interface). */
export const FILLED_REGION_BACKGROUND_DEFAULT_COLOR = '#d9d9d9';
export const LEGACY_REGION_ALPHA = 0.48;

const BASE = {
  hatchSpacingMm: 2.0,
  hatchAngleDeg: 0,
  hatchLineMm: 0.13,
  background: null as FilledRegionBackground,
  backgroundOpacity: 1,
  borderStyleId: LINE_STYLE_FINA as Id | null,
  labelMode: 'none' as FilledRegionLabelMode,
  labelHeightMm: 2.5,
};

/** Os 14 tipos embutidos de Região preenchida. Ids estáveis. */
export const FILLED_REGION_TYPES_DEFAULT: readonly FilledRegionType[] = [
  { ...BASE, id: FILLED_REGION_TYPE_DEFAULT, name: 'Sólida', hatch: 'solid', hatchColor: '#94a3b8', hatchSpacingMm: 1.5 },
  { ...BASE, id: FILLED_REGION_TYPE_MASK, name: 'Máscara', hatch: 'none', hatchColor: LINE_STYLE_AUTO_COLOR, hatchSpacingMm: 1.5, background: 'paper' },
  { ...BASE, id: 'frt_concreto', name: 'Concreto', hatch: 'concrete', hatchColor: '#4b5563' },
  { ...BASE, id: 'frt_terra', name: 'Terra', hatch: 'earth', hatchColor: '#7c5a3c' },
  { ...BASE, id: 'frt_aterro', name: 'Aterro', hatch: 'fill', hatchColor: '#926c47' },
  { ...BASE, id: 'frt_grama', name: 'Grama', hatch: 'grass', hatchColor: '#3f7d32', hatchSpacingMm: 2.5 },
  { ...BASE, id: 'frt_madeira', name: 'Madeira', hatch: 'timber', hatchColor: '#8b5a2b', hatchSpacingMm: 1.8 },
  { ...BASE, id: 'frt_vidro', name: 'Vidro', hatch: 'glass', hatchColor: '#3b82f6' },
  { ...BASE, id: 'frt_areia', name: 'Areia', hatch: 'sand', hatchColor: '#a18852' },
  { ...BASE, id: 'frt_brita', name: 'Brita', hatch: 'gravel', hatchColor: '#52525b' },
  { ...BASE, id: 'frt_diagonal', name: 'Diagonal', hatch: 'diagonal', hatchColor: LINE_STYLE_AUTO_COLOR },
  { ...BASE, id: 'frt_cruzada', name: 'Cruzada', hatch: 'cross', hatchColor: LINE_STYLE_AUTO_COLOR },
  { ...BASE, id: 'frt_horizontal', name: 'Horizontal', hatch: 'horizontal', hatchColor: LINE_STYLE_AUTO_COLOR },
  { ...BASE, id: 'frt_vertical', name: 'Vertical', hatch: 'vertical', hatchColor: LINE_STYLE_AUTO_COLOR },
];

/** Nomes dos 14 tipos embutidos nos sete idiomas da interface. */
const NOMES: Record<string, Record<Lang, string>> = {
  frt_solida: { pt: 'Sólida', en: 'Solid', es: 'Sólida', de: 'Vollfläche', fr: 'Pleine', it: 'Piena', pl: 'Pełna' },
  frt_mascara: { pt: 'Máscara', en: 'Masking', es: 'Máscara', de: 'Abdeckung', fr: 'Masquage', it: 'Maschera', pl: 'Maskowanie' },
  frt_concreto: { pt: 'Concreto', en: 'Concrete', es: 'Hormigón', de: 'Beton', fr: 'Béton', it: 'Calcestruzzo', pl: 'Beton' },
  frt_terra: { pt: 'Terra', en: 'Earth', es: 'Tierra', de: 'Erde', fr: 'Terre', it: 'Terra', pl: 'Ziemia' },
  frt_aterro: { pt: 'Aterro', en: 'Fill', es: 'Relleno', de: 'Aufschüttung', fr: 'Remblai', it: 'Riporto', pl: 'Nasyp' },
  frt_grama: { pt: 'Grama', en: 'Grass', es: 'Césped', de: 'Rasen', fr: 'Herbe', it: 'Erba', pl: 'Trawa' },
  frt_madeira: { pt: 'Madeira', en: 'Wood', es: 'Madera', de: 'Holz', fr: 'Bois', it: 'Legno', pl: 'Drewno' },
  frt_vidro: { pt: 'Vidro', en: 'Glass', es: 'Vidrio', de: 'Glas', fr: 'Verre', it: 'Vetro', pl: 'Szkło' },
  frt_areia: { pt: 'Areia', en: 'Sand', es: 'Arena', de: 'Sand', fr: 'Sable', it: 'Sabbia', pl: 'Piasek' },
  frt_brita: { pt: 'Brita', en: 'Gravel', es: 'Grava', de: 'Kies', fr: 'Gravier', it: 'Ghiaia', pl: 'Żwir' },
  frt_diagonal: { pt: 'Diagonal', en: 'Diagonal', es: 'Diagonal', de: 'Diagonal', fr: 'Diagonale', it: 'Diagonale', pl: 'Ukośny' },
  frt_cruzada: { pt: 'Cruzada', en: 'Crosshatch', es: 'Cruzada', de: 'Kreuzschraffur', fr: 'Croisée', it: 'Incrociata', pl: 'Kratka' },
  frt_horizontal: { pt: 'Horizontal', en: 'Horizontal', es: 'Horizontal', de: 'Horizontal', fr: 'Horizontale', it: 'Orizzontale', pl: 'Poziomy' },
  frt_vertical: { pt: 'Vertical', en: 'Vertical', es: 'Vertical', de: 'Vertikal', fr: 'Verticale', it: 'Verticale', pl: 'Pionowy' },
};

/** Tipos embutidos com o nome no idioma dado (usados na primeira edição ou na interface). */
export function filledRegionTypesDefault(lang: Lang = 'pt'): FilledRegionType[] {
  return FILLED_REGION_TYPES_DEFAULT.map((t0) => ({ ...t0, name: NOMES[t0.id]?.[lang] ?? t0.name }));
}

/** Tipos do projeto: os gravados, ou os embutidos enquanto o projeto não os editou. */
export function filledRegionTypesOf(p: Pick<Project, 'filledRegionTypes'>, lang?: Lang): readonly FilledRegionType[] {
  if (p.filledRegionTypes?.length) return p.filledRegionTypes;
  return lang ? filledRegionTypesDefault(lang) : FILLED_REGION_TYPES_DEFAULT;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const HEX3 = /^#[0-9a-fA-F]{3}$/;

/** Normaliza `#rgb` ou `#rrggbb` para `#rrggbb` minúsculo (fallback para a cor padrão legada). */
export function normalizeRegionHex(color?: string): string {
  if (typeof color === 'string') {
    const c = color.trim();
    if (HEX.test(c)) return c.toLowerCase();
    if (HEX3.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`.toLowerCase();
  }
  return LEGACY_REGION_DEFAULT_COLOR;
}

/** Tipo legado sintético equivalente a `{ color, mask }` (quando a região ainda não passou por migração). */
export function legacyFilledRegionType(color?: string): FilledRegionType {
  const col = normalizeRegionHex(color);
  return {
    ...BASE,
    id: `frt_leg_${col.slice(1)}`,
    name: `Sólida (${col.toUpperCase()})`,
    hatch: 'none',
    hatchColor: col,
    hatchSpacingMm: 1.5,
    background: col,
    backgroundOpacity: LEGACY_REGION_ALPHA,
  };
}

/** Id efetivo do tipo da região (usa `frt_mascara` / `frt_solida` se for registro legado sem `typeId`). */
export function filledRegionTypeId(r: Pick<DetailRegion, 'typeId' | 'mask' | 'color'>): Id {
  if (r.typeId) return r.typeId;
  if (r.mask) return FILLED_REGION_TYPE_MASK;
  if (r.color) return `frt_leg_${normalizeRegionHex(r.color).slice(1)}`;
  return FILLED_REGION_TYPE_DEFAULT;
}

/** Tipo efetivo da região; preserva aparência legada se `typeId` estiver ausente. */
export function filledRegionTypeFor(
  p: Pick<Project, 'filledRegionTypes'>,
  r: Pick<DetailRegion, 'typeId' | 'mask' | 'color'>,
): FilledRegionType {
  const all = filledRegionTypesOf(p);
  if (r.typeId) {
    return all.find((x) => x.id === r.typeId) ?? all.find((x) => x.id === FILLED_REGION_TYPE_DEFAULT) ?? all[0]!;
  }
  if (r.mask) {
    return all.find((x) => x.id === FILLED_REGION_TYPE_MASK) ?? FILLED_REGION_TYPES_DEFAULT[1]!;
  }
  if (r.color !== undefined) {
    const leg = legacyFilledRegionType(r.color);
    return all.find((x) => x.id === leg.id) ?? leg;
  }
  return all.find((x) => x.id === FILLED_REGION_TYPE_DEFAULT) ?? all[0]!;
}

/** Problemas do tipo (lista vazia = válido). */
export function filledRegionTypeIssues(item: FilledRegionType, lang: Lang = 'pt'): string[] {
  const out: string[] = [];
  if (!item.id) out.push(t(lang, 'md_frt_id'));
  if (!item.name || !item.name.trim()) out.push(t(lang, 'md_frt_name'));
  if (!FILLED_REGION_HATCHES.includes(item.hatch)) out.push(t(lang, 'md_frt_hatch'));
  if (item.hatchColor !== LINE_STYLE_AUTO_COLOR && !HEX.test(item.hatchColor)) out.push(t(lang, 'md_frt_color'));
  if (!Number.isFinite(item.hatchSpacingMm) || item.hatchSpacingMm < 0.2 || item.hatchSpacingMm > 50) out.push(t(lang, 'md_frt_spacing'));
  if (!Number.isFinite(item.hatchAngleDeg) || item.hatchAngleDeg < -360 || item.hatchAngleDeg > 360) out.push(t(lang, 'md_frt_angle'));
  if (!Number.isFinite(item.hatchLineMm) || item.hatchLineMm < 0.05 || item.hatchLineMm > 2) out.push(t(lang, 'md_frt_line_mm'));
  if (item.background !== null && item.background !== 'paper' && !HEX.test(item.background)) out.push(t(lang, 'md_frt_background'));
  if (!Number.isFinite(item.backgroundOpacity) || item.backgroundOpacity < 0 || item.backgroundOpacity > 1) out.push(t(lang, 'md_frt_opacity'));
  if (item.borderStyleId !== null && (typeof item.borderStyleId !== 'string' || !item.borderStyleId)) out.push(t(lang, 'md_frt_border'));
  if (!FILLED_REGION_LABEL_MODES.includes(item.labelMode)) out.push(t(lang, 'md_frt_label_mode'));
  if (!Number.isFinite(item.labelHeightMm) || item.labelHeightMm < 0.5 || item.labelHeightMm > 20) out.push(t(lang, 'md_frt_label_height'));
  return out;
}

/** Área líquida da região preenchida em metros quadrados (descontando os furos). */
export function detailRegionArea(r: Pick<DetailRegion, 'boundary' | 'holes'>): number {
  const outer = Math.abs(ringArea(r.boundary));
  const holes = (r.holes ?? []).reduce((sum, h) => sum + Math.abs(ringArea(h)), 0);
  return Math.max(0, outer - holes);
}

/** Centroide geométrico do anel externo (média ponderada pela área; cai para média dos vértices se degenerado). */
function ringCentroid(ring: readonly Vec2[]): Vec2 {
  let area6 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const cross = a.x * b.y - b.x * a.y;
    area6 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(area6) > 1e-12) return { x: cx / (3 * area6), y: cy / (3 * area6) };
  const n = Math.max(1, ring.length);
  return {
    x: ring.reduce((s, p) => s + p.x, 0) / n,
    y: ring.reduce((s, p) => s + p.y, 0) / n,
  };
}

/**
 * Ponto seguro para o rótulo da região: usa o centroide do contorno externo se ele cair dentro da região e fora de
 * qualquer furo; caso contrário, escolhe o ponto médio do maior segmento horizontal interno (garantido fora dos furos).
 */
export function detailRegionLabelPoint(r: Pick<DetailRegion, 'boundary' | 'holes'>): Vec2 {
  if (r.boundary.length === 0) return { x: 0, y: 0 };
  const poly: Polygon = [r.boundary, ...(r.holes ?? [])];
  const c = ringCentroid(r.boundary);
  if (pointInPolygon(c, poly)) return c;

  let minY = Infinity;
  let maxY = -Infinity;
  const ys = new Set<number>();
  for (const ring of poly) {
    for (const p of ring) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      ys.add(p.y);
    }
  }
  const sortedY = [...ys].sort((a, b) => a - b);
  const candidates: number[] = [c.y];
  for (let i = 0; i + 1 < sortedY.length; i++) candidates.push((sortedY[i]! + sortedY[i + 1]!) / 2);
  if (Number.isFinite(minY) && Number.isFinite(maxY) && maxY > minY) {
    for (let k = 1; k <= 7; k++) candidates.push(minY + ((maxY - minY) * k) / 8);
  }

  let bestLen = -1;
  let bestPt = c;
  for (const y of candidates) {
    const xs: number[] = [];
    for (const ring of poly) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        if ((a.y > y) === (b.y > y)) continue;
        xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    }
    xs.sort((u, v) => u - v);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const span = xs[i + 1]! - xs[i]!;
      if (span > bestLen) {
        const mid = { x: (xs[i]! + xs[i + 1]!) / 2, y };
        if (pointInPolygon(mid, poly)) {
          bestLen = span;
          bestPt = mid;
        }
      }
    }
  }
  return bestPt;
}

/** Texto do rótulo da região conforme `type.labelMode`, ou `null` quando desativado. */
export function detailRegionLabelText(
  p: Pick<Project, 'settings' | 'filledRegionTypes'>,
  r: Pick<DetailRegion, 'boundary' | 'holes' | 'typeId' | 'mask' | 'color'>,
  lang: Lang = 'pt',
): string | null {
  const type = filledRegionTypeFor(p, r);
  if (type.labelMode === 'none') return null;
  if (type.labelMode === 'name') return type.name;
  const areaText = formatQuantity(unitsOf(p, lang), 'area', detailRegionArea(r), { lang });
  if (type.labelMode === 'area') return areaText;
  return `${type.name}\n${areaText}`;
}
