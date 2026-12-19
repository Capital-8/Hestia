import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import {
  blockReason,
  catalogClient,
  filterCatalogEntries,
  installedBlocked,
  type CatalogClient,
  type CatalogEntry,
  type CatalogIndex,
  type CatalogLoadResult,
} from '../../plugins/catalog.ts';
import { installCatalogEntry, type CatalogInstallOutcome } from '../../plugins/catalogInstall.ts';
import type { SupplementRow, SupplementRuntime } from '../../plugins/supRuntime.ts';
import { Aviso, Botao, CampoTexto, Dica, Secao, Vazio } from '../kit/index.ts';
import { CatalogCard } from './CatalogCard.tsx';
import { CatalogSubmit } from './CatalogSubmit.tsx';
import './kitMigrados.css';

const PAGE = 24;

function loadErrorText(t: (k: keyof Dict) => string, r: Extract<CatalogLoadResult, { ok: false }>): string {
  if (r.code === 'http') return r.status === 404 ? t('supc_missing') : t('supc_http');
  if (r.code === 'network') return t('supc_offline');
  if (r.code === 'too_large') return t('supc_too_large');
  return t('supc_invalid');
}

function installErrorText(t: (k: keyof Dict, a?: Record<string, string | number>) => string, r: Extract<CatalogInstallOutcome, { ok: false }>): string {
  if (r.code === 'size_mismatch') return t('supc_err_size');
  if (r.code === 'sha256_mismatch') return t('supc_err_sha256');
  if (r.code === 'hash_unavailable') return t('supc_err_hash');
  if (r.code === 'download_too_large') return t('sup_err_too_big_pkg');
  if (r.code.startsWith('download_')) return t('supc_err_download', { detail: r.message || r.code });
  return t('supc_err_install', { detail: r.message || r.code });
}

interface Props {
  rt: SupplementRuntime;
  rows: readonly SupplementRow[];
  client?: CatalogClient;
  onReview: (id: string, warnings: Array<'unsigned' | 'replace' | 'community'>, readme?: string) => void;
  onIndexLoaded?: (index: CatalogIndex) => void;
}

/**
 * Aba "Catálogo": só esta aba lê o índice (uma vez por sessão, em cache). A lista pagina a exibição para manter a
 * interface fluida com centenas de entradas; a busca percorre todas sem rede.
 */
