import { useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { requiresOf, withDeps, withoutDependents } from '../../plugins/supDeps.ts';
import type { SupplementRow } from '../../plugins/supRuntime.ts';
import { Alternar, Aviso, Botao, Dica, Secao } from '../kit/index.ts';
import './kitMigrados.css';

/** Rótulo traduzido de uma permissão (`scene.read` -> chave `sup_cap_scene_read`); desconhecida mostra o próprio nome. */
export function useCapLabel(): (cap: string) => string {
  const { t } = useT();
  return (cap) => {
    const key = `sup_cap_${cap.replace(/\./g, '_')}` as keyof Dict;
    const label = t(key);
    return label === String(key) ? cap : label;
  };
}

interface Props {
  row: SupplementRow;
  /** Avisos de origem (pacote sem assinatura, pasta, atualização, selo Comunidade) já decididos pelo chamador. */
  warnings: Array<'unsigned' | 'folder' | 'replace' | 'community'>;
  readme?: string;
  busy: boolean;
  error: string | null;
  onGrant: (grants: string[]) => void;
  onLater: () => void;
}

/**
 * Tela de revisão de permissões (spec 08 §7.2): o usuário vê o que o suplemento PEDE e marca o que CONCEDE. Nada vem
 * marcado de início, salvo o que já foi concedido numa versão anterior. Marcar uma permissão marca as que ela exige.
 */
export function SupplementReview({ row, warnings, readme, busy, error, onGrant, onLater }: Props): ReactElement {
  const { t } = useT();
  const capLabel = useCapLabel();
  const [sel, setSel] = useState<Set<string>>(() => new Set(row.grants.filter((g) => row.requested.includes(g))));
  const toggle = (cap: string): void => setSel((s) => (s.has(cap) ? withoutDependents(s, cap) : withDeps(s, cap, row.requested)));
  return (
    <div role="group" aria-label={t('sup_review_title')} className="sup-review">
      <Secao titulo={t('sup_review_title')}>
        <p>{t('sup_review_intro', { name: row.name, version: row.version })}</p>
        {warnings.map((w) => <p key={w} role="note" className="kit-dica sup-warn">{t(w === 'unsigned' ? 'sup_warn_unsigned' : w === 'folder' ? 'sup_warn_folder' : w === 'community' ? 'sup_warn_community' : 'sup_warn_replace')}</p>)}
        {row.requested.length === 0 ? <Dica>{t('sup_review_none')}</Dica> : (
          <fieldset className="sup-review-fieldset">
            {row.requested.map((cap) => {
              const deps = requiresOf(cap).filter((d) => row.requested.includes(d));
              return (
                <div key={cap} className="sup-grant">
                  <Alternar checked={sel.has(cap)} onChange={() => toggle(cap)} disabled={busy}>
                    {capLabel(cap)}{' '}
                    <span className="kit-dica">({cap}{row.grants.includes(cap) ? ` · ${t('sup_review_granted')}` : ''}{deps.length ? ` · ${t('sup_review_requires', { dep: deps.join(', ') })}` : ''})</span>
                  </Alternar>
                </div>
              );
            })}
          </fieldset>
        )}
        {readme ? (
          <Secao titulo={t('sup_review_readme')} recolhivel aberta={false} estadoId="suplemento.readme">
            <pre className="sup-pre-readme">{readme}</pre>
          </Secao>
        ) : null}
        {error ? <Aviso nivel="erro">{error}</Aviso> : null}
        <div className="sup-actions">
          <Botao variante="primary" disabled={busy} onClick={() => onGrant([...sel])}>{t('sup_review_grant')}</Botao>
          <Botao disabled={busy} onClick={onLater}>{t('sup_review_later')}</Botao>
        </div>
      </Secao>
    </div>
  );
}
