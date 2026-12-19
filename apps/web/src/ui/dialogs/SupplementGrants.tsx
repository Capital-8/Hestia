import { useId, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { requiresOf } from '../../plugins/supDeps.ts';
import { Botao, Alternar, Aviso, Dica } from '../kit/index.ts';
import { Icon } from '../Icon.tsx';
import { capIcon, groupCapabilitiesByRisk, RISK_ICON, RISK_KEY, togglePermission, useCapLabel } from './SupplementReview.tsx';

interface Props {
  /** Permissões que o suplemento PEDE (manifesto). */
  requested: readonly string[];
  /** Permissões concedidas agora. */
  granted: readonly string[];
  busy?: boolean;
  /** Grava o novo conjunto. Devolve o motivo da recusa, ou `null` quando deu certo. */
  onApply: (grants: string[]) => Promise<string | null>;
}

const igual = (a: ReadonlySet<string>, b: readonly string[]): boolean => a.size === b.length && b.every((x) => a.has(x));

/**
 * Concede ou revoga permissões depois da instalação (spec 08 §3 regra 3: mudar a concessão reinicia o suplemento).
 * Marcar uma permissão marca as que ela exige; desmarcar uma desmarca as que dependem dela. Serve ao suplemento de
 * pacote e ao de processo externo: quem chama decide como gravar. As permissões aparecem por risco, com frase humana;
 * o código técnico fica em "Ver detalhes".
 */
export function SupplementGrants({ requested, granted, busy = false, onApply }: Props): ReactElement {
  const { t } = useT();
  const capLabel = useCapLabel();
  const uid = useId();
  const [sel, setSel] = useState<Set<string>>(() => new Set(granted.filter((g) => requested.includes(g))));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = !igual(sel, granted.filter((g) => requested.includes(g)));
  const faltam = requested.filter((c) => !granted.includes(c));
  const toggle = (cap: string): void => {
    setMsg(null);
    setSel((s) => togglePermission(s, cap, requested));
  };
  const aplicar = async (): Promise<void> => {
    const erro = await onApply([...sel]);
    setMsg(erro ? { ok: false, text: erro } : { ok: true, text: t('supj_perm_saved') });
  };
  const groups = groupCapabilitiesByRisk(requested);
  return (
    <div role="group" aria-label={t('supj_perm_title')} className="sup-grants">
      {requested.length === 0 ? <Dica>{t('supj_perm_none')}</Dica> : (
        <fieldset>
          <legend><b>{t('supj_perm_title')}</b> <span className="kit-dica">{t('supj_perm_count', { n: granted.filter((g) => requested.includes(g)).length, total: requested.length })}</span></legend>
          {groups.map((g) => (
            <div key={g.risk} className="sup-risk-group" data-risk={g.risk}>
              <div className="sup-risk-head">
                <Icon name={RISK_ICON[g.risk]} size={14} />
                <span>{t(RISK_KEY[g.risk])}</span>
                {g.risk === 'high' ? <span className="sup-risk-warn" role="note">{t('sup_risk_high_warn')}</span> : null}
              </div>
              {g.caps.map((cap) => {
                const deps = requiresOf(cap).filter((d) => requested.includes(d));
                const id = `${uid}-${cap}`;
                return (
                  <div key={cap} className="sup-perm-row" data-risk={g.risk}>
                    <Icon name={capIcon(cap)} size={14} />
                    <Alternar id={id} checked={sel.has(cap)} disabled={busy} onChange={() => toggle(cap)} />
                    <div className="sup-perm-text">
                      <label htmlFor={id}>{capLabel(cap)}</label>{' '}
                      <details className="sup-perm-details">
                        <summary>{t('sup_review_details')}</summary>
                        <span className="sup-detail-code">{cap}</span>
                        {deps.length ? <span> · {t('sup_review_requires', { dep: deps.join(', ') })}</span> : null}
                      </details>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </fieldset>
      )}
      {faltam.length > 0 ? <Dica>{t('supj_perm_missing', { list: faltam.map((c) => capLabel(c)).join(', ') })}</Dica> : null}
      <Dica>{t('supj_perm_note')}</Dica>
      <div className="sup-actions">
        <Botao variante="primary" disabled={busy || !dirty} onClick={() => void aplicar()}>{t('supj_perm_apply')}</Botao>
        <Botao disabled={busy || !dirty} onClick={() => { setSel(new Set(granted.filter((g) => requested.includes(g)))); setMsg(null); }}>{t('supj_perm_discard')}</Botao>
      </div>
      {msg ? <Aviso nivel={msg.ok ? 'info' : 'erro'}>{msg.text}</Aviso> : null}
    </div>
  );
}
