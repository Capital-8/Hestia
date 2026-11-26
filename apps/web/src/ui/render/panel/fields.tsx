/**
 * Campos do painel Render (F1.15) — primitivos de `UI §7.2`.
 *
 * Sem clamp: valor fora da faixa vira **erro abaixo do campo** e não é aplicado (`T-V1-009`). Cada
 * campo tem reset próprio (`↺`), mostra o escopo (`projeto`/`sessão`) e nunca usa CSS inline. Os
 * componentes não falam com sessão nem com rede: recebem `onCommit` e devolvem o valor validado.
 * As regras de valor ficam em `limits.ts` (puras, testáveis sem DOM). `Frame` e `NumberField` moram
 * em módulos próprios desde a W34 (deslizador) e seguem reexportados daqui.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { RenderFormat } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { createFieldKeyController, type FieldKeyController } from './fieldKeys.ts';
import { toggleFormat, type Choice } from './limits.ts';
import { Frame } from './Frame.tsx';

export { Frame } from './Frame.tsx';
export { NumberField, type NumberFieldProps } from './NumberField.tsx';

export interface SelectFieldProps<T extends string | number> {
  id: string;
  label: string;
  value: T;
  options: ReadonlyArray<Choice<T>>;
  hint?: string;
  scope?: 'project' | 'session';
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (value: T) => void;
  onReset?: () => void;
}

/** Select de enum: o motivo de uma opção desabilitada aparece no próprio `option`/`title`. */
export function SelectField<T extends string | number>(props: SelectFieldProps<T>): ReactElement {
  const { id, label, value, options, hint, scope, disabled, disabledReason, onCommit, onReset } = props;
  const detailId = `${id}-detalhe`;
  return (
    <Frame id={id} label={label} scope={scope} hint={hint} disabled={disabled} disabledReason={disabledReason} onReset={onReset}>
      <select
        id={id}
        className="rp-select"
        value={String(value)}
        disabled={disabled}
        aria-describedby={hint ? detailId : undefined}
        onChange={(e) => {
          const next = options.find((o) => String(o.value) === e.target.value);
          if (!next || next.disabled) return;
          onCommit(next.value);
        }}
      >
        {options.map((option) => (
          <option key={String(option.value)} value={String(option.value)} disabled={option.disabled} title={option.reason}>
            {option.label}
          </option>
        ))}
      </select>
    </Frame>
  );
}

export interface ToggleFieldProps {
  id: string;
  label: string;
  checked: boolean;
  hint?: string;
  scope?: 'project' | 'session';
  /** Fase do recurso quando a alternância existe apenas como roteiro (ex.: "F3"). */
  phase?: string;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (checked: boolean) => void;
  onReset?: () => void;
}

export function ToggleField(props: ToggleFieldProps): ReactElement {
  const { id, label, checked, hint, scope, phase, disabled, disabledReason, onCommit, onReset } = props;
  const { t } = useT();
  const detailId = `${id}-detalhe`;
  return (
    <Frame id={id} label={label} scope={scope} phase={phase} hint={hint} disabled={disabled} disabledReason={disabledReason} onReset={onReset}>
      <label className="rp-toggle">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-describedby={hint ? detailId : undefined}
          onChange={(e) => onCommit(e.target.checked)}
        />
        <span>{checked ? t('render.toggle.on') : t('render.toggle.off')}</span>
      </label>
    </Frame>
  );
}

export interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  hint?: string;
  scope?: 'project' | 'session';
  disabled?: boolean;
  disabledReason?: string;
  /** Validação do texto (sem clamp); devolve a mensagem de erro. */
  validate?: (value: string) => string | null;
  onCommit: (value: string) => void;
  onReset?: () => void;
}

