import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import {
  blockReason,
  catalogClient,
  CATALOG_REFRESH_TIMEOUT_MS,
  entryNeedsUpdate,
  filterCatalogEntries,
  installedBlocked,
  type CatalogClient,
  type CatalogEntry,
  type CatalogIndex,
  type CatalogLoadResult,
} from '../../plugins/catalog.ts';
import { packageErrorDetail } from '../../plugins/supErrorText.ts';
import {
  installPreparedCatalogPackage,
  prepareCatalogPackage,
  type CatalogPreparedPackage,
} from '../../plugins/catalogInstall.ts';
import type { SupplementRow, SupplementRuntime } from '../../plugins/supRuntime.ts';
import { Aviso, Botao, CampoTexto, Dica, Secao, Segmentado, Vazio } from '../kit/index.ts';
import { CatalogDetail, CatalogRow } from './CatalogCard.tsx';
import { CatalogSubmitButton, CatalogSubmitPanel, useCatalogSubmit } from './CatalogSubmit.tsx';
import { removerSuplementoConfirmado } from './RemoverSuplementoDialog.tsx';
import { useCapLabel } from './SupplementReview.tsx';

const PAGE = 24;
type CatalogFilter = 'all' | 'updates' | 'reviewed';

/**
 * Carga do índice ao abrir a aba Catálogo (ou em "Tentar novamente"): uma requisição, cancelável ao desmontar, e
 * falha de rede vira o estado "sem rede" sem rejeição solta nem erro de console. `force` ignora o cache da sessão.
 */
export function iniciarCargaDoCatalogo(
  client: CatalogClient,
  onResult: (r: CatalogLoadResult) => void,
  force = false,
): () => void {
  let alive = true;
  void Promise.resolve()
    .then(() => client.loadIndex(force))
    .catch((e): CatalogLoadResult => ({ ok: false, code: 'network', detail: e instanceof Error ? e.message : String(e) }))
    .then((r) => {
      if (alive) onResult(r);
    });
  return () => { alive = false; };
}

function loadErrorText(t: (k: keyof Dict) => string, r: Extract<CatalogLoadResult, { ok: false }>): string {
  if (r.code === 'http') return r.status === 404 ? t('supc_missing') : t('supc_http');
  if (r.code === 'network') return t('supc_offline');
  if (r.code === 'too_large') return t('supc_too_large');
  return t('supc_invalid');
}

interface Pendente {
  entry: CatalogEntry;
  update: boolean;
  prepared: CatalogPreparedPackage;
}

function installErrorText(t: (k: keyof Dict, a?: Record<string, string | number>) => string, r: { code: string; message: string }): string {
  if (r.code === 'size_mismatch') return t('supc_err_size');
  if (r.code === 'sha256_mismatch') return t('supc_err_sha256');
  if (r.code === 'hash_unavailable') return t('supc_err_hash');
  if (r.code === 'download_too_large') return t('sup_err_too_big_pkg');
  if (r.code.startsWith('download_')) return t('supc_err_download', { detail: r.message || r.code });
  return t('supc_err_install', { detail: packageErrorDetail(t, r.code, r.message) });
}

/** Botão "Atualizar" da barra do catálogo: ícone do kit, estado de carregando e ação sem bloquear a tela. */
export function CatalogRefreshButton({ loading, onRefresh }: { loading: boolean; onRefresh: () => void }): ReactElement {
  const { t } = useT();
  return (
    <Botao variante="small" icone="reset" disabled={loading} aria-busy={loading} onClick={onRefresh}>
      {t(loading ? 'supc_refreshing' : 'supc_refresh')}
    </Botao>
  );
}

/** Ícone "?" com o texto de explicação em popover/dica. */
function HelpPopover({ label, text }: { label: string; text: string }): ReactElement {
  const [open, setOpen] = useState(false);
  const uid = useId();
  return (
    <span className="sup-help-wrap">
      <Botao variante="icon" icone="help" aria-label={label} title={label} aria-expanded={open} aria-controls={uid} onClick={() => setOpen((v) => !v)} />
      <span id={uid} role="note" className="sup-help-pop" hidden={!open}>{text}</span>
    </span>
  );
}

