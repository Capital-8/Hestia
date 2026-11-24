/**
 * Acordeão de seção do painel Render (F1.15; `UI §7.1`/`§7.2`).
 *
 * Seção habilitada: cabeçalho é um `<button>` com `aria-expanded`/`aria-controls` e reset próprio.
 * Seção de fase futura: o cabeçalho **continua no teclado** (nunca `disabled` nativo), usa
 * `aria-disabled="true"` e mostra o motivo com a fase — “Sombras — F2” (`T-V1-051`). Nada dentro dela
 * recebe foco, porque o corpo nem é renderizado.
 */

import type { ReactElement, ReactNode } from 'react';
import { useT, type Dict } from '../../../editor/i18n.ts';

/** Seções do painel na ordem de `UI §7.1`. */
export type RenderPanelSectionId =
  | 'atmosphere'
  | 'lighting'
  | 'sun'
  | 'shadows'
  | 'textures'
  | 'ground'
  | 'camera'
  | 'quality'
  | 'output';

/** Seções que só ganham corpo em fases posteriores (`PLANO-F1 §1.3`). */
export interface FutureSection {
  id: Extract<RenderPanelSectionId, 'atmosphere' | 'lighting' | 'textures'>;
  /** Chave i18n do título (`render.future.*.title`). */
  title: keyof Dict;
  phase: 'F2' | 'F3';
  /** Chave i18n do motivo (`render.future.*.reason`). */
  reason: keyof Dict;
}

/** Sombras, terreno e câmera/exposição já têm corpo (F2.7); aqui ficam só as fases seguintes. */
export const FUTURE_SECTIONS: readonly FutureSection[] = [
  { id: 'atmosphere', title: 'render.future.atmosphere.title', phase: 'F3', reason: 'render.future.atmosphere.reason' },
  { id: 'lighting', title: 'render.future.lighting.title', phase: 'F3', reason: 'render.future.lighting.reason' },
  { id: 'textures', title: 'render.future.textures.title', phase: 'F2', reason: 'render.future.textures.reason' },
];

export interface RenderSectionProps {
  id: RenderPanelSectionId;
  title: string;
  /** Resumo de uma linha mostrado no cabeçalho (ex.: estado efetivo da seção). */
  summary?: string;
  open: boolean;
  enabled?: boolean;
  /** Fase/motivo mostrado quando `enabled` é falso. */
  reason?: string;
  phase?: string;
  onToggle?: (open: boolean) => void;
  onReset?: () => void;
  resetLabel?: string;
  /** Motivo do bloqueio global (`readOnly`/captura): desabilita o `↺` da seção (A1). */
  resetBlockedReason?: string;
  children?: ReactNode;
}

export function RenderSection(props: RenderSectionProps): ReactElement {
  const { id, title, summary, open, enabled = true, reason, phase, onToggle, onReset, resetLabel, resetBlockedReason, children } = props;
  const { t } = useT();
  const bodyId = `rp-sec-${id}`;
  const reasonId = `rp-sec-${id}-motivo`;
  const expanded = enabled && open;
  const resetText = resetLabel ?? t('render.field.reset', { label: title });
  return (
    <section className={`rp-section${enabled ? '' : ' is-disabled'}`} data-section={id} data-enabled={enabled ? 'true' : 'false'}>
      <div className="rp-section-head">
        <h3 className="rp-section-title">
          <button
            type="button"
            className="rp-section-toggle"
            aria-expanded={expanded}
            aria-controls={enabled ? bodyId : undefined}
            aria-disabled={enabled ? undefined : true}
            aria-describedby={enabled ? undefined : reasonId}
            title={enabled ? undefined : reason}
            onClick={() => {
              if (!enabled) return;
              onToggle?.(!open);
            }}
          >
            <span className="rp-chevron" aria-hidden="true">
              {expanded ? '▾' : '▸'}
            </span>
            <span>{title}</span>
            {summary ? <span className="rp-section-summary">{summary}</span> : null}
            {phase ? <span className="rp-phase">{phase}</span> : null}
          </button>
        </h3>
        {enabled && onReset ? (
          <button
            type="button"
            className="rp-reset"
            aria-label={resetText}
            aria-disabled={resetBlockedReason ? true : undefined}
            title={resetBlockedReason ?? resetText}
            disabled={!!resetBlockedReason}
            onClick={() => {
              if (resetBlockedReason) return;
              onReset();
            }}
          >
            ↺
          </button>
        ) : null}
      </div>
      {enabled ? (
        expanded ? (
          <div className="rp-section-body" id={bodyId}>
            {children}
          </div>
        ) : null
      ) : (
        <p className="rp-section-reason" id={reasonId}>
          <span className="rp-lock" aria-hidden="true">
            🔒
          </span>{' '}
          {reason}
        </p>
      )}
    </section>
  );
}
