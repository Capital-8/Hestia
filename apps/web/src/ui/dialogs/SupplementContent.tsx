import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { ContentItem, ContentOffer } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { loadContent, loadedCount, previewContent, previewRemoval, removeContent } from '../../plugins/contentBridge.ts';
import { supplementRuntime } from '../../plugins/supApp.ts';
import { Alternar, Aviso, Botao, Dica, Secao } from '../kit/index.ts';
import './kitMigrados.css';

/**
 * Suplementos › Carregar conteúdo: lista as famílias e os materiais que o suplemento ativo oferece, mostra a prévia (novo,
 * já carregado, atualização, recusado) e só grava quando o usuário clica em Carregar (um passo de Desfazer). Remover o
 * conteúdo é seguro: o que está em uso fica e é avisado.
 */
export function SupplementContent({ pluginId, onClose }: { pluginId: string; onClose: () => void }): ReactElement {
  const { t } = useT();
  const rt = supplementRuntime();
  const model = rt.modelPort;
  const [offer, setOffer] = useState<ContentOffer | null | undefined>(undefined);
  const [fam, setFam] = useState<Set<string>>(new Set());
  const [mat, setMat] = useState<Set<string>>(new Set());
  const [upd, setUpd] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    void rt.contentOffers().then((all) => {
      const o = all.find((x) => x.pluginId === pluginId) ?? null;
      setOffer(o);
      setFam(new Set(o?.families.map((f) => f.id) ?? []));
      setMat(new Set(o?.materials.map((m) => m.id) ?? []));
    });
  }, [rt, pluginId]);

  const opts = useMemo(() => ({ updateExisting: upd, select: { families: fam, materials: mat } }), [upd, fam, mat]);
  // `rev` força nova prévia depois de carregar ou remover (o projeto mudou).
  const plan = useMemo(() => (offer ? previewContent(model, offer, opts) : null), [offer, model, opts, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const remocao = useMemo(() => previewRemoval(model, pluginId), [model, pluginId, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (set: Set<string>, id: string, fn: (s: Set<string>) => void): void => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id); else n.add(id);
    fn(n);
  };

  if (offer === undefined) return <section className="prow-card sup-card" />;
  if (offer === null) return <section className="prow-card sup-card"><Dica>{t('sup_content_none')}</Dica><Botao onClick={onClose}>{t('sup_content_close')}</Botao></section>;

  const carregar = (): void => {
    setMsg(null);
    setErro(null);
    const r = loadContent(model, offer, opts);
    if (r.result.ok) setMsg(r.result.applied === 0 ? t('sup_content_nothing') : t('sup_content_loaded', { n: String(r.plan.counts.applied) }));
    else setErro(t('sup_content_err', { detail: r.result.error }));
    setRev((v) => v + 1);
  };
  const remover = (): void => {
    setMsg(null);
    setErro(null);
    const r = removeContent(model, pluginId);
    if (r.result.ok) setMsg(t('sup_content_removed', { n: String(r.plan.commands.filter((c) => c.type.startsWith('delete') && c.type !== 'deletePluginData').length) }));
    else setErro(t('sup_content_err', { detail: r.result.error }));
    setRev((v) => v + 1);
  };
  const linha = (it: ContentItem): ReactElement => (
    <li key={it.id} data-status={it.status}>
      <span className={`sup-status-${it.status}`}>{t(`sup_content_st_${it.status}` as keyof Dict)}</span>{' '}
      {t(`sup_content_kind_${it.kind}` as keyof Dict)}: {it.name} <code>{it.id}</code>
      {it.error ? <span role="alert" className="sup-status-invalid"> — {it.error}</span> : null}
    </li>
  );
  const livres = remocao.items.filter((i) => i.status === 'removable').length;
  const usados = remocao.items.filter((i) => i.status === 'in-use');
  return (
    <section className="prow-card sup-card" aria-label={t('sup_content_title')}>
      <strong>{t('sup_content_title')}: {offer.pluginName}</strong>
      <Dica>{t('sup_content_hint')}</Dica>
      {offer.materials.length > 0 ? <Secao titulo={t('sup_content_materials')}>
        {offer.materials.map((m) => <span key={m.id} className="sup-check-label"><Alternar checked={mat.has(m.id)} onChange={() => toggle(mat, m.id, setMat)}>{m.name}</Alternar></span>)}
      </Secao> : null}
      {offer.families.length > 0 ? <Secao titulo={t('sup_content_families')}>
        {offer.families.map((f) => <span key={f.id} className="sup-check-label"><Alternar checked={fam.has(f.id)} onChange={() => toggle(fam, f.id, setFam)}>{f.id} ({t(`sup_content_kind_${f.category}` as keyof Dict)})</Alternar></span>)}
      </Secao> : null}
      <div className="sup-check-block"><Alternar checked={upd} onChange={setUpd}>{t('sup_content_update_existing')}</Alternar></div>
      <div aria-label={t('sup_content_preview')}><strong>{t('sup_content_preview')}</strong><ul>{plan?.items.map(linha)}</ul></div>
      {msg ? <div role="status">{msg}</div> : null}
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {loadedCount(model, pluginId) > 0 ? <Dica>{t('sup_content_remove_preview', { free: String(livres), used: String(usados.length) })}{usados.length ? ` ${t('sup_content_blocked', { names: usados.map((u) => u.name).join(', ') })}` : ''}</Dica> : null}
      <div className="sup-actions">
        <Botao variante="primary" disabled={!plan || plan.counts.applied === 0} onClick={carregar}>{t('sup_content_load', { n: String(plan?.counts.applied ?? 0) })}</Botao>
        <Botao disabled={livres === 0} onClick={remover}>{t('sup_content_remove')}</Botao>
        <Botao onClick={onClose}>{t('sup_content_close')}</Botao>
      </div>
    </section>
  );
}