export function TextField(props: TextFieldProps): ReactElement {
  const { id, label, value, placeholder, hint, scope, disabled, disabledReason, validate, onCommit, onReset } = props;
  const [text, setText] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const dirty = useRef(false);
  const keys = useRef<FieldKeyController | null>(null);
  if (!keys.current) keys.current = createFieldKeyController();
  useEffect(() => {
    if (!dirty.current) setText(value);
  }, [value]);
  const detailId = `${id}-detalhe`;
  const commit = (): void => {
    dirty.current = false;
    if (disabled) return;
    const next = text.trim();
    const problem = validate?.(next) ?? null;
    if (problem) return setError(problem);
    setError(null);
    if (next !== value) onCommit(next);
  };
  return (
    <Frame id={id} label={label} scope={scope} hint={hint} error={error} disabled={disabled} disabledReason={disabledReason} onReset={onReset}>
      <input
        id={id}
        className="rp-input wide"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? detailId : undefined}
        onChange={(e) => {
          dirty.current = true;
          keys.current?.typed();
          setText(e.target.value);
          setError(null);
        }}
        onBlur={() => {
          if (keys.current?.blur() ?? true) commit();
        }}
        onKeyDown={(e) => {
          const intent = keys.current?.keyDown(e.key) ?? 'ignore';
          if (intent === 'commit') {
            e.preventDefault();
            commit();
            e.currentTarget.blur();
            return;
          }
          if (intent === 'cancel') {
            e.preventDefault();
            dirty.current = false;
            setText(value);
            setError(null);
            e.currentTarget.blur();
          }
        }}
      />
    </Frame>
  );
}

export interface FormatsFieldProps {
  id: string;
  label: string;
  formats: readonly RenderFormat[];
  options: ReadonlyArray<Choice<RenderFormat>>;
  error?: string | null;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (formats: RenderFormat[]) => void;
  onReset?: () => void;
}

/** Formatos: desmarcar o último é impedido com mensagem (nunca escolhe outro por conta própria). */
export function FormatsField({ id, label, formats, options, error, disabled, disabledReason, onCommit, onReset }: FormatsFieldProps): ReactElement {
  const { t } = useT();
  const detailId = `${id}-detalhe`;
  const resetLabel = t('render.field.reset', { label });
  return (
    <fieldset className={`rp-field rp-formats${disabled ? ' is-disabled' : ''}`} data-field={id} aria-describedby={error ? detailId : undefined}>
      <legend>
        {label}
        {onReset && !disabled ? (
          <button type="button" className="rp-reset" aria-label={resetLabel} title={resetLabel} onClick={onReset}>
            ↺
          </button>
        ) : null}
      </legend>
      {options.map((option) => (
        <label key={option.value} className="rp-check" title={option.reason}>
          <input
            type="checkbox"
            checked={formats.includes(option.value)}
            disabled={disabled || option.disabled}
            aria-describedby={option.reason ? `${id}-${option.value}` : undefined}
            onChange={() => onCommit(toggleFormat(formats, option.value))}
          />
          <span>{option.label}</span>
          {option.reason ? (
            <span className="rp-hint" id={`${id}-${option.value}`}>
              {option.reason}
            </span>
          ) : null}
        </label>
      ))}
      {disabled && disabledReason ? <p className="rp-hint">{disabledReason}</p> : null}
      {error ? (
        <p className="rp-error" id={detailId} role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Linha desabilitada de um recurso de outra fase (`T-V1-051`): cadeado, motivo e `aria-disabled`. */
export function DisabledRow({ id, label, phase, reason }: { id: string; label: string; phase?: string; reason: string }): ReactElement {
  return (
    <div className="rp-field is-disabled" data-field={id} aria-disabled="true" title={reason}>
      <div className="rp-field-head">
        <span className="rp-label">{label}</span>
        {phase ? <span className="rp-phase">{phase}</span> : null}
        <span className="rp-lock" aria-hidden="true">
          🔒
        </span>
      </div>
      <p className="rp-hint">{reason}</p>
    </div>
  );
}
