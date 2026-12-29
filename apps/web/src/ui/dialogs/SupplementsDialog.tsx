import { useEffect, useId, useMemo, useReducer, useState, useSyncExternalStore, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { supplementRuntime } from '../../plugins/supApp.ts';
import { pluginHost } from '../../plugins/appPorts.ts';
import { blockReason, type CatalogIndex } from '../../plugins/catalog.ts';
import { packageErrorDetail } from '../../plugins/supErrorText.ts';
import { buildItems, countByState, filterItems, type ManagerState } from '../../plugins/supManage.ts';
import { SourceError, pickFolder, pickPackage } from '../../plugins/supSources.ts';
import type { InstallSource } from '../../plugins/supRuntime.ts';
import { Abas, Aviso, Botao, CampoTexto, Dica, Lista, Rodape, Vazio } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { SupplementReview } from './SupplementReview.tsx';
import { SupplementContent } from './SupplementContent.tsx'; // SUPLEMENTOS: fase G
import { SupplementCard, SupplementDetail } from './SupplementCard.tsx';
import { ExternalRow, ExternalDetail } from './ExternalCard.tsx';
import { CatalogPanel } from './CatalogPanel.tsx';
import { remocaoPendente, responderRemocao } from './RemoverSuplementoDialog.tsx';
import { AVISO_MGR_INICIAL, reduzirAvisoMgr, subtituloDaAba, type AbaSuplementos, type RevisaoMgr } from './supplementsDialogState.ts';
import './kitMigrados.css';
import './Supplements.css';

const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });
type AbaId = AbaSuplementos;

/** Ícone "?" com o parágrafo de explicação em popover/dica (substitui o texto longo do topo). */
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

/**
 * Suplementos › Gerenciar suplementos (fase J): UMA tela com todos os suplementos, de pacote e de processo externo
 * ("Ferramentas externas"), e a aba "Catálogo" (só lida ao abrir). Instala, atualiza, revisa e ajusta permissões, ativa,
 * desativa, mostra log e dados e desinstala. Instalar não executa nem concede nada (spec 08 §7.1).
 */
