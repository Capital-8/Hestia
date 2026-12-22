import type { ReactElement } from 'react';
import { LINE_STYLE_AUTO_COLOR, graphicsOf, lineStyleFor, lineWeightMm, type FilledRegionType } from '@hestia/model';
import { hatchSegments } from '@hestia/render';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';

/** Pixels por mm de papel na prévia. */
const PX_MM = 3;
const W = 240;
const H = 120;
/** Contorno externo e furo da região de exemplo, em unidades de prévia (mm de papel × `PX_MM`). */
const EXTERNO = [{ x: 14, y: 12 }, { x: 226, y: 12 }, { x: 226, y: 108 }, { x: 14, y: 108 }];
const FURO = [{ x: 92, y: 40 }, { x: 148, y: 40 }, { x: 148, y: 80 }, { x: 92, y: 80 }];

/** A hachura é gerada com y para cima (como na planta) e volta espelhada para o SVG. */
const espelhar = (r: readonly { x: number; y: number }[]): { x: number; y: number }[] => r.map((p) => ({ x: p.x, y: -p.y }));

const ring = (r: readonly { x: number; y: number }[]): string => r.map((p) => `${p.x},${p.y}`).join(' ');

/**
 * Prévia ao vivo do tipo de região preenchida: um retângulo com um furo, com o fundo, a hachura (espaçamento e espessura em
 * mm de papel, a 3 px por mm, e o ângulo do tipo) e o contorno pelo estilo de linha, como a planta o desenha.
 */
export function RegionTypePreview({ type }: { type: FilledRegionType }): ReactElement {
  const { t } = useT();
  const p = useProject();
  const hatchColor = type.hatchColor === LINE_STYLE_AUTO_COLOR ? 'currentColor' : type.hatchColor;
  // "Cor do papel" acompanha a superfície da prévia (a mesma de `.dim-style-preview`); a cor escolhida é dado do tipo.
  const bg = type.background === null ? 'none' : type.background === 'paper' ? 'var(--panel)' : type.background;
  const spacing = type.hatchSpacingMm * PX_MM;
  const segs = type.hatch === 'none' || type.hatch === 'solid' ? [] : hatchSegments([espelhar(EXTERNO), espelhar(FURO)], type.hatch, spacing, type.hatchAngleDeg);
  const style = type.borderStyleId === null ? null : lineStyleFor(p, { styleId: type.borderStyleId });
  const mm = style ? lineWeightMm(graphicsOf(p).lineWeights, style.weight, 100) : 0;
  const dash = style && style.pattern !== 'solid' ? ({ dashed: '12 6', hidden: '6 4', dotted: '2 5', 'dash-dot': '18 4 2 4' } as const)[style.pattern] : undefined;
  return (
    <svg className="dim-style-preview" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('frd_a11y_preview', { name: type.name })}>
      <defs>
        <clipPath id="frd-clip">
          <path d={`M${EXTERNO.map((q) => `${q.x} ${q.y}`).join('L')}ZM${FURO.map((q) => `${q.x} ${q.y}`).join('L')}Z`} clipRule="evenodd" />
        </clipPath>
      </defs>
      <polygon points={ring(EXTERNO)} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeDasharray="2 4" />
      <path
        d={`M${EXTERNO.map((q) => `${q.x} ${q.y}`).join('L')}ZM${FURO.map((q) => `${q.x} ${q.y}`).join('L')}Z`}
        fillRule="evenodd"
        fill={type.hatch === 'solid' ? hatchColor : bg}
        fillOpacity={type.hatch === 'solid' || type.background !== null ? type.backgroundOpacity : 0}
        stroke="none"
      />
      <g stroke={hatchColor} strokeWidth={Math.max(0.5, type.hatchLineMm * PX_MM)} strokeLinecap="butt" clipPath="url(#frd-clip)">
        {segs.map((s, i) => (
          <line key={i} x1={s.a.x} y1={-s.a.y} x2={s.b.x} y2={-s.b.y} strokeWidth={s.dot ? Math.max(1, 0.3 * PX_MM) : undefined} />
        ))}
      </g>
      {style ? (
        <g fill="none" stroke={style.color === LINE_STYLE_AUTO_COLOR ? 'currentColor' : style.color} strokeWidth={Math.max(1, mm * 5)} strokeDasharray={dash}>
          <polygon points={ring(EXTERNO)} />
          <polygon points={ring(FURO)} />
        </g>
      ) : null}
    </svg>
  );
}
