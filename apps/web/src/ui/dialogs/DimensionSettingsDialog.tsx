import { useState, type KeyboardEvent, type ReactElement } from 'react';
import type { DimensionStyle, OpeningDimRef, WallDimRef } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { Abas, Alternar, Botao, LinhaCampo, Lista, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { applyDraft, defaultDraft, draftFromProject, openingOptions, wallOptions, type DimensionDraft } from './dimensionSettingsModel.ts';
import {
  DIM_TICK_OPTIONS,
  LEADER_ORIGIN_OPTIONS,
  PRECISION_OPTIONS,
  READ_CONVENTION_OPTIONS,
  TEXT_FIT_OPTIONS,
  TEXT_PLACEMENT_OPTIONS,
  UNIT_OPTIONS,
  defaultStyleDraft,
  fontOptions,
  formatDecimal,
  hasStyleErrors,
  parseDecimal,
  styleDiff,
  styleDraftFromProject,
  validateStyleDraft,
  type StyleDraft,
  type StyleNumKey,
} from './dimensionStyleModel.ts';
import { DimensionStylePreview } from './dimensionStylePreview.tsx';
import { useT, type Dict } from '../../editor/i18n.ts';

const close = (): void => useUi.setState({ dialog: null, dialogArg: null });

type Tab = 'refs' | 'style';

export interface DimensionSettingsDialogProps {
  /** Recebe só os campos alterados do estilo global (merge em `ProjectSettings.dimensionStyle`). Não chamado se nada mudou. */
  onApplyStyle?: (patch: Partial<DimensionStyle>) => void;
}

/**
 * "Cotas…" em Padrões do projeto. Duas abas: referências das cotas dinâmicas (como antes) e o estilo global
 * das cotas (marcador, texto, linhas de extensão, formato). OK aplica as duas; Esc cancela.
 */
export function DimensionSettingsDialog({ onApplyStyle }: DimensionSettingsDialogProps = {}): ReactElement {
  const { t, lang } = useT();
  const [tab, setTab] = useState<Tab>('refs');
  const [draft, setDraft] = useState<DimensionDraft>(() => draftFromProject(editor.project));
  const [current] = useState<StyleDraft>(() => styleDraftFromProject(editor.project));
  const [style, setStyle] = useState<StyleDraft>(() => styleDraftFromProject(editor.project));
  /** Texto digitado nos campos numéricos (vírgula ou ponto), para não reformatar enquanto o usuário digita. */
  const [texts, setTexts] = useState<Partial<Record<StyleNumKey, string>>>({});
  const styleErrors = validateStyleDraft(style, lang);

  const confirmar = (): void => {
    if (hasStyleErrors(styleErrors)) {
      setTab('style');
      return;
    }
    editor.store.exec({ type: 'setSettings', patch: { dimensions: applyDraft(draft) } });
    const patch = styleDiff(style, current);
    if (Object.keys(patch).length > 0) onApplyStyle?.(patch);
    close();
  };

  /** Enter num campo de texto ou número aplica (como OK). Selects e botões mantêm o comportamento nativo. */
  const enterAplica = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    confirmar();
  };

  const restaurarEstilo = (): void => {
    setStyle(defaultStyleDraft());
    setTexts({});
  };

  const setNum = (key: StyleNumKey, raw: string): void => {
    setTexts((t) => ({ ...t, [key]: raw }));
    setStyle((s) => ({ ...s, [key]: parseDecimal(raw) }));
  };

  const numRow = (key: StyleNumKey, label: string): ReactElement => (
    <LinhaCampo key={key} rotulo={label} erro={styleErrors[key]} id={`dst-${key}`}>
      {(id) => (
        <input
          id={id}
          className="input wide"
          type="text"
          inputMode="decimal"
          value={texts[key] ?? formatDecimal(style[key], lang)}
          onChange={(e) => setNum(key, e.target.value)}
        />
      )}
    </LinhaCampo>
  );

  const textRow = (key: 'prefix' | 'suffix', label: string): ReactElement => (
    <LinhaCampo key={key} rotulo={label} erro={styleErrors[key]} id={`dst-${key}`}>
      {(id) => (
        <input
          id={id}
          className="input wide"
          type="text"
          value={style[key]}
          onChange={(e) => setStyle({ ...style, [key]: e.target.value })}
        />
      )}
    </LinhaCampo>
  );

  const selectRow = <K extends keyof DimensionStyle>(
    key: K,
    label: string,
    options: ReadonlyArray<{ value: DimensionStyle[K]; label: keyof Dict }>,
  ): ReactElement => (
    <LinhaCampo key={String(key)} rotulo={label} id={`dst-${String(key)}`}>
      {(id) => (
        <Lista
          id={id}
          value={String(style[key])}
          onChange={(v) => {
            const picked = options.find((o) => String(o.value) === v);
            if (picked) setStyle({ ...style, [key]: picked.value });
          }}
          opcoes={options.map((o) => ({ valor: String(o.value), rotulo: t(o.label) }))}
        />
      )}
    </LinhaCampo>
  );

  const fontRow = (): ReactElement => (
    <LinhaCampo key="font-select" rotulo={t('dlt_fld_font')} id="dst-font-select">
      {(id) => (
        <Lista
          id={id}
          value={style.font}
          onChange={(v) => setStyle({ ...style, font: v })}
          opcoes={fontOptions(style.font).map((f) => ({ valor: f, rotulo: f }))}
        />
      )}
    </LinhaCampo>
  );

  return (
    <Dialog
      title={t('dlt_dim_settings_title')}
      sub={tab === 'refs'
        ? t('dlt_dim_settings_sub_refs')
        : t('dlt_dim_settings_sub_style')}
      size={tab === 'style' ? 'wide' : 'mid'}
      onClose={close}
      onSubmit={confirmar}
      footer={
        <Rodape
          esquerda={
            <>
              {tab === 'refs'
                ? <Botao onClick={() => setDraft(defaultDraft())}>{t('dlt_restore_defaults')}</Botao>
                : <Botao onClick={restaurarEstilo}>{t('dlt_restore_default')}</Botao>}
              {tab === 'style' ? <Botao title={t('dlt_tt_dim_families')} onClick={() => useUi.setState({ dialog: 'dimensionFamilies' })}>{t('dlt_dim_families_button')}</Botao> : null}
            </>
          }
          onCancelar={close}
          onOk={confirmar}
        />
      }
    >
      <Abas
        ariaLabel={t('dlt_dim_settings_title')}
        abas={[
          { id: 'refs', rotulo: t('dlt_tab_refs') },
          { id: 'style', rotulo: t('dlt_tab_style') },
        ]}
        ativa={tab}
        onChange={(id) => setTab(id as Tab)}
      >
      <div onKeyDown={enterAplica}>
        {tab === 'refs' ? (
          <>
            <LinhaCampo rotulo={t('dlt_fld_wall_ref')} id="dim-wall">
              {(id) => (
                <Lista
                  id={id}
                  value={draft.wallRef}
                  onChange={(v) => setDraft({ ...draft, wallRef: v as WallDimRef })}
                  opcoes={wallOptions(lang).map((o) => ({ valor: o.value, rotulo: o.label }))}
                />
              )}
            </LinhaCampo>
            <LinhaCampo rotulo={t('dlt_fld_opening_ref')} id="dim-opening">
              {(id) => (
                <Lista
                  id={id}
                  value={draft.openingRef}
                  onChange={(v) => setDraft({ ...draft, openingRef: v as OpeningDimRef })}
                  opcoes={openingOptions(lang).map((o) => ({ valor: o.value, rotulo: o.label }))}
                />
              )}
            </LinhaCampo>
            <LinhaCampo rotulo={t('dlt_fld_show_placement')} id="dim-place">
              {(id) => <Alternar id={id} checked={draft.showOnPlacement} onChange={(v) => setDraft({ ...draft, showOnPlacement: v })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('dlt_fld_show_selection')} id="dim-select">
              {(id) => <Alternar id={id} checked={draft.showOnSelection} onChange={(v) => setDraft({ ...draft, showOnSelection: v })} />}
            </LinhaCampo>
          </>
        ) : (
          <>
            <DimensionStylePreview style={style} />
            <div className="dlg-space-10" />
            {selectRow('tick', t('dlt_fld_tick_mark'), DIM_TICK_OPTIONS)}
            {numRow('tickSize', t('dlt_fld_tick_size_mm'))}
            {numRow('textHeight', t('dlt_fld_text_height_mm'))}
            {fontRow()}
            {numRow('extensionGap', t('dlt_fld_ext_gap_mm'))}
            {numRow('extensionOvershoot', t('dlt_fld_ext_overshoot_mm'))}
            {numRow('textGap', t('dlt_fld_text_gap_mm'))}
            {selectRow('textPlacement', t('dlt_fld_text_position'), TEXT_PLACEMENT_OPTIONS)}
            {selectRow('readConvention', t('dlt_fld_read_convention'), READ_CONVENTION_OPTIONS)}
            {selectRow('textFit', t('dlt_fld_text_fit'), TEXT_FIT_OPTIONS)}
            <LinhaCampo rotulo={t('dlt_fld_leader_no_fit')} id="dst-leaderWhenNoFit">
              {(id) => <Alternar id={id} checked={style.leaderWhenNoFit} onChange={(v) => setStyle({ ...style, leaderWhenNoFit: v })} />}
            </LinhaCampo>
            {numRow('stackSpacing', t('dlt_fld_stack_spacing_mm'))}
            {numRow('leaderWeight', t('dlt_fld_leader_weight'))}
            {numRow('leaderLanding', t('dlt_fld_leader_landing'))}
            {selectRow('leaderOrigin', t('dlt_fld_leader_origin'), LEADER_ORIGIN_OPTIONS)}
            {selectRow('unit', t('dlt_fld_unit_measure'), UNIT_OPTIONS)}
            {selectRow('precision', t('dlt_fld_precision'), PRECISION_OPTIONS)}
            {textRow('prefix', t('dlt_fld_prefix'))}
            {textRow('suffix', t('dlt_fld_suffix'))}
          </>
        )}
      </div>
      </Abas>
    </Dialog>
  );
}
