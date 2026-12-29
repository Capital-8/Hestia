import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { catalogDescription, entryNeedsUpdate, type CatalogBadge, type CatalogClient, type CatalogEntry, type CatalogLang } from '../../plugins/catalog.ts';
import type { SupplementRow } from '../../plugins/supRuntime.ts';
import { Icon } from '../Icon.tsx';
import { Aviso, Botao, Dica, Secao } from '../kit/index.ts';
import { capIcon, useCapLabel } from './SupplementReview.tsx';

/** Imagem validada do catálogo; o tamanho vem da classe (miniatura 48 px na linha, imagem grande no detalhe). */
export function CatalogImage({ client, url, alt, size = 'sm' }: { client: CatalogClient; url: string; alt: string; size?: 'sm' | 'lg' }): ReactElement {
  const { t } = useT();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setSrc(null);
    setFailed(false);
    void client.loadImage(url).then((r) => {
      if (!alive) return;
      if (r.ok) setSrc(r.url);
      else setFailed(true);
    });
    return () => { alive = false; };
  }, [client, url]);
  if (src) return <img className={`sup-catalog-img ${size}`} src={src} alt={alt} loading="lazy" />;
  return <span className={`sup-catalog-img sup-catalog-img-ph ${size}`} role="img" aria-label={alt}>{failed ? t('supc_img_fail') : ''}</span>;
}

export function CatalogBadge({ badge }: { badge: CatalogBadge }): ReactElement {
  const { t } = useT();
  return (
    <span className={`sup-badge ${badge}`}>
      {badge === 'reviewed' ? <Icon name="shieldCheck" size={12} /> : <span className="sup-dot" aria-hidden="true" />}
      {t(badge === 'reviewed' ? 'supc_badge_reviewed' : 'supc_badge_community')}
    </span>
  );
}

interface RowProps {
  entry: CatalogEntry;
  client: CatalogClient;
  installed?: SupplementRow;
  busy?: boolean;
  bloqueado?: boolean;
  selected?: boolean;
  onSelect: () => void;
  onInstall: (entry: CatalogEntry) => void;
  onUpdate: (entry: CatalogEntry) => void;
}

/** Linha densa do catálogo (64 px): imagem 48 px, nome/versão, selo, autor, uma linha de descrição e a ação principal. */
export function CatalogRow({ entry, client, installed, busy = false, bloqueado = false, selected = false, onSelect, onInstall, onUpdate }: RowProps): ReactElement {
  const { t, lang } = useT();
  const description = catalogDescription(entry, lang as CatalogLang);
  const needsUpdate = installed ? entryNeedsUpdate(entry, installed.version) : false;
  return (
    <div className={`sup-row${selected ? ' is-selected' : ''}`}>
      <button type="button" className="sup-row-open" onClick={onSelect} aria-expanded={selected} aria-label={`${entry.name} — ${t('sup_details_open')}`}>
        <span className="sup-row-icon"><CatalogImage client={client} url={entry.image} alt={entry.name} size="sm" /></span>
        <span className="sup-row-text">
          <span className="sup-row-title">
            <span className="sup-row-name">{entry.name}</span>
            <span className="sup-row-ver">{entry.version}</span>
            <CatalogBadge badge={entry.badge} />
            {bloqueado ? <span className="sup-badge blocked"><Icon name="warning" size={12} />{t('sup_badge_blocked')}</span> : null}
          </span>
          <span className="sup-row-meta">{t('supc_by', { author: entry.author })}</span>
          <span className="sup-row-desc">{description}</span>
        </span>
      </button>
      <span className="sup-row-end">
        {installed ? <span className="sup-row-installed">{t('supc_installed_version', { version: installed.version })}</span> : null}
        {!installed ? <Botao variante="primary" disabled={busy || bloqueado} onClick={() => onInstall(entry)}>{t('supc_btn_install')}</Botao> : null}
        {installed && needsUpdate ? <Botao variante="primary" disabled={busy} onClick={() => onUpdate(entry)}>{t('supc_btn_update')}</Botao> : null}
      </span>
    </div>
  );
}