export function CatalogPanel({ rt, rows, client = catalogClient, onReview, onIndexLoaded }: Props): ReactElement {
  const { t } = useT();
  const uid = useId();
  const [result, setResult] = useState<CatalogLoadResult | null>(null);
  const [query, setQuery] = useState('');
  const [visible, setVisible] = useState(PAGE);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const loadedRef = useRef(onIndexLoaded);
  loadedRef.current = onIndexLoaded;

  useEffect(() => {
    let alive = true;
    setResult(null);
    void client.loadIndex().then((r) => {
      if (!alive) return;
      setResult(r);
      if (r.ok) loadedRef.current?.(r.index);
    });
    return () => { alive = false; };
  }, [client]);

  const retry = (): void => {
    setResult(null);
    void client.loadIndex(true).then((r) => {
      setResult(r);
      if (r.ok) loadedRef.current?.(r.index);
    });
  };

  const index = result?.ok ? result.index : null;
  const filtered = useMemo(() => (index ? filterCatalogEntries(index.entries, query) : []), [index, query]);
  const blockedInstalled = useMemo(() => (index ? installedBlocked(index, rows) : []), [index, rows]);

  const buscar = (v: string): void => {
    setQuery(v);
    setVisible(PAGE);
  };

  const instalar = async (entry: CatalogEntry, update: boolean): Promise<void> => {
    setMsg(null);
    setErro(null);
    // Versão-alvo bloqueada no catálogo: nunca baixa nem abre a revisão (a trava do botão sozinha não basta).
    const bloqueio = index ? blockReason(index, entry.id, entry.version) : null;
    if (bloqueio !== null) {
      setErro(t('supc_install_blocked', { reason: bloqueio }));
      return;
    }
    setBusy(entry.id);
    try {
      const outcome = await installCatalogEntry(client, rt, entry, update);
      if (!outcome.ok) {
        setErro(installErrorText(t, outcome));
        return;
      }
      const row = rt.snapshot().find((r) => r.id === entry.id);
      setMsg(outcome.updated
        ? t('supc_update_ok', { name: row?.name ?? entry.name, version: row?.version ?? entry.version })
        : t('supc_install_ok', { name: row?.name ?? entry.name }));
      const warnings: Array<'unsigned' | 'replace' | 'community'> = ['unsigned', ...(outcome.community ? ['community' as const] : []), ...(outcome.updated ? ['replace' as const] : [])];
      onReview(entry.id, warnings, outcome.result.readme);
    } catch (e) {
      setErro(t('supc_err_install', { detail: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const remover = async (id: string): Promise<void> => {
    setBusy(id);
    setErro(null);
    setMsg(null);
    try {
      await rt.uninstall(id);
    } finally {
      setBusy(null);
    }
  };

  const desativar = async (id: string): Promise<void> => {
    setBusy(id);
    setErro(null);
    try {
      await rt.setEnabled(id, false);
    } finally {
      setBusy(null);
    }
  };

  const shown = filtered.slice(0, visible);
  const installedOf = (id: string): SupplementRow | undefined => rows.find((r) => r.id === id);

  return (
    <div className="sup-catalog">
      <Dica>{t('supc_hint')}</Dica>
      <div className="sup-catalog-top">
        <CatalogoBusca uid={uid} query={query} onChange={buscar} />
        <CatalogSubmit />
      </div>
      {msg ? <div role="status">{msg}</div> : null}
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}

      {blockedInstalled.length > 0 ? (
        <Secao titulo={t('supc_blocked_section')}>
          {blockedInstalled.map((b) => {
            const row = rows.find((r) => r.id === b.id);
            return (
              <div key={b.id} className="sup-blocked-row">
                <Aviso nivel="aviso">
                  <strong>{row?.name ?? b.name ?? b.id}</strong> {b.version} — {t('supc_blocked_reason', { reason: b.reason })}
                </Aviso>
                <div className="sup-actions">
                  {row?.enabled ? <Botao disabled={busy === b.id} onClick={() => void desativar(b.id)}>{t('sup_btn_disable')}</Botao> : null}
                  <Botao disabled={busy === b.id} onClick={() => void remover(b.id)}>{t('supc_btn_remove')}</Botao>
                </div>
              </div>
            );
          })}
        </Secao>
      ) : null}

      {result === null ? <Dica>{t('supc_loading')}</Dica> : !result.ok ? (
        <div>
          <Aviso nivel="erro">{loadErrorText(t, result)}</Aviso>
          <div className="sup-actions"><Botao onClick={retry}>{t('supc_retry')}</Botao></div>
        </div>
      ) : index!.entries.length === 0 ? <Vazio>{t('supc_empty')}</Vazio> : (
        <>
          <div role="status" aria-live="polite"><Dica>{t('supc_count', { n: filtered.length, total: index!.entries.length })}</Dica></div>
          {filtered.length === 0 ? <Dica>{t('supc_none_match')}</Dica> : (
            <ul aria-label={t('sup_tab_catalog')} className="sup-list">
              {shown.map((entry) => (
                <li key={entry.id}>
                  <CatalogCard
                    entry={entry}
                    client={client}
                    installed={installedOf(entry.id)}
                    blockedReason={blockReason(index!, entry.id, installedOf(entry.id)?.version ?? entry.version)}
                    busy={busy === entry.id}
                    onInstall={(e) => void instalar(e, false)}
                    onUpdate={(e) => void instalar(e, true)}
                    onRemove={(e) => void remover(e.id)}
                    onDisable={(e) => void desativar(e.id)}
                  />
                </li>
              ))}
            </ul>
          )}
          {filtered.length > shown.length ? (
            <div className="sup-actions">
              <Botao onClick={() => setVisible((v) => v + PAGE)}>{t('supc_load_more')}</Botao>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function CatalogoBusca({ uid, query, onChange }: { uid: string; query: string; onChange: (v: string) => void }): ReactElement {
  const { t } = useT();
  const id = `${uid}-catalog-q`;
  return (
    <div role="search" className="sup-catalog-search">
      <label htmlFor={id}>{t('supc_search')}</label>
      <CampoTexto id={id} value={query} placeholder={t('supc_search_ph')} onCommit={onChange} onChange={onChange} />
    </div>
  );
}
