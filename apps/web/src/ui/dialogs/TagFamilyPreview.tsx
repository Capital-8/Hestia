import type { ReactElement } from 'react';
import { expandTagFormat, type TagFamily } from '@hestia/model';
import './kitMigrados.css';

const SAMPLE = {
  mark: 'P01',
  type: 'P-80',
  name: 'Porta 80×210',
  width: '0,80',
  height: '2,10',
  level: 'Térreo',
} as const;

/** Prévia ao vivo de uma família de etiqueta (contorno, fundo e modelo preenchido com um exemplo). */
export function TagFamilyPreview({ family, compact = false }: { family: TagFamily; compact?: boolean }): ReactElement {
  const text = expandTagFormat(family.format, SAMPLE) || '—';
  const shapeClass = family.shape === 'none'
    ? 'plan-note'
    : `plan-note plan-note--badge plan-note--${family.shape}${family.fill ? ' plan-note--fill' : ''}`;
  const fontSize = Math.max(10, Math.min(16, family.textMm * (compact ? 5.5 : 6.8)));
  const aplicarTamanho = (el: HTMLSpanElement | null): void => {
    if (el) el.style.setProperty('--tagfam-tamanho', `${fontSize}px`);
  };
  return (
    <div className={`tagfam-preview${compact ? ' tagfam-preview--compact' : ''}`}>
      <span ref={aplicarTamanho} className={`${shapeClass} tagfam-preview-text`}>
        {text}
      </span>
    </div>
  );
}
