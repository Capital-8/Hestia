/**
 * Acordeão de seção do painel Render (F1.15; `UI §7.1`/`§7.2`).
 *
 * Seção habilitada: cabeçalho é um `<button>` com `aria-expanded`/`aria-controls` e reset próprio.
 * Seção de fase futura: o cabeçalho **continua no teclado** (nunca `disabled` nativo), usa
 * `aria-disabled="true"` e mostra o motivo com a fase — “Sombras — F2” (`T-V1-051`). Nada dentro dela
 * recebe foco, porque o corpo nem é renderizado.
 */

import type { ReactElement, ReactNode } from 'react';

/** Seções do painel na ordem de `UI §7.1`. */
export type RenderPanelSectionId = 'atmosphere' | 'lighting' | 'shadows' | 'textures' | 'ground' | 'camera' | 'quality' | 'output';

/** Seções que só ganham corpo em fases posteriores (`PLANO-F1 §1.3`). */
export interface FutureSection {
  id: Extract<RenderPanelSectionId, 'atmosphere' | 'lighting' | 'shadows' | 'textures' | 'ground' | 'camera'>;
  title: string;
  phase: 'F2' | 'F3';
  reason: string;
}

export const FUTURE_SECTIONS: readonly FutureSection[] = [
  { id: 'atmosphere', title: 'Atmosfera', phase: 'F3', reason: 'Atmosfera — F3: sol, nuvens, névoa e céu físico entram na fase 3.' },
  { id: 'lighting', title: 'Iluminação', phase: 'F3', reason: 'Iluminação — F3: IBL e exposição da atmosfera entram na fase 3.' },
  { id: 'shadows', title: 'Sombras', phase: 'F2', reason: 'Sombras — F2: CSM e PCSS entram na fase 2.' },
  { id: 'textures', title: 'Texturas e materiais', phase: 'F2', reason: 'Texturas e materiais — F2: PBR e overrides entram na fase 2.' },
  { id: 'ground', title: 'Terreno e contexto', phase: 'F2', reason: 'Terreno — F2: modos projeto/plano/nenhum entram na fase 2.' },
  { id: 'camera', title: 'Câmera e exposição', phase: 'F2', reason: 'Câmera e exposição — F2: exposição automática e DOF entram na fase 2.' },
];

export interface RenderSectionProps {
  id: RenderPanelSectionId;
  title: string;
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
  const { id, title, open, enabled = true, reason, phase, onToggle, onReset, resetLabel, resetBlockedReason, children } = props;
  const bodyId = `rp-sec-${id}`;
  const reasonId = `rp-sec-${id}-motivo`;
  const expanded = enabled && open;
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
            {phase ? <span className="rp-phase">{phase}</span> : null}
          </button>
        </h3>
        {enabled && onReset ? (
          <button
            type="button"
            className="rp-reset"
            aria-label={resetLabel ?? `Restaurar ${title}`}
            aria-disabled={resetBlockedReason ? true : undefined}
            title={resetBlockedReason ?? resetLabel ?? `Restaurar ${title}`}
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