export function SupplementsDialog(): ReactElement {
  const { t } = useT();
  const rt = supplementRuntime();
  const rows = useSyncExternalStore(rt.subscribe, rt.snapshot, rt.snapshot);
  const host = pluginHost();
  const externals = useSyncExternalStore((cb) => host.subscribe(cb), () => host.list(), () => host.list());
  const uid = useId();
  const [aba, setAba] = useState<AbaId>('installed');
  const [query, setQuery] = useState('');
  const [estado, setEstado] = useState<ManagerState | 'all'>('all');
  const [selKey, setSelKey] = useState<string | null>(null);
  const items = useMemo(() => buildItems(rows, externals), [rows, externals]);
  const shown = useMemo(() => filterItems(items, { query, state: estado }), [items, query, estado]);
  const counts = useMemo(() => countByState(items), [items]);
  const [aviso, dispatchAviso] = useReducer(reduzirAvisoMgr, AVISO_MGR_INICIAL);
  const rev: RevisaoMgr | null = aviso.rev;
  const msg = aviso.msg;
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conteudo, setConteudo] = useState<string | null>(null);
  const [catalogIndex, setCatalogIndex] = useState<CatalogIndex | null>(null);
  useEffect(() => { void rt.refresh(); }, [rt]);

  const fecharGerenciador = (): void => {
    if (remocaoPendente()) { responderRemocao(false); return; }
    fechar();
  };

  const instalar = async (pick: () => Promise<InstallSource | null>): Promise<void> => {
    dispatchAviso({ tipo: 'mensagem', msg: '' });
    setErro(null);
    setBusy(true);
    try {
      const src = await pick();
      if (!src) return;
      const r = await rt.install(src);
      if (!r.ok) {
        const key = `sup_err_${r.code}` as keyof Dict;
        const txt = t(key);
        const detalhe = packageErrorDetail(t, r.code, r.message);
        setErro(`${txt === String(key) ? t('sup_err_install') : txt} [${r.code}] ${detalhe === txt ? '' : detalhe}`.trim());
        return;
      }
      const row = rt.snapshot().find((x) => x.id === r.id);
      dispatchAviso({ tipo: 'mensagem', msg: t('sup_installed_ok', { name: row?.name ?? r.id }) });
      dispatchAviso({ tipo: 'revisar', rev: { id: r.id, warnings: [src.kind === 'folder' ? 'folder' : 'unsigned', ...(r.replaced ? ['replace' as const] : [])], ...(r.readme ? { readme: r.readme } : {}) } });
    } catch (e) {
      setErro(e instanceof SourceError && e.code === 'no_support' ? t('sup_err_no_support') : `${t('sup_err_install')} ${e instanceof Error ? e.message : ''}`.trim());
    } finally {
      setBusy(false);
    }
  };

  /** Atualizar: instala uma nova versão do MESMO suplemento, mantendo as concessões; só as permissões novas pedem decisão. */
  const atualizar = async (id: string, source: 'package' | 'folder'): Promise<void> => {
    dispatchAviso({ tipo: 'mensagem', msg: '' });
    setErro(null);
    setBusy(true);
    try {
      const src = await (source === 'folder' ? pickFolder() : pickPackage());
      if (!src) return;
      const r = await rt.update(id, src);
      if (!r.ok) {
        setErro(r.code === 'id_mismatch'
          ? t('supj_err_id_mismatch', { id: r.message })
          : `${t('sup_err_install')} [${r.code}] ${packageErrorDetail(t, r.code, r.message)}`.trim());
        return;
      }
      const row = rt.snapshot().find((x) => x.id === id);
      dispatchAviso({ tipo: 'mensagem', msg: t('supj_update_ok', { name: row?.name ?? id, from: r.previousVersion ?? '?', to: row?.version ?? '?' }) });
      if (r.needsGrant.length > 0) dispatchAviso({ tipo: 'revisar', rev: { id, warnings: ['replace'], ...(r.readme ? { readme: r.readme } : {}) } });
    } catch (e) {
      setErro(e instanceof SourceError && e.code === 'no_support' ? t('sup_err_no_support') : `${t('sup_err_install')} ${e instanceof Error ? e.message : ''}`.trim());
    } finally {
      setBusy(false);
    }
  };

  const conceder = async (id: string, grants: string[]): Promise<void> => {
    setBusy(true);
    setErro(null);
    const r = await rt.approve(id, grants);
    setBusy(false);
    if (r.ok) dispatchAviso({ tipo: 'conceder' });
    else setErro(t('sup_err_activate', { detail: r.detail ?? r.code }));
  };

  const aoRevisarCatalogo = (id: string, warnings: Array<'unsigned' | 'replace' | 'community'>, readme?: string): void => {
    setErro(null);
    dispatchAviso({ tipo: 'revisar', rev: { id, warnings, ...(readme ? { readme } : {}) } });
    setAba('installed');
  };

  const mudarBusca = (v: string): void => {
    setQuery(v);
    setSelKey(null);
  };
  const mudarFiltro = (v: ManagerState | 'all'): void => {
    setEstado(v);
    setSelKey(null);
  };

  const emRevisao = rev ? rows.find((r) => r.id === rev.id) : undefined;
  const selecionado = selKey ? shown.find((it) => it.key === selKey) : undefined;
  const bloqueio = (id: string, version: string): string | null => (catalogIndex ? blockReason(catalogIndex, id, version) : null);

  return (
    <Dialog title={t('sup_title')} sub={subtituloDaAba(aba, t)} size="xl" id="gerenciar-suplementos" className="sup-manager-janela" onClose={fecharGerenciador} footer={<Rodape onFechar={fecharGerenciador} />}>
      <div className="sup-manager">
        <Abas
          ariaLabel={t('sup_title')}
          ativa={aba}
          onChange={(id) => { setAba(id as AbaId); setSelKey(null); }}
          abas={[
            { id: 'installed', rotulo: t('sup_tab_installed') },
            { id: 'catalog', rotulo: t('sup_tab_catalog') },
          ]}
        >
          {aba === 'installed' ? (
            <div className="sup-tab-body">
              {rev && emRevisao ? (
                <div className="sup-review-stage">
                  {msg ? <div role="status" className="sup-status-msg">{msg}</div> : null}
                  <SupplementReview key={emRevisao.id} row={emRevisao} warnings={rev.warnings} {...(rev.readme ? { readme: rev.readme } : {})} busy={busy} error={erro}
                    onGrant={(g) => void conceder(emRevisao.id, g)} onLater={() => { dispatchAviso({ tipo: 'fechar-revisao' }); setErro(null); }} />
                </div>
              ) : (
                <>
                  <div className="sup-toolbar" role="search">
                    <div className="sup-search">
                      <CampoTexto id={`${uid}-q`} ariaLabel={t('supj_search')} value={query} placeholder={t('supj_search_ph')} onCommit={mudarBusca} onChange={mudarBusca} />
                    </div>
                    <Lista
                      id={`${uid}-f`}
                      ariaLabel={t('supj_filter')}
                      value={estado}
                      opcoes={[
                        { valor: 'all', rotulo: `${t('supj_filter_all')} (${counts.all})` },
                        ...(['active', 'disabled', 'needs-grant', 'failed'] as const).map((st) => ({ valor: st, rotulo: `${t(`sup_state_${st}` as keyof Dict)} (${counts[st]})` })),
                      ]}
                      onChange={(v) => mudarFiltro(v as ManagerState | 'all')}
                    />
                    <HelpPopover label={t('sup_help')} text={`${t('sup_hint')} ${t('supj_shortcut')}`} />
                    <div className="sup-install-row">
                      <Botao variante="primary" disabled={busy} onClick={() => void instalar(pickPackage)}>{t('sup_install_pkg')}</Botao>
                      <Botao disabled={busy} onClick={() => void instalar(pickFolder)}>{t('sup_install_folder')}</Botao>
                    </div>
                    <div className="sup-toolbar-end">
                      <Botao variante="small" onClick={() => useUi.setState({ dialog: 'externalTools', dialogArg: null })}>{t('supj_external_open')}</Botao>
                    </div>
                  </div>
                  {msg ? <div role="status" className="sup-status-msg">{msg}</div> : null}
                  {erro && !emRevisao ? <Aviso nivel="erro">{erro}</Aviso> : null}
                  {conteudo ? <SupplementContent key={conteudo} pluginId={conteudo} onClose={() => setConteudo(null)} /> : null}
                  <div role="status" aria-live="polite" className="sup-count"><Dica>{t('supj_count', { n: shown.length, total: items.length })}</Dica></div>
                  {items.length === 0 ? <Vazio>{t('sup_none')}</Vazio> : shown.length === 0 ? <Dica>{t('supj_none_match')}</Dica> : (
                    <div className={`sup-split${selecionado ? ' has-detail' : ''}`}>
                      <div className="sup-list-pane">
                        <ul aria-label={t('sup_sub')} className="sup-list sup-rows">
                          {shown.map((it) => (
                            <li key={it.key}>
                              {it.kind === 'package' ? (
                                <SupplementCard
                                  r={it.row}
                                  rt={rt}
                                  selected={selecionado?.key === it.key}
                                  onSelect={() => setSelKey(it.key)}
                                  onReview={() => { setErro(null); dispatchAviso({ tipo: 'revisar', rev: { id: it.row.id, warnings: [] } }); }}
                                  onContent={() => setConteudo(it.row.id)}
                                  onUpdate={() => void atualizar(it.row.id, it.row.source)}
                                  blockedReason={bloqueio(it.row.id, it.row.version)}
                                />
                              ) : (
                                <ExternalRow
                                  p={it.view}
                                  state={it.state}
                                  host={host}
                                  selected={selecionado?.key === it.key}
                                  onSelect={() => setSelKey(it.key)}
                                />
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                      {selecionado ? (
                        <aside className="sup-detail-pane" aria-label={t('sup_details_title')}>
                          {selecionado.kind === 'package' ? (
                            <SupplementDetail
                              r={selecionado.row}
                              rt={rt}
                              onReview={() => { setErro(null); dispatchAviso({ tipo: 'revisar', rev: { id: selecionado.row.id, warnings: [] } }); }}
                              onContent={() => setConteudo(selecionado.row.id)}
                              onUpdate={() => void atualizar(selecionado.row.id, selecionado.row.source)}
                              blockedReason={bloqueio(selecionado.row.id, selecionado.row.version)}
                              onBack={() => setSelKey(null)}
                            />
                          ) : (
                            <ExternalDetail
                              p={selecionado.view}
                              state={selecionado.state}
                              host={host}
                              log={rt.log}
                              onBack={() => setSelKey(null)}
                            />
                          )}
                        </aside>
                      ) : null}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <CatalogPanel rt={rt} rows={rows} onReview={aoRevisarCatalogo} onIndexLoaded={setCatalogIndex} />
          )}
        </Abas>
      </div>
    </Dialog>
  );
}
