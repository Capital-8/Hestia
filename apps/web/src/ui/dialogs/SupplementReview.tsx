import { useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { requiresOf, withDeps, withoutDependents } from '../../plugins/supDeps.ts';
import type { SupplementRow } from '../../plugins/supRuntime.ts';
import { Icon } from '../Icon.tsx';
import { Alternar, Botao, Dica, Secao } from '../kit/index.ts';

export type PermissionRisk = 'low' | 'medium' | 'high';

/** Classificação de apresentação das permissões: não altera o que cada permissão permite. */
const CAP_RISK: Readonly<Record<string, PermissionRisk>> = {
  'scene.read': 'low',
  'camera.read': 'low',
  'events.subscribe': 'low',
  'events.model': 'low',
  'camera.write': 'medium',
  'overrides.write': 'low',
  'model.read': 'low',
  'model.write': 'medium',
  'plugindata.rw': 'medium',
  'ui.commands': 'low',
  'ui.ribbon': 'low',
  'ui.panels': 'low',
  'ui.dialogs': 'low',
  'ui.webview': 'medium',
  'ui.tools': 'medium',
  'io.import': 'high',
  'io.export': 'high',
  'io.file': 'high',
  'checks.run': 'low',
  'content.families': 'medium',
  'content.materials': 'medium',
  'content.schedules': 'medium',
  'net.fetch': 'high',
  'actions.model': 'medium',
  'actions.project': 'medium',
  'actions.docs': 'medium',
  'actions.content': 'medium',
  'actions.contribute': 'low',
  'view.capture': 'low',
  'session.own': 'medium',
  'jobs.run': 'low',
  'geometry.query': 'low',
  'geometry.kernel': 'medium',
  'view.overlay': 'low',
};

const CAP_ICON: Readonly<Record<string, string>> = {
  'scene.read': 'eye',
  'camera.read': 'eye',
  'camera.write': 'render',
  'events.subscribe': 'redo',
  'events.model': 'redo',
  'overrides.write': 'paintBucket',
  'model.read': 'layers',
  'model.write': 'edit',
  'plugindata.rw': 'save',
  'ui.commands': 'search',
  'ui.ribbon': 'grid',
  'ui.panels': 'props',
  'ui.dialogs': 'props',
  'ui.webview': 'image',
  'ui.tools': 'pen',
  'io.import': 'open',
  'io.export': 'download',
  'io.file': 'file',
  'checks.run': 'check',
  'content.families': 'componentLibrary',
  'content.materials': 'materialSphere',
  'content.schedules': 'schedule',
  'net.fetch': 'link',
  'actions.model': 'wall',
  'actions.project': 'levels',
  'actions.docs': 'sheet',
  'actions.content': 'component',
  'actions.contribute': 'sparkles',
  'view.capture': 'cameraAdd',
  'session.own': 'user',
  'jobs.run': 'play',
  'geometry.query': 'cube',
  'geometry.kernel': 'mesh',
  'view.overlay': 'focus',
};

export const RISK_ORDER: readonly PermissionRisk[] = ['low', 'medium', 'high'];

export const RISK_KEY: Record<PermissionRisk, keyof Dict> = {
  low: 'sup_risk_low',
  medium: 'sup_risk_medium',
  high: 'sup_risk_high',
};

export const RISK_ICON: Record<PermissionRisk, string> = { low: 'shieldCheck', medium: 'edit', high: 'warning' };

export function riskOfCapability(cap: string): PermissionRisk {
  return CAP_RISK[cap] ?? 'medium';
}

export function capIcon(cap: string): string {
  return CAP_ICON[cap] ?? 'lock';
}

export function groupCapabilitiesByRisk(caps: readonly string[]): Array<{ risk: PermissionRisk; caps: string[] }> {
  return RISK_ORDER.map((risk) => ({ risk, caps: caps.filter((cap) => riskOfCapability(cap) === risk) }))
    .filter((g) => g.caps.length > 0);
}

/** Mesma regra de seleção individual: marcar inclui dependências; desmarcar retira dependentes. */
export function togglePermission(selected: ReadonlySet<string>, cap: string, requested: readonly string[]): Set<string> {
  return selected.has(cap) ? withoutDependents(selected, cap) : withDeps(selected, cap, requested);
}

/** "Permitir tudo" concede exatamente o conjunto pedido pelo manifesto (equivalente a marcar todas e confirmar). */
export function grantAllPermissions(requested: readonly string[]): string[] {
  return [...requested];
}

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

export interface ReviewActionsProps {
  individual: boolean;
  busy: boolean;
  canChoose: boolean;
  onGrantAll: () => void;
  onGrantSelected: () => void;
  onToggleIndividual: () => void;
  onLater: () => void;
}

/**
 * Ações da revisão: fora do modo individual o primário concede todas as permissões pedidas; em "Escolher uma a uma"
 * o primário passa a ser "Conceder e ativar" (com as marcadas), sem "Permitir tudo e ativar" competindo.
 */
export function ReviewActions({
  individual, busy, canChoose, onGrantAll, onGrantSelected, onToggleIndividual, onLater,
}: ReviewActionsProps): ReactElement {
  const { t } = useT();
  return (
    <div className="sup-review-actions">
      {individual ? (
        <Botao variante="primary" disabled={busy} onClick={onGrantSelected}>{t('sup_review_grant')}</Botao>
      ) : (
        <Botao variante="primary" disabled={busy} onClick={onGrantAll}>{t('sup_review_grant_all')}</Botao>
      )}
      <Botao disabled={busy || !canChoose} aria-expanded={individual} onClick={onToggleIndividual}>
        {t('sup_review_choose_each')}
      </Botao>
      <Botao disabled={busy} onClick={onLater}>{t('sup_review_later')}</Botao>
    </div>
  );
}

/**
 * Revisão de permissões (spec 08 §7.2): curta, com as permissões agrupadas por risco e frases humanas. O código técnico
 * fica em "Ver detalhes". Nada vem marcado de início, salvo o que já foi concedido numa versão anterior. "Permitir tudo
 * e ativar" concede o conjunto pedido; "Escolher uma a uma" abre as caixas com a mesma regra de dependências.
 */
export function SupplementReview({ row, warnings, readme, busy, error, onGrant, onLater }: Props): ReactElement {
  const { t } = useT();
  const capLabel = useCapLabel();
  const [sel, setSel] = useState<Set<string>>(() => new Set(row.grants.filter((g) => row.requested.includes(g))));
  const [individual, setIndividual] = useState(false);
  const [details, setDetails] = useState(false);
  const toggle = (cap: string): void => setSel((s) => togglePermission(s, cap, row.requested));
  const groups = groupCapabilitiesByRisk(row.requested);
  return (
    <div role="group" aria-label={t('sup_review_title')} className="sup-review">
      <Secao titulo={t('sup_review_title')}>
        <p className="sup-review-intro">{t('sup_review_intro', { name: row.name, version: row.version })}</p>
        {warnings.map((w) => (
          <p key={w} role="note" className="sup-warn-line">
            {t(w === 'unsigned' ? 'sup_warn_unsigned' : w === 'folder' ? 'sup_warn_folder' : w === 'community' ? 'sup_warn_community' : 'sup_warn_replace')}
          </p>
        ))}
        {row.requested.length === 0 ? <Dica>{t('sup_review_none')}</Dica> : (
          <fieldset className="sup-review-fieldset">
            {groups.map((g) => (
              <div key={g.risk} className="sup-risk-group" data-risk={g.risk}>
                <div className="sup-risk-head">
                  <Icon name={RISK_ICON[g.risk]} size={14} />
                  <span>{t(RISK_KEY[g.risk])}</span>
                  {g.risk === 'high' ? <span className="sup-risk-warn" role="note">{t('sup_risk_high_warn')}</span> : null}
                </div>
                {g.caps.map((cap) => {
                  const deps = requiresOf(cap).filter((d) => row.requested.includes(d));
                  const granted = row.grants.includes(cap);
                  return (
                    <div key={cap} className="sup-perm-row" data-risk={g.risk}>
                      <Icon name={capIcon(cap)} size={14} />
                      {individual ? (
                        <Alternar checked={sel.has(cap)} onChange={() => toggle(cap)} disabled={busy}>
                          <span className="sup-perm-label">{capLabel(cap)}</span>
                        </Alternar>
                      ) : (
                        <span className="sup-perm-text"><span className="sup-perm-label">{capLabel(cap)}</span></span>
                      )}
                      {granted ? <span className="sup-perm-granted">{t('sup_review_granted')}</span> : null}
                      {details ? (
                        <span className="sup-perm-details">
                          <code className="sup-detail-code">{cap}</code>
                          {deps.length ? <span> · {t('sup_review_requires', { dep: deps.join(', ') })}</span> : null}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </fieldset>
        )}
        {row.requested.length > 0 ? (
          <div className="sup-review-details-row">
            <Botao variante="small" aria-expanded={details} onClick={() => setDetails((v) => !v)}>
              {t(details ? 'sup_review_details_hide' : 'sup_review_details')}
            </Botao>
          </div>
        ) : null}
        {readme ? (
          <Secao titulo={t('sup_review_readme')} recolhivel aberta={false} estadoId="suplemento.readme">
            <pre className="sup-pre-readme">{readme}</pre>
          </Secao>
        ) : null}
        {error ? <p className="sup-review-error" role="alert">{error}</p> : null}
        <ReviewActions
          individual={individual}
          busy={busy}
          canChoose={row.requested.length > 0}
          onGrantAll={() => onGrant(grantAllPermissions(row.requested))}
          onGrantSelected={() => onGrant([...sel])}
          onToggleIndividual={() => setIndividual((v) => !v)}
          onLater={onLater}
        />
      </Secao>
    </div>
  );
}
