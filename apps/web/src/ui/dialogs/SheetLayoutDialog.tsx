import { useRef, useState, type ReactElement } from 'react';
import { definicaoDoDetalhePreventivo, isComponent, sheetOf, type Project, type Sheet, type SheetGuide, type SheetViewport } from '@hestia/model';
import { captionOf, rotuloDoParametroPreventivo, textoPreventivo } from '@hestia/render';
import { definirAquiDoPlano, definirValorDoDetalhe, restaurarValoresDoDetalhe, valorAtualDoParametro } from '../../editor/detalhesPreventivoAcoes.ts';
import { editor, useProject } from '../../editor/controller.ts';
import { readImageFile } from '../../editor/sheetImages.ts';
import { addFreeImageAction, addFreeTextAction, newGuide, setGuidesAction, updateFreeTextAction } from '../../editor/stampActions.ts';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Aviso, Botao, CampoNumero, LinhaCampo, Lista, Rodape, Secao, Vazio } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import './kitMigrados.css';
import './stampEditor.css';

/**
 * Layout livre da prancha (0.2.9): textos e imagens livres, guias de alinhamento e o travamento de cada vista. Mover,
 * redimensionar e alinhar continuam na própria prancha (arrasto com encaixe nas guias); aqui ficam o que não é gesto.
 * Tudo grava com desfazer e sai igual na tela, no PDF e no DXF.
 */
export function SheetLayoutDialog({ sheetId }: { sheetId: string }): ReactElement | null {
  const { t, lang } = useT();
  const p = useProject();
  const s = sheetOf(p, sheetId);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  if (!s) return null;
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const run = (f: () => string | null | void): void => {
    try {
      setErr(f() || '');
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('prn29_err_refused'));
    }
  };
  const free = s.viewports.filter((v) => v.view.kind === 'freeText' || v.view.kind === 'freeImage');
  const guides = s.guides ?? [];
  const setGuides = (next: SheetGuide[]): void => run(() => setGuidesAction(editor.store, s.id, next));
  const lock = (v: SheetViewport, locked: boolean): void => run(() => void editor.store.exec({ type: 'updateViewport', sheetId: s.id, id: v.id, patch: { locked: locked ? true : undefined } }, t('prn29_undo_lock')));
  const remove = (v: SheetViewport): void => run(() => void editor.store.exec({ type: 'removeViewport', sheetId: s.id, id: v.id }, t('prn29_undo_free_remove')));
  const pickImage = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      const src = await readImageFile(file);
      run(() => void addFreeImageAction(editor.store, s.id, src));
    } catch {
      setErr(t('prn29_err_image'));
    }
  };
  const label = (v: SheetViewport): string => captionOf(p, v.view, v, lang) || t('prn29_add_logo');

  return (
    <Dialog id="sheet-layout" title={t('prn29_layout_free')} sub={`${s.number} · ${s.name}`} onClose={close} size="M" footer={<Rodape onFechar={close} />}>
      <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden aria-label={t('prn29_add_image')} onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ''; }} />
      <Secao titulo={t('prn29_free_items')}>
        <div className="km-row">
          <Botao onClick={() => run(() => void addFreeTextAction(editor.store, s.id))}>{t('prn29_add_free_text')}</Botao>
          <Botao onClick={() => fileRef.current?.click()}>{t('prn29_add_image')}</Botao>
        </div>
        {free.length === 0 ? <Vazio>{t('prn29_no_free_items')}</Vazio> : null}
        {free.map((v) => (
          <div key={v.id} className="pr29-free-row">
            {v.view.kind === 'freeText' ? (
              <FreeTextRow s={s} v={v} view={v.view} onError={setErr} />
            ) : (
              <b>{t('prn29_image_item')}</b>
            )}
            <div className="km-row">
              <Alternar id={`fl-${v.id}`} checked={v.locked === true} onChange={(c) => lock(v, c)}>{t('prn29_locked')}</Alternar>
              <Botao variante="small" onClick={() => remove(v)}>{t('dlc_btn_remove')}</Botao>
            </div>
          </div>
        ))}
        <Aviso>{t('prn29_free_hint')}</Aviso>
      </Secao>
      <Secao titulo={t('prn29_guides')}>
        <div className="km-row">
          <Botao onClick={() => setGuides([...guides, newGuide('x', Math.round(s.margin + 20))])}>{t('prn29_guide_add_v')}</Botao>
          <Botao onClick={() => setGuides([...guides, newGuide('y', Math.round(s.margin + 20))])}>{t('prn29_guide_add_h')}</Botao>
        </div>
        {guides.length === 0 ? <Vazio>{t('prn29_no_guides')}</Vazio> : null}
        {guides.map((g) => (
          <div key={g.id} className="pr29-guide-row">
            <span>{g.axis === 'x' ? t('prn29_guide_v') : t('prn29_guide_h')}</span>
            <CampoNumero id={`gd-${g.id}`} value={g.at} decimals={1} unit="mm" min={0} onCommit={(v) => setGuides(guides.map((x) => (x.id === g.id ? { ...x, at: v } : x)))} /> {/* units-ok: posição da guia em mm de papel */}
            <Botao variante="small" onClick={() => setGuides(guides.filter((x) => x.id !== g.id))}>{t('dlc_btn_remove')}</Botao>
          </div>
        ))}
      </Secao>
      <Secao titulo={t('prn29_views_lock')} recolhivel estadoId="prancha.layout.travar">
        {s.viewports.filter((v) => v.view.kind !== 'freeText' && v.view.kind !== 'freeImage').map((v) => (
          <div key={v.id} className="km-row">
            <Alternar id={`lk-${v.id}`} checked={v.locked === true} onChange={(c) => lock(v, c)}>{label(v)}</Alternar>
          </div>
        ))}
      </Secao>
      {s.viewports.some((v) => v.view.kind === 'detalhePreventivo' || v.view.kind === 'planoEmergencia') ? (
        <Secao titulo={t('prevd_section')} recolhivel estadoId="prancha.layout.preventivo">
          {s.viewports.map((v) => (v.view.kind === 'detalhePreventivo' || v.view.kind === 'planoEmergencia' ? <PreventivoVista key={v.id} p={p} s={s} v={v} onError={setErr} /> : null))}
          <Aviso>{textoPreventivo(lang, 'ui_conferir')}</Aviso>
        </Secao>
      ) : null}
      {err ? <Aviso nivel="erro">{err}</Aviso> : null}
    </Dialog>
  );
}