interface DetailProps {
  entry: CatalogEntry;
  client: CatalogClient;
  installed?: SupplementRow;
  blockedReason?: string | null;
  busy?: boolean;
  onBack?: () => void;
  onInstall: (entry: CatalogEntry) => void;
  onUpdate: (entry: CatalogEntry) => void;
  onRemove: (entry: CatalogEntry) => void;
  onDisable?: (entry: CatalogEntry) => void;
}

/** Painel de detalhes do catálogo: imagem grande, descrição completa, permissões, licença, versão, autor e ação principal. */
export function CatalogDetail({ entry, client, installed, blockedReason, busy = false, onBack, onInstall, onUpdate, onRemove, onDisable }: DetailProps): ReactElement {
  const { t, lang } = useT();
  const capLabel = useCapLabel();
  const description = catalogDescription(entry, lang as CatalogLang);
  const needsUpdate = installed ? entryNeedsUpdate(entry, installed.version) : false;
  const doesNotNeedUpdate = installed && !needsUpdate && entry.version !== installed.version;
  return (
    <section className="sup-detail sup-catalog-detail" aria-label={entry.name}>
      <div className="sup-detail-head">
        {onBack ? (
          <Botao variante="icon" icone="chevron" aria-label={t('sup_details_back')} title={t('sup_details_back')} onClick={onBack} />
        ) : null}
        <div className="sup-detail-title">
          <h3>{entry.name}</h3>
          <div className="sup-detail-sub">
            <CatalogBadge badge={entry.badge} />
            <span>{t('sup_detail_version', { version: entry.version })}</span>
          </div>
        </div>
      </div>
      <CatalogImage client={client} url={entry.image} alt={entry.name} size="lg" />
      <div className="sup-meta-row">
        <span>{t('supc_by', { author: entry.author })}</span>
        <span>{t('supc_license', { license: entry.license })}</span>
      </div>
      <p className="sup-detail-desc">{description}</p>
      {installed ? <Dica>{t('supc_installed_version', { version: installed.version })}</Dica> : null}
      {doesNotNeedUpdate ? <Dica>{t('supc_newer_installed')}</Dica> : null}
      <p role="note" className="sup-warn-line">
        {t(entry.badge === 'community' ? 'sup_warn_community' : 'sup_warn_unsigned')}
      </p>
      {blockedReason ? (
        <Aviso nivel="aviso">
          <strong>{t('supc_blocked_title')}: </strong>{t('supc_blocked_reason', { reason: blockedReason })}
        </Aviso>
      ) : null}
      <Secao titulo={t('supc_perms_title')}>
        {entry.permissions.length === 0 ? <Dica>{t('supc_no_perms')}</Dica> : (
          <ul className="sup-detail-perms">
            {entry.permissions.map((cap) => (
              <li key={cap}>
                <Icon name={capIcon(cap)} size={14} />
                <span>{capLabel(cap)}</span>
              </li>
            ))}
          </ul>
        )}
      </Secao>
      <div className="sup-detail-actions">
        {!installed ? <Botao variante="primary" disabled={busy || Boolean(blockedReason)} onClick={() => onInstall(entry)}>{t('supc_btn_install')}</Botao> : null}
        {installed && needsUpdate ? <Botao variante="primary" disabled={busy} onClick={() => onUpdate(entry)}>{t('supc_btn_update')}</Botao> : null}
        {installed && blockedReason && installed.enabled && onDisable ? <Botao disabled={busy} onClick={() => onDisable(entry)}>{t('sup_btn_disable')}</Botao> : null}
        {installed ? <Botao disabled={busy} onClick={() => onRemove(entry)}>{t('supc_btn_remove')}</Botao> : null}
      </div>
    </section>
  );
}

/** Compatibilidade: o cartão do catálogo agora é o painel de detalhes (a linha densa é `CatalogRow`). */
export const CatalogCard = CatalogDetail;
