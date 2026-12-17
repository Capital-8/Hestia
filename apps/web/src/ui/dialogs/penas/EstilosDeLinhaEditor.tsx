import { useState, type ReactElement } from 'react';
import {
  LINE_LABEL_OFFSET_MM,
  LINE_STYLE_AUTO_COLOR,
  LINE_STYLE_PATTERNS,
  LINE_STYLE_PICKER_DEFAULT,
  LINE_STYLE_TEXT_MAX,
  dimensionStyleOf,
  graphicsOf,
  lineStyleIssues,
  lineStyleUsage,
  lineWeightMm,
  type LineStyle,
  type LineStylePattern,
} from '@hestia/model';
import { editor, useProject } from '../../../editor/controller.ts';
import { deleteLineStyle, nextLineStyleId, saveLineStyle } from '../../../editor/lineStyleActions.ts';
import { useUi } from '../../../editor/state.ts';
import { fmtNum, useT, type Dict } from '../../../editor/i18n.ts';
import { NumField, TextField } from '../../fields.tsx';
import { Alternar, Aviso, Botao, Lista, Secao } from '../../kit/index.ts';
import { lineStyleChoices } from '../../LineStyleFields.tsx';
import { FamilyHint, FamilyRow } from '../familia/index.ts';
import { PRECISION_OPTIONS, UNIT_OPTIONS, fontOptions } from '../dimensionStyleModel.ts';
import { LineTypePreview } from '../LineTypePreview.tsx';

const PATTERN_KEY: Record<LineStylePattern, keyof Dict> = {
  solid: 'ls_pat_solid',
  dashed: 'ls_pat_dashed',
  'dash-dot': 'ls_pat_dash_dot',
  dotted: 'ls_pat_dotted',
  hidden: 'ls_pat_hidden',
};
const INHERIT = 'inherit';

/**
 * Estilos de linha do usuário, dentro da aba Avançado da janela de penas: escolhe o estilo, edita peso (1 a 16 da tabela
 * de pesos), cor, padrão e o texto do comprimento, e aplica, duplica ou exclui. Mesmas regras e mesmos comandos do antigo
 * diálogo de estilos de linha.
 */
