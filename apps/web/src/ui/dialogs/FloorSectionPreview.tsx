import type { ReactElement } from 'react';
import { formatQuantity, coreRange, floorTypeThickness, type FloorType, type Material } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { useUnits } from '../useUnits.ts';
import { PREVIA } from './materials/previaHachura.ts';

/** Cor da camada misturada com a folha, pelos tokens do tema (sem cor fixa). */
function corDaCamada(cor: string | undefined): string {
  return `color-mix(in srgb, ${cor ?? 'var(--fg-faint)'} 45%, var(--sheet))`;
}

/**
 * Seção do piso desenhada ao vivo: as camadas empilhadas do topo (cota do piso, à esquerda) para baixo,
 * na mesma convenção de cor e hachura do tipo de parede.
 */
export function FloorSectionPreview({ type, materials }: { type: FloorType; materials: Record<string, Material> }): ReactElement {
  const { t } = useT();
  const units = useUnits();
  const W = 340;
  const H = 230;
  const top = 26;
  const bodyH = 160;
  const total = Math.max(0.01, floorTypeThickness(type));
  const k = bodyH / total;
  let y = top;
  const bands = type.layers.map((l, i) => {
    const h = Math.max(2, l.thickness * k);
    const band = { i, layer: l, y, h };
    y += h;
    return band;
  });
  const bottom = y;
  const core = coreRange(type);
  const primeira = bands[core.first];
  const ultima = bands[core.last];
  return (
    <svg className="section-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('dls_a11y_floor_section')}>
      <defs>
        {(['diagonal', 'cross', 'dots'] as const).map((h) => (
          <pattern key={h} id={`fh-${h}`} width="6" height="6" patternUnits="userSpaceOnUse">
            {h !== 'dots' && <path d="M0 6L6 0" stroke="var(--fg-soft)" strokeWidth="0.8" />}
            {h === 'cross' && <path d="M0 0L6 6" stroke="var(--fg-soft)" strokeWidth="0.8" />}
            {h === 'dots' && <circle cx="3" cy="3" r="0.7" fill="var(--fg-soft)" />}
          </pattern>
        ))}
      </defs>
      <text x={22} y={14} fontSize="10" fill="var(--fg-faint)" fontFamily="var(--font-ui)">{t('dls_svg_floor_top')}</text>
      <text x={22} y={H - 8} fontSize="10" fill="var(--fg-faint)" fontFamily="var(--font-ui)">{t('dls_svg_bottom_face')}</text>
      {bands.map((b) => {
        const m = materials[b.layer.materialId];
        const previa = m ? PREVIA[m.hatch] : undefined;
        const fill = corDaCamada(m?.color);
        const w = 260;
        const x = 22;
        const inCore = b.i >= core.first && b.i <= core.last;
        return (
          <g key={b.i}>
            <rect x={x} y={b.y} width={w} height={b.h} fill={fill} stroke="var(--fg)" strokeWidth="0.6" />
            {m && previa && (
              <rect x={x} y={b.y} width={w} height={b.h} fill={`url(#fh-${previa})`} />
            )}
            {inCore && <rect x={x} y={b.y} width={w} height={b.h} fill="none" stroke="var(--accent)" strokeWidth={1.4} />}
            {b.h > 11 && (
              <text x={x + 6} y={b.y + b.h / 2 + 3} fontSize="9" fill="var(--fg)" fontFamily="var(--font-ui)">
                {formatQuantity(units, 'smallLength', b.layer.thickness)}
              </text>
            )}
          </g>
        );
      })}
      {primeira && ultima && (
        <g stroke="var(--accent)" strokeWidth="1.2" fill="none">
          <path d={`M14 ${primeira.y}H8V${ultima.y + ultima.h}H14`} />
          <text x={7} y={(primeira.y + ultima.y + ultima.h) / 2} fontSize="9" textAnchor="middle" fill="var(--accent)" stroke="none" fontFamily="var(--font-ui)" transform={`rotate(-90 7 ${(primeira.y + ultima.y + ultima.h) / 2})`}>{t('dls_svg_core')}</text>
        </g>
      )}
      <g stroke="var(--fg-soft)" strokeWidth="0.8" fill="none">
        <path d={`M${W - 30} ${top}V${bottom}M${W - 34} ${top}H${W - 26}M${W - 34} ${bottom}H${W - 26}`} />
      </g>
      <text x={W - 36} y={(top + bottom) / 2 + 3} fontSize="10" textAnchor="end" fill="var(--fg)" fontFamily="var(--font-mono)">
        {formatQuantity(units, 'smallLength', total)}
      </text>
    </svg>
  );
}
