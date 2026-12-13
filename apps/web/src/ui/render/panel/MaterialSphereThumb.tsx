import { memo, type CSSProperties, type DragEvent, type ReactElement } from 'react';
import type { Material } from '@hestia/model';

export interface MaterialSphereThumbProps {
  material: Material;
  size: 96 | 256;
  url?: string | null;
  studio?: 'neutral' | 'light' | 'dark' | 'exterior';
  /** Forma da miniatura (a imagem do motor já vem nela); `sphere` é o padrão. */
  forma?: 'sphere' | 'cloth' | 'slab';
  hoverZoom?: boolean;
  draggable?: boolean;
  selected?: boolean;
  onDragStart?: (e: DragEvent<HTMLDivElement>) => void;
  onClick?: () => void;
  className?: string;
}

/**
 * Esfera PBR do estúdio para miniaturas de material (`96 px` na grade, `256 px` no editor).
 * Enquanto o renderizador ainda não devolveu a imagem PNG em cache, mostra uma esfera CSS
 * sombreada leve (zero pixel readback de canvas).
 */
export const MaterialSphereThumb = memo(function MaterialSphereThumb({
  material,
  size,
  url,
  studio,
  forma = 'sphere',
  hoverZoom = false,
  draggable = false,
  selected = false,
  onDragStart,
  onClick,
  className,
}: MaterialSphereThumbProps): ReactElement {
  const rough = material.aparencia?.rugosidade ?? Math.max(0.05, 1 - material.gloss * 0.75);
  const metal = material.aparencia?.metal ?? 0;
  const emissive = material.aparencia?.emissivo;
  const specAlpha = Math.max(0.08, Math.min(0.95, 1 - rough * 0.85));
  const style = {
    '--rp-mat-color': material.color,
    // units-ok: variaveis CSS adimensionais de reflexo, metal e alfa
    '--rp-mat-spec': `${specAlpha.toFixed(2)}`,
    // units-ok: variavel CSS adimensional de metalicidade
    '--rp-mat-metal': `${metal.toFixed(2)}`,
    // units-ok: variavel CSS adimensional de opacidade
    '--rp-mat-alpha': `${Math.max(0.25, material.opacity).toFixed(2)}`,
    '--rp-mat-emissive': emissive && emissive.forca > 0 ? emissive.cor : 'transparent',
  } as CSSProperties;

  const classes = [
    'rp-sphere-wrap',
    size === 256 ? 'is-lg' : 'is-sm',
    hoverZoom ? 'has-hover-zoom' : '',
    selected ? 'is-selected' : '',
    forma !== 'sphere' ? `forma-${forma}` : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      style={style}
      data-studio={studio}
      draggable={draggable}
      onDragStart={(e) => {
        if (!draggable) return;
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('application/x-hestia-material', material.id);
        e.dataTransfer.setData('text/plain', material.id);
        onDragStart?.(e);
      }}
      onClick={onClick}
    >
      {url ? (
        <img
          className="rp-sphere-img"
          src={url}
          alt={material.name}
          width={size}
          height={size}
          draggable={false}
        />
      ) : (
        <div className="rp-sphere-css" role="img" aria-label={material.name} />
      )}
      {hoverZoom && url ? (
        <div className="rp-sphere-hover-zoom" aria-hidden="true">
          <img src={url} alt="" width={168} height={168} draggable={false} />
        </div>
      ) : null}
    </div>
  );
});