/** Aviso da revisão quando o manifesto pede permissão a mais que o índice: mostra a lista REAL e exige confirmação. */
export interface CatalogExtraPermissionsProps {
  name: string;
  permissions: readonly string[];
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function CatalogExtraPermissions({ name, permissions, busy = false, onConfirm, onCancel }: CatalogExtraPermissionsProps): ReactElement {
  const { t } = useT();
  const capLabel = useCapLabel();
  return (
    <Aviso nivel="aviso">
      <p>{t('supc_extra_perms_warn', { name })}</p>
      <ul className="sup-catalog-perm-list">
        {permissions.map((cap) => (
          <li key={cap}>{capLabel(cap)} <span className="kit-dica">({cap})</span></li>
        ))}
      </ul>
      <div className="sup-actions">
        <Botao variante="primary" disabled={busy} onClick={onConfirm}>{t('supc_extra_perms_confirm')}</Botao>
        <Botao disabled={busy} onClick={onCancel}>{t('supj_btn_cancel')}</Botao>
      </div>
    </Aviso>
  );
}

interface Props {
  rt: SupplementRuntime;
  rows: readonly SupplementRow[];
  client?: CatalogClient;
  onReview: (id: string, warnings: Array<'unsigned' | 'replace' | 'community'>, readme?: string) => void;
  onIndexLoaded?: (index: CatalogIndex) => void;
}

/**
 * Aba "Catálogo": só esta aba lê o índice (uma vez por sessão, em cache). A lista densa pagina a exibição para manter a
 * interface fluida com centenas de entradas; a busca percorre todas sem rede, e os filtros são Todos/Atualizações/Revisados.
 */
export function CatalogPanel({ rt, rows, client = catalogClient, onReview, onIndexLoaded }: Props): ReactElement {
  const { t } = useT();
  const uid = useId();
  const [result, setResult] = useState<CatalogLoadResult | null>(null);
  const [query, setQuery] = useState('');
  const [filtro, setFiltro] = useState<CatalogFilter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const submit = useCatalogSubmit();
  const loadedRef = useRef(onIndexLoaded);
  loadedRef.current = onIndexLoaded;

  useEffect(() => {
    setResult(null);
    return iniciarCargaDoCatalogo(client, (r) => {
      setResult(r);
      if (r.ok) loadedRef.current?.(r.index);
    });
  }, [client]);

  const retry = (): void => {
    setResult(null);
    void iniciarCargaDoCatalogo(client, (r) => {
      setResult(r);
      if (r.ok) loadedRef.current?.(r.index);
    }, true);
  };

  /** Releitura manual: mantém a lista atual visível enquanto carrega, com tempo limite curto e sem travar a interface. */
  const atualizar = async (): Promise<void> => {
    if (refreshing) return;
    setRefreshing(true);
    setErro(null);
    setMsg(null);
    try {
      const r = await client.refreshIndex(CATALOG_REFRESH_TIMEOUT_MS);
      setResult(r);
      if (r.ok) loadedRef.current?.(r.index);
    } catch (e) {
      setResult({ ok: false, code: 'network', detail: e instanceof Error ? e.message : String(e) });
    } finally {
      setRefreshing(false);
    }
  };

  const index = result?.ok ? result.index : null;
  const filtered = useMemo(() => {
    if (!index) return [];
    const base = filterCatalogEntries(index.entries, query);
    if (filtro === 'reviewed') return base.filter((e) => e.badge === 'reviewed');
    if (filtro === 'updates') return base.filter((e) => {
      const inst = rows.find((r) => r.id === e.id);
      return inst ? entryNeedsUpdate(e, inst.version) : false;
    });
    return base;
  }, [index, query, filtro, rows]);
  const blockedInstalled = useMemo(() => (index ? installedBlocked(index, rows) : []), [index, rows]);

  const buscar = (v: string): void => {
    setQuery(v);
    setVisible(PAGE);
    setSelected(null);
  };
  const mudarFiltro = (v: CatalogFilter): void => {
    setFiltro(v);
    setVisible(PAGE);
    setSelected(null);
  };

  const concluirInstalacao = async (pend: Pendente): Promise<void> => {
    const outcome = await installPreparedCatalogPackage(rt, pend.entry, pend.prepared, pend.update);
    if (!outcome.ok) {
      setErro(installErrorText(t, outcome));
      return;
    }
    setPendente(null);
    const row = rt.snapshot().find((r) => r.id === pend.entry.id);
    setMsg(outcome.updated
      ? t('supc_update_ok', { name: row?.name ?? pend.entry.name, version: row?.version ?? pend.entry.version })
      : t('supc_install_ok', { name: row?.name ?? pend.entry.name }));
    const warnings: Array<'unsigned' | 'replace' | 'community'> = ['unsigned', ...(outcome.community ? ['community' as const] : []), ...(outcome.updated ? ['replace' as const] : [])];
    onReview(pend.entry.id, warnings, outcome.result.readme);
  };

  const instalar = async (entry: CatalogEntry, update: boolean): Promise<void> => {
    setMsg(null);
    setErro(null);
    setPendente(null);
    // Versão-alvo bloqueada no catálogo: nunca baixa nem abre a revisão (a trava do botão sozinha não basta).
    const bloqueio = index ? blockReason(index, entry.id, entry.version) : null;
    if (bloqueio !== null) {
      setErro(t('supc_install_blocked', { reason: bloqueio }));
      return;
    }
    setBusy(entry.id);
    try {
      const prep = await prepareCatalogPackage(client, entry);
      if (!prep.ok) {
        setErro(installErrorText(t, prep));
        return;
      }
      if (prep.prepared.extraPermissions.length > 0) {
        // O manifesto pediu permissão a mais que o índice: mostra a lista REAL e não instala sem confirmação.
        setPendente({ entry, update, prepared: prep.prepared });
        return;
      }
      await concluirInstalacao({ entry, update, prepared: prep.prepared });
    } catch (e) {
      setErro(t('supc_err_install', { detail: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const confirmarPendente = async (): Promise<void> => {
    if (!pendente) return;
    const pend = pendente;
    setErro(null);
    setBusy(pend.entry.id);
    try {
      await concluirInstalacao(pend);
    } catch (e) {
      setErro(t('supc_err_install', { detail: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const remover = async (id: string, name?: string): Promise<void> => {
    const row = rows.find((r) => r.id === id);
    const nome = name ?? row?.name ?? id;
    await removerSuplementoConfirmado(id, nome, async () => {
      setBusy(id);
      setErro(null);
      setMsg(null);
      try {
        await rt.uninstall(id);
      } finally {
        setBusy(null);
      }
    });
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
  const selectedEntry = selected ? filtered.find((e) => e.id === selected) : undefined;

  return (
    <div className="sup-catalog sup-tab-body">
      <div className="sup-toolbar" role="search">
        <div className="sup-search">
          <CampoTexto
            id={`${uid}-catalog-q`}
            ariaLabel={t('supc_search')}
            value={query}
            placeholder={t('supc_search_ph')}
            onCommit={buscar}
            onChange={buscar}
          />
        </div>
        <Segmentado
          ariaLabel={t('supj_filter')}
          value={filtro}
          onChange={(v) => mudarFiltro(v as CatalogFilter)}
          opcoes={[
            { valor: 'all', rotulo: t('supj_filter_all') },
            { valor: 'updates', rotulo: t('sup_filter_updates') },
            { valor: 'reviewed', rotulo: t('sup_filter_reviewed') },
          ]}
        />
        <HelpPopover label={t('sup_help')} text={t('supc_hint')} />
        <div className="sup-toolbar-end">
          <CatalogRefreshButton loading={refreshing} onRefresh={() => void atualizar()} />
          <CatalogSubmitButton busy={submit.busy} onClick={() => void submit.escolher()} />
        </div>
      </div>
      {submit.erro ? <Aviso nivel="erro">{submit.erro}</Aviso> : null}
      {submit.submission ? (
        <CatalogSubmitPanel submission={submit.submission} saveMsg={submit.saveMsg} onSave={() => void submit.salvarCopia()} />
      ) : null}
      {msg ? <div role="status" className="sup-status-msg">{msg}</div> : null}
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {pendente ? (
        <CatalogExtraPermissions
          name={pendente.entry.name}
          permissions={pendente.prepared.manifestPermissions}
          busy={busy === pendente.entry.id}
          onConfirm={() => void confirmarPendente()}
          onCancel={() => setPendente(null)}
        />
      ) : null}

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
                  <Botao disabled={busy === b.id} onClick={() => void remover(b.id, row?.name ?? b.name ?? b.id)}>{t('supc_btn_remove')}</Botao>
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
          <div role="status" aria-live="polite" className="sup-count"><Dica>{t('supc_count', { n: filtered.length, total: index!.entries.length })}</Dica></div>
          {filtered.length === 0 ? <Dica>{t('supc_none_match')}</Dica> : (
            <div className={`sup-split${selectedEntry ? ' has-detail' : ''}`}>
              <div className="sup-list-pane">
                <ul aria-label={t('sup_tab_catalog')} className="sup-list sup-rows">
                  {shown.map((entry) => (
                    <li key={entry.id}>
                      <CatalogRow
                        entry={entry}
                        client={client}
                        installed={installedOf(entry.id)}
                        busy={busy === entry.id}
                        bloqueado={index !== null && blockReason(index, entry.id, entry.version) !== null}
                        selected={selected === entry.id}
                        onSelect={() => setSelected((cur) => (cur === entry.id ? null : entry.id))}
                        onInstall={(e) => void instalar(e, false)}
                        onUpdate={(e) => void instalar(e, true)}
                      />
                    </li>
                  ))}
                </ul>
                {filtered.length > shown.length ? (
                  <div className="sup-actions">
                    <Botao onClick={() => setVisible((v) => v + PAGE)}>{t('supc_load_more')}</Botao>
                  </div>
                ) : null}
              </div>
              {selectedEntry ? (
                <aside className="sup-detail-pane" aria-label={t('sup_details_title')}>
                  <CatalogDetail
                    entry={selectedEntry}
                    client={client}
                    installed={installedOf(selectedEntry.id)}
                    blockedReason={blockReason(index!, selectedEntry.id, installedOf(selectedEntry.id)?.version ?? selectedEntry.version)}
                    busy={busy === selectedEntry.id}
                    onBack={() => setSelected(null)}
                    onInstall={(e) => void instalar(e, false)}
                    onUpdate={(e) => void instalar(e, true)}
                    onRemove={(e) => void remover(e.id, e.name)}
                    onDisable={(e) => void desativar(e.id)}
                  />
                </aside>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}
