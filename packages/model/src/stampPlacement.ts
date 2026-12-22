import { effectiveTitleBlock, sheetInnerBox, type ProjectTitleData, type Sheet } from './sheet.ts';
import { resolveStampTemplate, type StampAnchor, type StampFieldKey, type StampRevisionTable, type StampTemplate } from './stamp.ts';

/** Onde o carimbo cai na folha e como as coordenadas do bloco viram papel. */
type WithTemplates = { stampTemplates?: StampTemplate[] };

export interface StampRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Onde o carimbo cai na folha. */
export interface StampPlacement {
  /** Caixa total (bloco principal e tabela de revisões). */
  box: StampRect;
  /** Bloco principal. */
  main: StampRect;
  /** Escala horizontal e vertical aplicada aos elementos (1 sem `stretch`). */
  sx: number;
  sy: number;
  /** Altura extra das revisões (mm). */
  extra: number;
  anchor: StampAnchor;
}

type PlacementSheet = Pick<Sheet, 'size' | 'orientation' | 'margin' | 'revisions' | 'stamp'> & Partial<Pick<Sheet, 'paperMm' | 'margins' | 'titleBlock'>>;

/** Grupos de `optionalRows` que têm ao menos um campo preenchido nesta prancha. */
export function stampOptionalRows(t: StampTemplate, s: Partial<Pick<Sheet, 'titleBlock'>>): StampFieldKey[][] {
  const tb = s.titleBlock;
  if (!t.optionalRows || !tb) return [];
  return t.optionalRows.rows.filter((r) => r.some((k) => (tb as unknown as Record<string, string | undefined>)[k]?.trim()));
}

/** Linhas ocupadas pela tabela de revisões (com cabeçalho há sempre ao menos uma em branco). */
const revisionRows = (r: StampRevisionTable, n: number): number => (r.header ? Math.max(1, n) + 1 : n);

export function stampPlacement(t: StampTemplate, s: PlacementSheet): StampPlacement {
  const inner = sheetInnerBox(s);
  const innerW = inner.x1 - inner.x0;
  const innerH = inner.y1 - inner.y0;
  const mainW = t.stretch === 'width' ? innerW : t.shrink ? Math.min(t.w, innerW) : t.w;
  const mainH = t.stretch === 'height' ? innerH : t.h;
  const revs = t.revisions && !t.revisions.area && t.stretch !== 'height' ? revisionRows(t.revisions, s.revisions?.length ?? 0) * t.revisions.rowMm : 0;
  const extra = revs + stampOptionalRows(t, s).length * (t.optionalRows?.rowMm ?? 0);
  const anchor = s.stamp?.anchor ?? 'bottom-right';
  const right = anchor.endsWith('right');
  const top = anchor.startsWith('top');
  const x = right ? inner.x1 - mainW : inner.x0;
  const mainY = top ? inner.y1 - mainH : inner.y0;
  const boxY = top ? mainY - extra : mainY;
  return {
    box: { x, y: boxY, w: mainW, h: mainH + extra },
    main: { x, y: mainY, w: mainW, h: mainH },
    sx: mainW / t.w,
    sy: mainH / t.h,
    extra,
    anchor,
  };
}

/** Converte coordenadas do bloco em mm de papel, respeitando o ponto de folga (`stretchAt`). */
export function stampMapping(t: StampTemplate, pl: StampPlacement): { x: (v: number) => number; y: (v: number) => number } {
  const axis = (origin: number, scale: number, design: number, size: number, open: boolean): ((v: number) => number) => {
    const at = t.stretchAt;
    if (!open || at === undefined || size < design) return (v) => origin + v * scale;
    const gap = size - design;
    const points = typeof at === 'number' ? [{ at, share: 1 }] : at;
    return (v) => origin + v + gap * points.reduce((sum, q) => (v >= q.at ? sum + q.share : sum), 0);
  };
  return {
    x: axis(pl.main.x, pl.sx, t.w, pl.main.w, t.stretch === 'width'),
    y: axis(pl.main.y, pl.sy, t.h, pl.main.h, t.stretch === 'height'),
  };
}

/** Caixa do carimbo da prancha na folha (para evitar sobreposição ao posicionar vistas). */
export const stampBoxOf = (p: WithTemplates & { name?: string; titleData?: ProjectTitleData }, s: PlacementSheet): StampRect =>
  stampPlacement(resolveStampTemplate(p, s), s.titleBlock ? { ...s, titleBlock: effectiveTitleBlock(p, { titleBlock: s.titleBlock }) } : s).box;
