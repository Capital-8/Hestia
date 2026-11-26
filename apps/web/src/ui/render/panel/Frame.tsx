/**
 * Moldura de um campo do painel Render (`UI §7.2`): rótulo, escopo, dica, erro e reset.
 *
 * O rótulo é um `<label>` normal (clique foca o campo), mas campos numéricos podem passar
 * `labelProps` para tornar o próprio rótulo arrastável (W34). Nada aqui conhece sessão ou projeto.
 */

import type { HTMLAttributes, ReactElement, ReactNode } from 'react';
import { useT } from '../../../editor/i18n.ts';

export interface FrameProps {
  id: string;
  label: string;
  scope?: 'project' | 'session';
  phase?: string;
  hint?: string;
  error?: string | null;
  warning?: string | null;
  disabled?: boolean;
  disabledReason?: string;
  onReset?: () => void;
  /** Ponteiro/teclado do rótulo (arrasto horizontal e duplo clique de reset nos campos numéricos). */
  labelProps?: HTMLAttributes<HTMLLabelElement>;
  children: ReactNode;
}

export function Frame({
  id,
  label,
  scope,
  phase,
  hint,
  error,
  warning,
  disabled,
  disabledReason,
  onReset,
  labelProps,
  children,
}: FrameProps): ReactElement {
  const { t } = useT();
  const detailId = `${id}-detalhe`;
  const resetLabel = t('render.field.reset', { label });
  const { className: labelClass, ...labelRest } = labelProps ?? {};
  return (
    <div className={`rp-field${disabled ? ' is-disabled' : ''}`} data-field={id} title={hint ?? disabledReason}>
      <div className="rp-field-head">
        <label {...labelRest} htmlFor={id} className={labelClass}>
          {label}
        </label>
        {scope ? <span className="rp-scope">{scope === 'session' ? t('render.scope.session') : t('render.scope.project')}</span> : null}
        {phase ? <span className="rp-phase">{phase}</span> : null}
        {disabled ? (
          <span className="rp-lock" aria-hidden="true">
            🔒
          </span>
        ) : null}
        {onReset && !disabled ? (
          <button type="button" className="rp-reset" aria-label={resetLabel} title={resetLabel} onClick={onReset}>
            ↺
          </button>
        ) : null}
      </div>
      {children}
      {disabled && disabledReason ? <p className="rp-hint">{disabledReason}</p> : null}
      {error ? (
        <p className="rp-error" id={detailId} role="alert">
          {error}
        </p>
      ) : warning ? (
        <p className="rp-warn" id={detailId}>
          {warning}
        </p>
      ) : hint ? (
        <p className="rp-hint" id={detailId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