function FreeTextRow({ s, v, view, onError }: { s: Sheet; v: SheetViewport; view: Extract<SheetViewport['view'], { kind: 'freeText' }>; onError: (m: string) => void }): ReactElement {
  const { t } = useT();
  const upd = (patch: { text?: string; sizeMm?: number; align?: 'left' | 'center' | 'right' }): void => onError(updateFreeTextAction(editor.store, s.id, v.id, patch) ?? '');
  return (
    <>
      <LinhaCampo rotulo={t('prn29_text')} id={`ft-${v.id}`}>
        <textarea id={`ft-${v.id}`} className="pr29-textarea" rows={3} defaultValue={view.text} key={view.text} onBlur={(e) => { if (e.target.value !== view.text) upd({ text: e.target.value }); }} />
      </LinhaCampo>
      <div className="km-row">
        <LinhaCampo rotulo={t('prn29_text_size')} id={`fs-${v.id}`}>
          <CampoNumero id={`fs-${v.id}`} value={view.sizeMm} decimals={1} unit="mm" min={0.5} max={50} onCommit={(x) => upd({ sizeMm: x })} /> {/* units-ok: altura do texto em mm de papel */}
        </LinhaCampo>
        <Lista id={`fa-${v.id}`} ariaLabel={t('prn29_align')} value={view.align ?? 'left'} opcoes={[{ valor: 'left', rotulo: t('prn29_align_left') }, { valor: 'center', rotulo: t('prn29_align_center') }, { valor: 'right', rotulo: t('prn29_align_right') }]} onChange={(a) => upd({ align: a as 'left' | 'center' | 'right' })} />
      </div>
    </>
  );
}

/** Valores (mm) de um detalhe do preventivo, ou a escolha do "você está aqui" do plano de emergência. */
function PreventivoVista({ p, s, v, onError }: { p: Project; s: Sheet; v: SheetViewport; onError: (m: string) => void }): ReactElement | null {
  const { t, lang } = useT();
  const titulo = captionOf(p, v.view, v, lang);
  if (v.view.kind === 'detalhePreventivo') {
    const view = v.view;
    const def = definicaoDoDetalhePreventivo(view.detalhe);
    return (
      <div className="pr29-free-row">
        <b>{titulo}</b>
        <div className="km-row">
          {def.parametros.map((q) => (
            <LinhaCampo key={q.id} rotulo={rotuloDoParametroPreventivo(lang, q.id)} id={`dp-${v.id}-${q.id}`}>
              <CampoNumero id={`dp-${v.id}-${q.id}`} value={valorAtualDoParametro(view, q.id)} decimals={0} unit="mm" min={q.min} max={q.max} onCommit={(x) => onError(definirValorDoDetalhe(editor.store, s.id, v.id, q.id, x) ?? '')} /> {/* units-ok: medida construtiva do detalhe em mm */}
            </LinhaCampo>
          ))}
        </div>
        <Botao variante="small" onClick={() => onError(restaurarValoresDoDetalhe(editor.store, s.id, v.id) ?? '')}>{textoPreventivo(lang, 'ui_restaurar')}</Botao>
      </div>
    );
  }
  if (v.view.kind === 'planoEmergencia') {
    const view = v.view;
    const placas = Object.values(p.elements).filter((e) => isComponent(e) && e.levelId === view.levelId && e.familyId === 'fam_inc_voce_aqui');
    return (
      <div className="pr29-free-row">
        <b>{titulo}</b>
        <LinhaCampo rotulo={t('prevd_aqui_label')} id={`pe-${v.id}`}>
          <Lista
            id={`pe-${v.id}`}
            ariaLabel={t('prevd_aqui_label')}
            value={view.aquiId ?? ''}
            opcoes={[{ valor: '', rotulo: t('prevd_aqui_todos') }, ...placas.map((e, i) => ({ valor: e.id, rotulo: t('prevd_aqui_n', { n: i + 1 }) }))]}
            onChange={(id) => onError(definirAquiDoPlano(editor.store, s.id, v.id, id === '' ? undefined : id) ?? '')}
          />
        </LinhaCampo>
      </div>
    );
  }
  return null;
}
