import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { hashCacheEsferaMaterial, type Material } from '@hestia/model';
import { CHAVE_ESFERA } from '../../../render/materiais/filaEsferas.ts';
import { MaterialSphereThumb } from './MaterialSphereThumb.tsx';

export interface VirtualMaterialGridItem {
  id: string;
  material: Material;
  name: string;
  meta?: string;
}

export interface VirtualMaterialGridProps {
  items: readonly VirtualMaterialGridItem[];
  sphereUrls: ReadonlyMap<string, string>;
  hoverZoom?: boolean;
  draggable?: boolean;
  rowHeight?: number;
  cols?: number;
  overscan?: number;
  defaultViewportHeight?: number;
  onSelectItem: (item: VirtualMaterialGridItem) => void;
  onRequestSphere?: (material: Material, size: 96 | 256) => void;
  onScrollActivity?: () => void;
}

const HASH_CACHE = new WeakMap<Material, string>();
const DEFAULT_ROW_HEIGHT = 118;
const DEFAULT_COLS = 2;
const DEFAULT_OVERSCAN = 2;
const DEFAULT_VIEWPORT_HEIGHT = 380;
const REQUEST_SPHERE_DEBOUNCE_MS = 90;

/** Memoiza o BLAKE3 do material pela referência do objeto, zerando hash síncrono na rolagem. */
export function hashEsferaMemoizado(material: Material): string {
  let cached = HASH_CACHE.get(material);
  if (!cached) {
    cached = hashCacheEsferaMaterial(material);
    HASH_CACHE.set(material, cached);
  }
  return cached;
}

export function calcularJanelaVirtual(
  totalItems: number,
  cols: number,
  rowHeight: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = DEFAULT_OVERSCAN,
): { totalRows: number; startRow: number; endRow: number } {
  const safeCols = Math.max(1, cols);
  const safeRowHeight = Math.max(1, rowHeight);
  const totalRows = Math.ceil(totalItems / safeCols);
  if (totalRows === 0) return { totalRows: 0, startRow: 0, endRow: 0 };
  const firstVisible = Math.floor(Math.max(0, scrollTop) / safeRowHeight);
  const visibleCount = Math.max(1, Math.ceil(Math.max(safeRowHeight, viewportHeight) / safeRowHeight));
  const startRow = Math.max(0, firstVisible - overscan);
  const endRow = Math.min(totalRows, firstVisible + visibleCount + overscan);
  return { totalRows, startRow, endRow };
}

interface MaterialGridCardProps {
  item: VirtualMaterialGridItem;
  sphereUrl: string | null;
  hoverZoom: boolean;
  draggable: boolean;
  onSelect: (item: VirtualMaterialGridItem) => void;
}

const MaterialGridCard = memo(function MaterialGridCard({
  item,
  sphereUrl,
  hoverZoom,
  draggable,
  onSelect,
}: MaterialGridCardProps): ReactElement {
  return (
    <button
      type="button"
      className="rp-mat-card"
      data-material-id={item.id}
      onClick={() => onSelect(item)}
    >
      <MaterialSphereThumb
        material={item.material}
        size={96}
        url={sphereUrl}
        hoverZoom={hoverZoom}
        draggable={draggable}
      />
      <span className="rp-mat-card-name">{item.name}</span>
      {item.meta ? <span className="rp-mat-card-meta">{item.meta}</span> : null}
    </button>
  );
});

export const VirtualMaterialGrid = memo(function VirtualMaterialGrid({
  items,
  sphereUrls,
  hoverZoom = false,
  draggable = false,
  rowHeight = DEFAULT_ROW_HEIGHT,
  cols = DEFAULT_COLS,
  overscan = DEFAULT_OVERSCAN,
  defaultViewportHeight = DEFAULT_VIEWPORT_HEIGHT,
  onSelectItem,
  onRequestSphere,
  onScrollActivity,
}: VirtualMaterialGridProps): ReactElement {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(defaultViewportHeight);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? el.clientHeight;
      if (h > 0) setViewportHeight(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => () => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const handleScroll = useCallback((): void => {
    onScrollActivity?.();
    const el = scrollRef.current;
    if (!el) return;
    if (typeof requestAnimationFrame !== 'function') {
      setScrollTop(el.scrollTop);
      return;
    }
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const node = scrollRef.current;
      if (node) setScrollTop(node.scrollTop);
    });
  }, [onScrollActivity]);

  const { totalRows, startRow, endRow } = useMemo(
    () => calcularJanelaVirtual(items.length, cols, rowHeight, scrollTop, viewportHeight, overscan),
    [items.length, cols, rowHeight, scrollTop, viewportHeight, overscan],
  );

  // Solicita esferas 96 px SOMENTE dos itens visíveis e fora do caminho síncrono da rolagem/entrada.
  useEffect(() => {
    if (!onRequestSphere || endRow <= startRow) return;
    const startIdx = startRow * cols;
    const endIdx = Math.min(items.length, endRow * cols);
    const timer = setTimeout(() => {
      for (let i = startIdx; i < endIdx; i += 1) {
        const item = items[i];
        if (!item) continue;
        const key = CHAVE_ESFERA(hashEsferaMemoizado(item.material), 96);
        if (!sphereUrls.has(key)) onRequestSphere(item.material, 96);
      }
    }, REQUEST_SPHERE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [onRequestSphere, items, startRow, endRow, cols, sphereUrls]);

  const visibleRows = useMemo(() => {
    const out: Array<{ rowIndex: number; rowItems: VirtualMaterialGridItem[] }> = [];
    for (let r = startRow; r < endRow; r += 1) {
      const start = r * cols;
      out.push({
        rowIndex: r,
        rowItems: items.slice(start, start + cols),
      });
    }
    return out;
  }, [items, startRow, endRow, cols]);

  return (
    <div ref={scrollRef} className="rp-mat-vgrid-scroll" onScroll={handleScroll}>
      <div className="rp-mat-vgrid-canvas" style={{ height: `${totalRows * rowHeight}px` }}>
        {visibleRows.map((row) => (
          <div
            key={row.rowIndex}
            className="rp-mat-vgrid-row"
            style={{ top: `${row.rowIndex * rowHeight}px`, height: `${rowHeight}px` }}
          >
            {row.rowItems.map((item) => {
              const url = sphereUrls.get(CHAVE_ESFERA(hashEsferaMemoizado(item.material), 96)) ?? null;
              return (
                <MaterialGridCard
                  key={item.id}
                  item={item}
                  sphereUrl={url}
                  hoverZoom={hoverZoom}
                  draggable={draggable}
                  onSelect={onSelectItem}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
});
