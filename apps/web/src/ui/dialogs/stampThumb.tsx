import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { Project, Sheet, StampTemplate } from '@hestia/model';
import { stampPreviewParts, type ViewportParts } from '@hestia/render';
import type { Lang } from '../../editor/i18n.ts';
import { GroupContent } from '../sheet/SheetGroupContent.tsx';

const cache = new WeakMap<StampTemplate, { key: readonly unknown[]; parts: ViewportParts }>();

/** Desenho da miniatura, calculado uma vez por modelo (e de novo se os dados que ele mostra mudarem). */
function partsOf(p: Project, tpl: StampTemplate, sheet: Sheet, lang: Lang): ViewportParts {
  const key = [lang, p.stampFields, p.titleData] as const;
  const hit = cache.get(tpl);
  if (hit && hit.key.every((v, i) => v === key[i])) return hit.parts;
  const parts = stampPreviewParts(p, tpl, sheet, lang);
  cache.set(tpl, { key, parts });
  return parts;
}

/** O que o desenho ocupa (mm): a tabela de revisões pode crescer para fora do bloco. */
function extent(tpl: StampTemplate, g: ViewportParts): { x0: number; y0: number; x1: number; y1: number } {
  const pts = [...g.paths.flatMap((q) => q.pts), ...g.fills.flatMap((f) => f.polygons.flat(2))];
  return {
    x0: Math.min(0, ...pts.map((q) => q.x)),
    y0: Math.min(0, ...pts.map((q) => q.y)),
    x1: Math.max(tpl.w, ...pts.map((q) => q.x)),
    y1: Math.max(tpl.h, ...pts.map((q) => q.y)),
  };
}

/** Proporção em que o selo ainda se lê num cartão; além dela a miniatura mostra um recorte ampliado. */
const WIDEST = 2.6;
const TALLEST = 0.95;

/** Trecho mostrado (SVG, y para baixo): faixa larga mostra a ponta direita; coluna alta, o pé (onde ficam o número e a obra). */
function frame(tpl: StampTemplate, g: ViewportParts): string {
  const e = extent(tpl, g);
  let x = e.x0;
  let w = e.x1 - e.x0;
  let y = tpl.h - e.y1;
  let h = e.y1 - e.y0;
  if (w / h > WIDEST) {
    x += w - h * WIDEST;
    w = h * WIDEST;
  } else if (w / h < TALLEST) {
    y += h - w / TALLEST;
    h = w / TALLEST;
  }
  return `${x - 1} ${y - 1} ${w + 2} ${h + 2}`;
}

/** Miniatura do selo pelo mesmo desenho da folha, feita só quando aparece na tela. */
export function StampThumb({ p, tpl, sheet, lang }: { p: Project; tpl: StampTemplate; sheet: Sheet; lang: Lang }): ReactElement {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === 'undefined') return setSeen(true);
    const io = new IntersectionObserver((list) => { if (list.some((e) => e.isIntersecting)) setSeen(true); }, { rootMargin: '120px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return (
    <span ref={ref} className="pr29-mini">
      {seen ? <Drawing tpl={tpl} parts={partsOf(p, tpl, sheet, lang)} /> : null}
    </span>
  );
}

function Drawing({ tpl, parts }: { tpl: StampTemplate; parts: ViewportParts }): ReactElement {
  return (
    <svg viewBox={frame(tpl, parts)} aria-hidden="true">
      <rect className="pr29-paper" x={0} y={0} width={tpl.w} height={tpl.h} />
      <GroupContent g={parts} h={tpl.h} />
    </svg>
  );
}
