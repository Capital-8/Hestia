import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { catalogDescription, entryNeedsUpdate, type CatalogClient, type CatalogEntry, type CatalogLang } from '../../plugins/catalog.ts';
import type { SupplementRow } from '../../plugins/supRuntime.ts';
import { Aviso, Botao, Dica } from '../kit/index.ts';
import { useCapLabel } from './SupplementReview.tsx';
import './kitMigrados.css';

function CatalogImage({ client, url, alt }: { client: CatalogClient; url: string; alt: string }): ReactElement {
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
  if (src) return <img className="sup-catalog-img" src={src} alt={alt} loading="lazy" />;
  return <div className="sup-catalog-img sup-catalog-img-ph" role="img" aria-label={alt}>{failed ? t('supc_img_fail') : ''}</div>;
}

interface Props {
  entry: CatalogEntry;
  client: CatalogClient;
  installed?: SupplementRow;
  blockedReason?: string | null;
  busy?: boolean;
  onInstall: (entry: CatalogEntry) => void;
  onUpdate: (entry: CatalogEntry) => void;
  onRemove: (entry: CatalogEntry) => void;
  onDisable?: (entry: CatalogEntry) => void;
}

/** Cartão do catálogo: imagem validada, dados, selo, permissões em linguagem simples e ações. */
export function CatalogCard({ entry, client, installed, blockedReason, busy = false, onInstall, onUpdate, onRemove, onDisable }: Props): ReactElement {
  const { t, lang } = useT();
  const capLabel = useCapLabel();
  const description = catalogDescription(entry, lang as CatalogLang);
  const needsUpdate = installed ? entryNeedsUpdate(entry, installed.version) : false;
  const doesNotNeedUpdate = installed && !needsUpdate && entry.version !== installed.version;
  return (
    <section className="prow-card sup-card sup-catalog-card" aria-label={entry.name}>
      <CatalogImage client={client} url={entry.image} alt={entry.name} />
      <div className="sup-catalog-body">
        <div className="sup-card-head">
          <strong>{entry.name}</strong>
          <span className={`sup-catalog-badge ${entry.badge}`}>{t(entry.badge === 'reviewed' ? 'supc_badge_reviewed' : 'supc_badge_community')}</span>
        </div>
        <div className="kit-dica">{t('supc_by', { author: entry.author })} · {entry.version} · {t('supc_license', { license: entry.license })}</div>
        <div>{description}</div>
        {installed ? <Dica>{t('supc_installed_version', { version: installed.version })}</Dica> : null}
        {doesNotNeedUpdate ? <Dica>{t('supc_newer_installed')}</Dica> : null}
        <div className="sup-catalog-perms">
          <span className="kit-dica">{t('supc_perms_title')}:</span>
          {entry.permissions.length === 0 ? <span className="kit-dica">{t('supc_no_perms')}</span> : (
            <ul className="sup-catalog-perm-list">
              {entry.permissions.map((cap) => (
                <li key={cap}>{capLabel(cap)} <span className="kit-dica">({cap})</span></li>
              ))}
            </ul>
          )}
        </div>
        {entry.badge === 'community' ? <p role="note" className="kit-dica sup-warn">{t('supc_community_note')}</p> : null}
        {blockedReason ? (
          <Aviso nivel="aviso">
            <strong>{t('supc_blocked_title')}: </strong>{t('supc_blocked_reason', { reason: blockedReason })}
          </Aviso>
        ) : null}
        <div className="sup-actions">
          {!installed ? <Botao variante="primary" disabled={busy || Boolean(blockedReason)} onClick={() => onInstall(entry)}>{t('supc_btn_install')}</Botao> : null}
          {installed && needsUpdate ? <Botao variante="primary" disabled={busy} onClick={() => onUpdate(entry)}>{t('supc_btn_update')}</Botao> : null}
          {installed && blockedReason && installed.enabled && onDisable ? <Botao disabled={busy} onClick={() => onDisable(entry)}>{t('sup_btn_disable')}</Botao> : null}
          {installed ? <Botao disabled={busy} onClick={() => onRemove(entry)}>{t('supc_btn_remove')}</Botao> : null}
        </div>
      </div>
    </section>
  );
}