export function EstilosDeLinhaEditor(): ReactElement {
  const p = useProject();
  const { t, lang } = useT();
  const arg = useUi((s) => s.dialogArg);
  const tipos = lineStyleChoices(p, lang);
  const [escolhido, setEscolhido] = useState<string>(() => (tipos.some((s) => s.id === arg) ? arg! : tipos[0]!.id));
  const typeId = tipos.some((s) => s.id === escolhido) ? escolhido : tipos[0]!.id;
  const src = tipos.find((s) => s.id === typeId)!;
  const [draft, setDraft] = useState<LineStyle>(() => ({ ...src }));
  const [current, setCurrent] = useState(typeId);
  const [destino, setDestino] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  if (current !== typeId) {
    setCurrent(typeId);
    setDraft({ ...src });
    setDestino(null);
    setErro(null);
  }
  const dim = dimensionStyleOf(p.settings);
  const uso = lineStyleUsage(p)[draft.id] ?? 0;
  const outros = tipos.filter((s) => s.id !== draft.id);
  const alvo = destino && outros.some((s) => s.id === destino) ? destino : (outros[0]?.id ?? '');
  const problemas = lineStyleIssues(draft, lang);
  const mm = lineWeightMm(graphicsOf(p).lineWeights, draft.weight, 100);
  const set = (patch: Partial<LineStyle>): void => { setDraft({ ...draft, ...patch }); setErro(null); };
  const setOpt = <K extends keyof LineStyle>(k: K, v: LineStyle[K] | undefined): void => {
    const next = { ...draft };
    if (v === undefined) delete next[k];
    else next[k] = v as LineStyle[K];
    setDraft(next);
    setErro(null);
  };
  const aplicar = (): void => {
    if (problemas.length) { setErro(problemas.join(' ')); return; }
    const r = saveLineStyle(editor.store, draft);
    setErro(r.error);
  };
  const duplicar = (): void => {
    const id = nextLineStyleId(editor.store);
    const r = saveLineStyle(editor.store, { ...draft, id, name: `${draft.name} (${t('ls_copy_suffix')})` });
    setErro(r.error);
    if (r.ok) setEscolhido(id);
  };
  const excluir = (): void => {
    const r = deleteLineStyle(editor.store, draft.id, uso > 0 ? alvo : undefined);
    if (!r.ok) { setErro(r.error); return; }
    const ui = useUi.getState();
    if (ui.options.detailLineStyleId === draft.id) useUi.setState({ options: { ...ui.options, detailLineStyleId: alvo || undefined } });
    setEscolhido(alvo);
  };
  return (
    <Secao titulo={t('pen_adv_styles')}>
      <div className="km-row">
        <label htmlFor="pen-ls-pick">{t('pen_adv_style_pick')}</label>
        <Lista id="pen-ls-pick" ariaLabel={t('pen_adv_style_pick')} value={typeId} onChange={setEscolhido} opcoes={tipos.map((s) => ({ valor: s.id, rotulo: s.name }))} />
        <span className="km-soft">{t('ls_usage', { n: String(uso) })}</span>
      </div>
      <div className="pen-ls-grid">
        <div className="km-col-tight">
          <FamilyRow label={t('ls_name')} htmlFor="ls-name">
            <TextField id="ls-name" value={draft.name} onCommit={(v) => set({ name: v })} />
          </FamilyRow>
          <FamilyRow label={t('ls_weight')} htmlFor="ls-weight">
            <NumField id="ls-weight" value={draft.weight} decimals={0} min={1} max={16} onCommit={(v) => set({ weight: Math.min(16, Math.max(1, Math.round(v))) })} />
          </FamilyRow>
          <FamilyHint>{t('ls_weight_mm', { mm: fmtNum(mm, 2, lang) })}</FamilyHint>
          <FamilyRow label={t('ls_pattern')} htmlFor="ls-pattern">
            <Lista id="ls-pattern" ajustar value={draft.pattern} onChange={(v) => set({ pattern: v as LineStylePattern })} opcoes={LINE_STYLE_PATTERNS.map((k) => ({ valor: k, rotulo: t(PATTERN_KEY[k]) }))} />
          </FamilyRow>
          <FamilyRow label={t('ls_color')} htmlFor="ls-color-mode">
            <Lista
              id="ls-color-mode"
              ajustar
              value={draft.color === LINE_STYLE_AUTO_COLOR ? INHERIT : 'custom'}
              onChange={(v) => set({ color: v === INHERIT ? LINE_STYLE_AUTO_COLOR : LINE_STYLE_PICKER_DEFAULT })}
              opcoes={[{ valor: INHERIT, rotulo: t('ls_color_auto') }, { valor: 'custom', rotulo: t('ls_color_custom') }]}
            />
            {draft.color === LINE_STYLE_AUTO_COLOR ? null : (
              <input id="ls-color" className="input" type="color" aria-label={t('ls_a11y_color')} value={draft.color} onChange={(e) => set({ color: e.target.value })} />
            )}
          </FamilyRow>
          <FamilyRow label={t('ls_show_length')} htmlFor="ls-showlen">
            <Alternar id="ls-showlen" ariaLabel={t('ls_show_length')} checked={draft.showLength === true} onChange={(v) => set({ showLength: v })} />
          </FamilyRow>
        </div>
        <div className="km-col-tight">
          <FamilyRow label={t('dlt_fld_text_height')} htmlFor="ls-th-mode">
            <Lista
              id="ls-th-mode"
              ajustar
              value={draft.textMm === undefined ? INHERIT : 'custom'}
              onChange={(v) => setOpt('textMm', v === INHERIT ? undefined : dim.textHeight)}
              opcoes={[{ valor: INHERIT, rotulo: t('ls_text_inherit', { value: fmtNum(dim.textHeight, 1, lang) }) }, { valor: 'custom', rotulo: t('ls_color_custom') }]}
            />
            {draft.textMm === undefined ? null : <NumField id="ls-th" value={draft.textMm} decimals={1} unit="mm" min={0.5} max={12} onCommit={(v) => set({ textMm: v })} />} {/* units-ok: altura do texto em mm de papel */}
          </FamilyRow>
          <FamilyRow label={t('dlt_fld_font')} htmlFor="ls-font">
            <Lista id="ls-font" ajustar value={draft.font ?? INHERIT} onChange={(v) => setOpt('font', v === INHERIT ? undefined : v)} opcoes={[{ valor: INHERIT, rotulo: t('ls_font_inherit') }, ...fontOptions(draft.font ?? dim.font).map((f) => ({ valor: f, rotulo: f }))]} />
          </FamilyRow>
          <FamilyRow label={t('dlt_fld_unit_measure')} htmlFor="ls-unit">
            <Lista id="ls-unit" ajustar value={draft.unit ?? INHERIT} onChange={(v) => setOpt('unit', v === INHERIT ? undefined : (v as LineStyle['unit']))} opcoes={UNIT_OPTIONS.map((o) => (o.value === 'project' ? { valor: INHERIT, rotulo: t('ls_inherit') } : { valor: String(o.value), rotulo: t(o.label) }))} />
          </FamilyRow>
          <FamilyRow label={t('dlt_fld_precision')} htmlFor="ls-prec">
            <Lista id="ls-prec" ajustar value={draft.precision === undefined ? INHERIT : String(draft.precision)} onChange={(v) => setOpt('precision', v === INHERIT ? undefined : (Number(v) as LineStyle['precision']))} opcoes={[{ valor: INHERIT, rotulo: t('ls_inherit') }, ...PRECISION_OPTIONS.map((o) => ({ valor: String(o.value), rotulo: t(o.label) }))]} />
          </FamilyRow>
          <FamilyRow label={t('dlt_fld_prefix')} htmlFor="ls-prefix">
            <TextField id="ls-prefix" value={draft.prefix ?? ''} onCommit={(v) => setOpt('prefix', v === '' ? undefined : v.slice(0, LINE_STYLE_TEXT_MAX))} />
          </FamilyRow>
          <FamilyRow label={t('dlt_fld_suffix')} htmlFor="ls-suffix">
            <TextField id="ls-suffix" value={draft.suffix ?? ''} onCommit={(v) => setOpt('suffix', v === '' ? undefined : v.slice(0, LINE_STYLE_TEXT_MAX))} />
          </FamilyRow>
          <FamilyRow label={t('ls_offset')} htmlFor="ls-offset">
            <NumField id="ls-offset" value={draft.textOffsetMm ?? LINE_LABEL_OFFSET_MM} decimals={1} unit="mm" min={0} max={20} onCommit={(v) => set({ textOffsetMm: v })} /> {/* units-ok: afastamento do texto em mm de papel */}
          </FamilyRow>
        </div>
        <div className="pen-ls-previa"><LineTypePreview type={draft} /></div>
      </div>
      <div className="km-row">
        <Botao variante="primary" disabled={problemas.length > 0} title={problemas[0]} onClick={aplicar}>{t('pen_adv_style_apply')}</Botao>
        <Botao onClick={duplicar}>{t('kit_duplicar')}</Botao>
        <Botao variante="danger" disabled={outros.length === 0} onClick={excluir}>{t('kit_excluir')}</Botao>
        {uso > 0 && outros.length > 0 ? (
          <>
            <span className="km-soft">{t('ls_reassign')}</span>
            <Lista id="ls-reassign" ariaLabel={t('ls_reassign')} value={alvo} onChange={setDestino} opcoes={outros.map((s) => ({ valor: s.id, rotulo: s.name }))} />
          </>
        ) : null}
      </div>
      {erro && <Aviso nivel="erro">{erro}</Aviso>}
    </Secao>
  );
}
