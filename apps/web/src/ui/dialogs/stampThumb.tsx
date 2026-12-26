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

/** O selo inteiro (SVG, y para baixo) e, quando ele é comprido demais para se ler, o trecho a ampliar. */
function frames(tpl: StampTemplate, g: ViewportParts): { whole: string; detail: string | null; tall: boolean } {
  const e = extent(tpl, g);
  const x = e.x0;
  const y = tpl.h - e.y1;
  const w = e.x1 - e.x0;
  const h = e.y1 - e.y0;
  const box = (bx: number, by: number, bw: number, bh: number): string => `${bx - 1} ${by - 1} ${bw + 2} ${bh + 2}`;
  const whole = box(x, y, w, h);
  // Faixa larga amplia a ponta direita; coluna alta, o pé (onde ficam o número e a obra).
  if (w / h > WIDEST) return { whole, detail: box(x + w - h * WIDEST, y, h * WIDEST, h), tall: false };
  if (w / h < TALLEST) return { whole, detail: box(x, y + h - w / TALLEST, w, w / TALLEST), tall: true };
  return { whole, detail: null, tall: false };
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
  const { whole, detail, tall } = frames(tpl, parts);
  const view = (box: string, name: string): ReactElement => (
    <svg className={name} viewBox={box} aria-hidden="true">
      <rect className="pr29-paper" x={0} y={0} width={tpl.w} height={tpl.h} />
      <GroupContent g={parts} h={tpl.h} />
    </svg>
  );
  if (!detail) return view(whole, 'whole');
  return (
    <span className={`pr29-pair${tall ? ' tall' : ''}`}>
      {view(whole, 'overview')}
      {view(detail, 'detail')}
    </span>
  );
}
