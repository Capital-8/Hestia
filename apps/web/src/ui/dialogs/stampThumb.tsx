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
      {seen ? (
        <svg viewBox={`-1 -1 ${tpl.w + 2} ${tpl.h + 2}`} aria-hidden="true">
          <rect className="pr29-paper" x={0} y={0} width={tpl.w} height={tpl.h} />
          <GroupContent g={partsOf(p, tpl, sheet, lang)} h={tpl.h} />
        </svg>
      ) : null}
    </span>
  );
}
