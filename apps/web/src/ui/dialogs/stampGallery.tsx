import { useMemo, useState, type ReactElement } from 'react';
import { BUILTIN_SHEET_TEMPLATES, BUILTIN_STAMPS, PRO_STAMPS, type StampTemplate } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { useT, type Dict, type Lang } from '../../editor/i18n.ts';
import { formatMm } from '../../editor/stampResize.ts';
import { stampTemplateLabel } from '../../editor/stampNames.ts';
import { browserStorage, readKeptStamps, removeKeptStamp, renameKeptStamp, type KeepResult, type KeptStamp } from '../../editor/stampLocal.ts';
import { applyStamp, type StampSource } from '../../editor/stampUse.ts';
import { Aviso, Botao, CampoTexto, Dica, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { sampleSheet } from './stampEditorParts.tsx';
import { StampThumb } from './stampThumb.tsx';
import { BLANK_ID } from './stampDraft.ts';
import './stampEditor.css';

interface Card {
  key: string;
  name: string;
  tpl: StampTemplate;
  source: StampSource;
}

interface Props {
  onClose: () => void;
  /** Abre o editor: um id do projeto, um pronto (vira cópia), o do zero ou uma cópia de selo guardado. */
  onEdit: (id: string) => void;
  onEditKept: (stamp: KeptStamp) => void;
}

/** Os completos primeiro. */
const READY: readonly StampTemplate[] = [...PRO_STAMPS, ...BUILTIN_STAMPS.filter((t) => !PRO_STAMPS.includes(t))];

/** Formato do cartão: a folha pronta que usa o selo (se houver) e a medida do selo. */
function formatOf(tpl: StampTemplate, lang: Lang): string {
  const own = BUILTIN_SHEET_TEMPLATES.find((s) => s.stampId === tpl.id);
  const size = `${formatMm(tpl.w, lang)} × ${formatMm(tpl.h, lang)} mm`;
  return own ? `${own.size} · ${size}` : size;
}

/** Galeria de selos: prontos, deste projeto e deste computador, com miniaturas. */
export function StampGallery({ onClose, onEdit, onEditKept }: Props): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const sheetId = useUi((s) => s.sheetId);
  const current = (p.sheets ?? []).find((s) => s.id === sheetId);
  const sheet = useMemo(() => sampleSheet(p, (k) => t(k)), [p, t]);
  const [kept, setKept] = useState<KeptStamp[]>(() => readKeptStamps(browserStorage()));
  const [picked, setPicked] = useState<string>(`builtin:${READY[0]!.id}`);
  const [msg, setMsg] = useState<{ level: 'erro' | 'ok'; text: string } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const groups: { title: keyof Dict; empty?: keyof Dict; cards: Card[] }[] = [
    { title: 'se31_gal_ready', cards: READY.map((tpl) => ({ key: `builtin:${tpl.id}`, name: stampTemplateLabel(tpl, lang), tpl, source: { kind: 'project', id: tpl.id } })) },
    { title: 'se31_gal_project', empty: 'se31_empty_project', cards: (p.stampTemplates ?? []).map((tpl) => ({ key: `project:${tpl.id}`, name: tpl.name, tpl, source: { kind: 'project', id: tpl.id } })) },
    { title: 'se31_gal_computer', empty: 'se31_empty_computer', cards: kept.map((k) => ({ key: `kept:${k.id}`, name: k.name, tpl: k.template, source: { kind: 'kept', stamp: k } })) },
  ];
  const card = groups.flatMap((g) => g.cards).find((c) => c.key === picked);

  const pick = (key: string): void => {
    setPicked(key);
    setRenaming(false);
    setDeleting(false);
    setMsg(null);
  };
  const use = (all: boolean): void => {
    if (!card) return;
    const r = applyStamp(editor.store, card.source, all ? 'all' : [current!.id]);
    setMsg('error' in r ? { level: 'erro', text: r.error } : { level: 'ok', text: all ? t('se31_used_all', { n: r.sheets }) : t('se31_used') });
  };
  const edit = (c: Card | undefined): void => {
    if (!c) return;
    if (c.source.kind === 'kept') onEditKept(c.source.stamp);
    else onEdit(c.source.id);
  };
  const stored = (r: KeepResult): void => {
    setRenaming(false);
    setDeleting(false);
    if ('error' in r) return setMsg({ level: 'erro', text: t(r.error === 'full' ? 'se31_storage_full' : 'se31_storage_off') });
    setKept(r.list);
  };

  return (
    <Dialog
      id="stamp-editor"
      title={t('se31_gallery')}
      sub={card?.name}
      onClose={onClose}
      size="XG"
      footer={
        <Rodape
          extras={
            <>
              <Botao data-acao="usar" disabled={!card || !current} title={current ? undefined : t('se31_no_sheet')} onClick={() => use(false)}>{t('se31_use_sheet')}</Botao>
              <Botao data-acao="usar-todas" disabled={!card || (p.sheets ?? []).length === 0} onClick={() => use(true)}>{t('se31_use_all')}</Botao>
            </>
          }
          onCancelar={onClose}
          onOk={() => edit(card)}
          okDesabilitado={!card}
          rotuloOk={t(card?.key.startsWith('project:') ? 'se31_edit' : 'se31_edit_copy')}
        />
      }
    >
      <div className="pr29-gallery">
        {msg ? <Aviso nivel={msg.level === 'erro' ? 'erro' : 'info'}>{msg.text}</Aviso> : null}
        {current ? null : <Dica>{t('se31_no_sheet')}</Dica>}
        {groups.map((g) => (
          <section key={g.title} aria-label={t(g.title)}>
            <h3>{t(g.title)}</h3>
            <div className="pr29-cards">
              {g.title === 'se31_gal_ready' ? (
                <button type="button" className="pr29-card blank" data-card="blank" onClick={() => onEdit(BLANK_ID)}>
                  <span className="pr29-mini plus">+</span>
                  <span>{t('se31_blank_new')}</span>
                </button>
              ) : null}
              {g.cards.map((c) => (
                <button key={c.key} type="button" data-card={c.key} className={`pr29-card${picked === c.key ? ' on' : ''}`} aria-pressed={picked === c.key} title={c.name} onClick={() => pick(c.key)} onDoubleClick={() => edit(c)}>
                  <StampThumb p={p} tpl={c.tpl} sheet={sheet} lang={lang} />
                  <span className="pr29-card-format">{formatOf(c.tpl, lang)}</span>
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
            {g.cards.length === 0 && g.empty ? <Dica>{t(g.empty)}</Dica> : null}
            {g.title === 'se31_gal_computer' && card?.source.kind === 'kept' ? (
              <div className="km-row">
                {renaming ? (
                  <CampoTexto key={card.key} id="se-kept-name" ariaLabel={t('col_name')} value={card.name} onCommit={(v) => stored(renameKeptStamp(browserStorage(), (card.source as { stamp: KeptStamp }).stamp.id, v))} />
                ) : (
                  <Botao variante="small" onClick={() => { setRenaming(true); setDeleting(false); }}>{t('se31_rename')}</Botao>
                )}
                {deleting ? (
                  <span role="alertdialog" className="km-row">
                    <span>{t('se31_delete_ask', { name: card.name })}</span>
                    <Botao variante="danger" onClick={() => stored(removeKeptStamp(browserStorage(), (card.source as { stamp: KeptStamp }).stamp.id))}>{t('kit_excluir')}</Botao>
                    <Botao variante="small" onClick={() => setDeleting(false)}>{t('kit_cancelar')}</Botao>
                  </span>
                ) : (
                  <Botao variante="small" onClick={() => { setDeleting(true); setRenaming(false); }}>{t('kit_excluir')}</Botao>
                )}
              </div>
            ) : null}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
