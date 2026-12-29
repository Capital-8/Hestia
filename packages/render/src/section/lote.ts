import { planoDaSecao, segmentosDoCorte, type SectionLine, type SectionResult } from '@hestia/engine';
import { isLot, levelElevation, SECTION_TEXT_MM, type Id, type Lot, type PapelLadoLote, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { mix } from '../plan/color.ts';
import type { PlanPaint } from '../plan/style.ts';
import type { LabelOp, PlanTheme, StrokeOp } from '../plan/types.ts';
import { linhasDoTerrenoNoCorte } from './terreno.ts';

/**
 * Marca da divisa do lote no corte e na elevação: onde o plano da vista (a linha `a`–`b` do corte/elevação) cruza o
 * contorno do lote, sobe um traço vertical fino a partir da superfície do terreno cortado, com o rótulo "divisa" e a
 * identificação do lado (frente, lateral ou fundo). A categoria `lot` liga/desliga a marca; lote oculto na vista não
 * desenha. Sem terreno cortado disponível, o traço parte da cota do nível do lote.
 */

const TEXTOS: Record<Lang, { divisa: string; lados: Record<PapelLadoLote, string> }> = {
  pt: { divisa: 'divisa', lados: { frente: 'frente', lateral: 'lateral', fundo: 'fundo' } },
  en: { divisa: 'property line', lados: { frente: 'front', lateral: 'side', fundo: 'rear' } },
  es: { divisa: 'lindero', lados: { frente: 'frente', lateral: 'lateral', fundo: 'fondo' } },
  de: { divisa: 'Grundstücksgrenze', lados: { frente: 'Vorderseite', lateral: 'Seite', fundo: 'Rückseite' } },
  fr: { divisa: 'limite de propriété', lados: { frente: 'avant', lateral: 'côté', fundo: 'arrière' } },
  it: { divisa: 'confine', lados: { frente: 'fronte', lateral: 'lato', fundo: 'retro' } },
  pl: { divisa: 'granica działki', lados: { frente: 'przód', lateral: 'bok', fundo: 'tył' } },
};

/** Palavra "divisa" no idioma dado. */
export function textoDivisa(lang: Lang = 'pt'): string {
  return (TEXTOS[lang] ?? TEXTOS.pt).divisa;
}

/** Papel do lado do lote no idioma dado (frente, lateral ou fundo). */
export function textoLadoDivisa(lang: Lang, papel: PapelLadoLote): string {
  return (TEXTOS[lang] ?? TEXTOS.pt).lados[papel];
}

/** Rótulo da marca: "divisa: frente" (no idioma pedido). */
export function rotuloDivisa(lang: Lang, papel: PapelLadoLote): string {
  return `${textoDivisa(lang)}: ${textoLadoDivisa(lang, papel)}`;
}

/** Altura mínima da marca acima da superfície do terreno (m). */
export const ALTURA_MINIMA_MARCA_DIVISA = 1.5;

type Pt = { x: number; y: number };

export interface CruzamentoDivisa {
  loteId: Id;
  /** Índice do lado no contorno do lote. */
  lado: number;
  papel: PapelLadoLote;
  /** Distância `s` ao longo da linha do corte/elevação (coordenada x do desenho da vista). */
  s: number;
  /** Ponto em planta onde o plano cruza o lado do lote. */
  x: number;
  y: number;
}

/** Intersecção da reta `a + t·d` (0 ≤ t ≤ |d|) com um segmento p→q; null se paralela ou fora. */
function cruzaLinhaComLado(a: Pt, d: Pt, len: number, p: Pt, q: Pt): { t: number; x: number; y: number } | null {
  const ex = q.x - p.x;
  const ey = q.y - p.y;
  const denom = d.x * ey - d.y * ex;
  if (Math.abs(denom) < 1e-12) return null;
  const rx = p.x - a.x;
  const ry = p.y - a.y;
  const t = (rx * ey - ry * ex) / denom;
  const u = (rx * d.y - ry * d.x) / denom;
  const EPS = 1e-9;
  if (u < -EPS || u > 1 + EPS) return null;
  if (t < -EPS || t > len + EPS) return null;
  const tc = Math.max(0, Math.min(len, t));
  return { t: tc, x: a.x + d.x * tc, y: a.y + d.y * tc };
}

/** Cruzamentos do plano da vista (SectionLine, reto ou segmentado) com os contornos dos lotes do projeto, em ordem de lote e de `s`. */
export function cruzamentosDasDivisas(p: Pick<Project, 'elements'>, line: SectionLine | undefined): CruzamentoDivisa[] {
  if (!line) return [];
  const segmentos = segmentosDoCorte(line);
  const lotes = Object.values(p.elements)
    .filter(isLot)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: CruzamentoDivisa[] = [];
  for (const l of lotes) {
    const c = l.contorno;
    if (c.length < 3) continue;
    const achados: CruzamentoDivisa[] = [];
    for (const seg of segmentos) {
      const a = seg.line.a;
      const b = seg.line.b;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (!(len > 1e-9)) continue;
      const d = { x: dx / len, y: dy / len };
      for (let i = 0; i < c.length; i++) {
        const hit = cruzaLinhaComLado(a, d, len, c[i]!, c[(i + 1) % c.length]!);
        if (!hit) continue;
        const s = seg.offset + hit.t;
        if (achados.some((x) => Math.abs(x.s - s) < 1e-6)) continue;
        const papel = l.lados[i]?.papel ?? 'lateral';
        achados.push({ loteId: l.id, lado: i, papel, s, x: hit.x, y: hit.y });
      }
    }
    achados.sort((a, b) => a.s - b.s);
    out.push(...achados);
  }
  return out;
}

/** Cota do topo do terreno cortado em `s` (a superfície mais alta das linhas do terreno naquele s), ou undefined. */
export function cotaDoTerrenoNoCorteEm(
  p: Pick<Project, 'elements'> & Partial<Pick<Project, 'levels'>>,
  s: SectionResult,
  hidden: ReadonlySet<Id> | undefined,
  x: number,
): number | undefined {
  const linhas = linhasDoTerrenoNoCorte(p as Project, s, hidden);
  let melhor = -Infinity;
  const EPS = 1e-9;
  for (const l of linhas) {
    for (let i = 0; i + 1 < l.pontos.length; i++) {
      const a = l.pontos[i]!;
      const b = l.pontos[i + 1]!;
      if (Math.abs(a.s - b.s) < EPS) {
        if (Math.abs(x - a.s) <= 1e-6) melhor = Math.max(melhor, a.z, b.z);
        continue;
      }
      const lo = Math.min(a.s, b.s);
      const hi = Math.max(a.s, b.s);
      if (x < lo - EPS || x > hi + EPS) continue;
      const t = (x - a.s) / (b.s - a.s);
      melhor = Math.max(melhor, a.z + (b.z - a.z) * t);
    }
  }
  return Number.isFinite(melhor) ? melhor : undefined;
}

export interface OpsLoteCorte {
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/**
 * Desenho da marca da divisa no corte/elevação. `paint` é a da categoria `lot` (desligada, nada sai); `hidden` traz o
 * Hide in View/Isolar da vista. Cada cruzamento vira um traço vertical da cota do terreno cortado (ou do nível do
 * lote) até o topo da vista (pelo menos `ALTURA_MINIMA_MARCA_DIVISA` acima da base), com o rótulo no topo.
 */
export function loteCorteOps(
  p: Project,
  s: SectionResult,
  theme: PlanTheme,
  dark: boolean,
  hidden: ReadonlySet<Id> | undefined,
  paint: PlanPaint,
  scale: number,
  lang: Lang = 'pt',
): OpsLoteCorte {
  const out: OpsLoteCorte = { strokes: [], labels: [] };
  if (!paint.visible) return out;
  const line = planoDaSecao(s);
  if (!line) return out;
  const cruzamentos = cruzamentosDasDivisas(p, line).filter((c) => !hidden?.has(c.loteId));
  if (cruzamentos.length === 0) return out;
  const papel = dark ? theme.bg : '#ffffff';
  for (const c of cruzamentos) {
    const lote = p.elements[c.loteId] as Lot | undefined;
    if (!lote) continue;
    const base = cotaDoTerrenoNoCorteEm(p, s, hidden, c.s) ?? levelElevation(p, lote.levelId);
    const topo = Math.max(Number.isFinite(s.zMax) ? s.zMax : base, base + ALTURA_MINIMA_MARCA_DIVISA);
    const cor = mix(paint.color ?? lote.color ?? theme.inkSoft, papel, paint.clareamento ?? 0);
    const alpha = Math.min(1, Math.max(0.3, paint.opacidade ?? 1));
    out.strokes.push({
      pts: [{ x: c.s, y: base }, { x: c.s, y: topo }],
      closed: false,
      ...paint.proj,
      color: cor,
      alpha,
    });
    out.labels.push({
      at: { x: c.s, y: topo },
      text: rotuloDivisa(lang, c.papel),
      papel: { escala: scale, fontMm: SECTION_TEXT_MM, desvio: { mm: 1.5, ux: 1, uy: 0 } },
      align: 'left',
      color: cor,
    });
  }
  return out;
}
