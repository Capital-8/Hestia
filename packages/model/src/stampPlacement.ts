import { effectiveTitleBlock, sheetInnerBox, type ProjectTitleData, type Sheet, type SheetViewport } from './sheet.ts';
import type { StampGridEl } from './stampGrid.ts';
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

/** Há uma célula de revisões num Quadro? Então a tabela fica dentro dele, e não por fora do selo. */
export const stampHasRevisionsCell = (t: Pick<StampTemplate, 'elements'>): boolean =>
  t.elements.some((e) => e.kind === 'grid' && e.cells.some((c) => c.special === 'revisions'));

/** Linhas ocupadas pela tabela de revisões (com cabeçalho há sempre ao menos uma em branco). */
const revisionRows = (r: StampRevisionTable, n: number): number => (r.header ? Math.max(1, n) + 1 : n);

export function stampPlacement(t: StampTemplate, s: PlacementSheet): StampPlacement {
  const inner = sheetInnerBox(s);
  const innerW = inner.x1 - inner.x0;
  const innerH = inner.y1 - inner.y0;
  const mainW = t.stretch === 'width' ? innerW : t.shrink ? Math.min(t.w, innerW) : t.w;
  const mainH = t.stretch === 'height' ? innerH : t.h;
  const revs = t.revisions && !t.revisions.area && t.stretch !== 'height' && !stampHasRevisionsCell(t) ? revisionRows(t.revisions, s.revisions?.length ?? 0) * t.revisions.rowMm : 0;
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

/** Menor faixa que sobra quando o Quadro precisa encolher as faixas livres (mm). */
const TRACK_MIN_SHRINK_MM = 8;

/**
 * Conversão bloco → papel dos elementos de um Quadro. Num selo que estica, um Quadro que ocupa o eixo inteiro e tem
 * linhas/colunas travadas mantém as travadas na medida e reparte a diferença entre as livres, na proporção delas.
 * Sem medida travada no eixo (ou se as livres não dão conta de encolher), vale a conversão do selo (`stampMapping`).
 */
export function stampGridMapping(t: StampTemplate, g: StampGridEl, pl: StampPlacement): { x: (v: number) => number; y: (v: number) => number } {
  const base = stampMapping(t, pl);
  const axis = (open: boolean, start: number, span: number, design: number, size: number, weights: readonly number[], locked: readonly number[] | undefined, origin: number, fromEnd: boolean): ((v: number) => number) | null => {
    if (!open || !locked?.length || Math.abs(start) > 0.01 || Math.abs(span - design) > 0.01) return null;
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    // Faixas na ordem da coordenada crescente (as linhas são contadas de cima para baixo).
    const tracks = weights.map((w, i) => ({ mm: (w / total) * span, free: !locked.includes(i) }));
    if (fromEnd) tracks.reverse();
    const free = tracks.reduce((a, k) => a + (k.free ? k.mm : 0), 0);
    const gap = size - design;
    if (free <= 0 || (gap < 0 && tracks.some((k) => k.free && k.mm * (1 + gap / free) < Math.min(k.mm, TRACK_MIN_SHRINK_MM)))) return null;
    const stops: [number, number][] = [[0, origin]];
    let d = 0;
    let p = origin;
    for (const k of tracks) {
      d += k.mm;
      p += k.mm + (k.free ? (gap * k.mm) / free : 0);
      stops.push([d, p]);
    }
    return (v) => {
      let i = 1;
      while (i < stops.length - 1 && v > stops[i]![0]) i++;
      const [d0, p0] = stops[i - 1]!;
      const [d1, p1] = stops[i]!;
      return p0 + ((v - d0) * (p1 - p0)) / (d1 - d0 || 1);
    };
  };
  return {
    x: axis(t.stretch === 'width', g.x, g.w, t.w, pl.main.w, g.cols, g.lockedCols, pl.main.x, false) ?? base.x,
    y: axis(t.stretch === 'height', g.y, g.h, t.h, pl.main.h, g.rows, g.lockedRows, pl.main.y, true) ?? base.y,
  };
}

/** Caixa do carimbo da prancha na folha (para evitar sobreposição ao posicionar vistas). */
export const stampBoxOf = (p: WithTemplates & { name?: string; titleData?: ProjectTitleData }, s: PlacementSheet): StampRect =>
  stampPlacement(resolveStampTemplate(p, s), s.titleBlock ? { ...s, titleBlock: effectiveTitleBlock(p, { titleBlock: s.titleBlock }) } : s).box;

const retangulosSobrepostos = (a: StampRect, b: StampRect, folga = 0): boolean =>
  a.x < b.x + b.w + folga && b.x < a.x + a.w + folga && a.y < b.y + b.h + folga && b.y < a.y + a.h + folga;

const FOLGA_SELO_MM = 10;
const FOLGA_ENTRE_VISTAS_MM = 14;
const FOLGA_BORDA_MM = 4;
const TAM_MIN_VISTA_MM = 40;

/**
 * Ajusta automaticamente vistas que estejam cobertas pelo carimbo (selo), sem alterar o projeto salvo.
 * Quando nenhuma vista sobrepõe o selo, devolve o mesmo array original (`s.viewports`).
 */
export function viewportsForaDoSelo(
  p: WithTemplates & { name?: string; titleData?: ProjectTitleData },
  s: Sheet,
): SheetViewport[] {
  const selo = stampBoxOf(p, s);
  const atingidas = s.viewports.filter((v) => retangulosSobrepostos({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h }, selo));
  if (atingidas.length === 0) return s.viewports;

  const inner = sheetInnerBox(s);
  const caixas = s.viewports.map((v) => ({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h }));
  const yBaseSelo = selo.y + selo.h + FOLGA_SELO_MM;
  const yTopoMax = inner.y1 - FOLGA_BORDA_MM;

  // Tenta elevar cada coluna afetada acima do selo, preservando a vista inferior e comprimindo a de cima se necessário.
  const elevadas = caixas.map((c) => ({ ...c }));
  let okElevacao = true;
  for (let i = 0; i < s.viewports.length; i++) {
    const ci = elevadas[i]!;
    if (!retangulosSobrepostos(ci, selo)) continue;
    const coluna: number[] = [];
    for (let j = 0; j < s.viewports.length; j++) {
      const cj = elevadas[j]!;
      if (cj.x < ci.x + ci.w && ci.x < cj.x + cj.w && cj.y >= ci.y - 1e-6) coluna.push(j);
    }
    coluna.sort((a, b) => elevadas[a]!.y - elevadas[b]!.y);
    let cursorY = yBaseSelo;
    for (let k = 0; k < coluna.length; k++) {
      const idx = coluna[k]!;
      const c = elevadas[idx]!;
      if (k === coluna.length - 1 && cursorY + c.h > yTopoMax) {
        const disponivel = yTopoMax - cursorY;
        if (disponivel < TAM_MIN_VISTA_MM) {
          okElevacao = false;
          break;
        }
        c.y = cursorY;
        c.h = disponivel;
      } else {
        c.y = Math.max(c.y, cursorY);
      }
      cursorY = c.y + c.h + FOLGA_ENTRE_VISTAS_MM;
    }
    if (!okElevacao) break;
  }

  const valido = (lista: readonly StampRect[]): boolean => {
    for (let i = 0; i < lista.length; i++) {
      const a = lista[i]!;
      if (a.w < TAM_MIN_VISTA_MM || a.h < TAM_MIN_VISTA_MM) return false;
      if (a.x < inner.x0 - 1e-6 || a.y < inner.y0 - 1e-6 || a.x + a.w > inner.x1 + 1e-6 || a.y + a.h > inner.y1 + 1e-6) return false;
      if (retangulosSobrepostos(a, selo)) return false;
      for (let j = i + 1; j < lista.length; j++) {
        if (retangulosSobrepostos(a, lista[j]!)) return false;
      }
    }
    return true;
  };

  let escolhidas: StampRect[] | null = okElevacao && valido(elevadas) ? elevadas : null;

  if (!escolhidas) {
    const recuadas = caixas.map((c) => {
      if (!retangulosSobrepostos(c, selo)) return { ...c };
      return { ...c, x: selo.x - FOLGA_BORDA_MM - c.w };
    });
    if (valido(recuadas)) escolhidas = recuadas;
  }

  if (!escolhidas) return s.viewports;

  return s.viewports.map((v, i) => {
    const c = escolhidas![i]!;
    if (Math.abs(c.x - v.at.x) < 1e-6 && Math.abs(c.y - v.at.y) < 1e-6 && Math.abs(c.w - v.size.w) < 1e-6 && Math.abs(c.h - v.size.h) < 1e-6) {
      return v;
    }
    const dx = c.x - v.at.x;
    const dy = c.y - v.at.y;
    return {
      ...v,
      at: { x: c.x, y: c.y },
      size: { w: c.w, h: c.h },
      ...(v.anchor ? { anchor: { x: v.anchor.x + dx, y: v.anchor.y + dy } } : {}),
    };
  });
}
