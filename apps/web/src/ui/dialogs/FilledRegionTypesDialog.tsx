import { useState, type ReactElement } from 'react';
import {
  FILLED_REGION_BACKGROUND_DEFAULT_COLOR,
  FILLED_REGION_HATCHES,
  FILLED_REGION_LABEL_MODES,
  LINE_STYLE_AUTO_COLOR,
  LINE_STYLE_PICKER_DEFAULT,
  filledRegionTypeIssues,
  filledRegionTypeUsage,
  filledRegionTypesOf,
  type FilledRegionLabelMode,
  type FilledRegionType,
  type HatchKind,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { deleteFilledRegionType, nextFilledRegionTypeId, saveFilledRegionType } from '../../editor/filledRegionActions.ts';
import { useUi } from '../../editor/state.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { NumField } from '../fields.tsx';
import { Aviso, Lista } from '../kit/index.ts';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';
import { lineStyleChoices } from '../LineStyleFields.tsx';
import { FamilyRow, FamilySection, FamilyTypeDialog } from './familia/index.ts';
import { RegionTypePreview } from './RegionTypePreview.tsx';

/** Nome de cada padrão na lista: os 21 do editor de materiais e os 5 próprios da região. */
const HATCH_KEY: Record<HatchKind, keyof Dict> = {
  none: 'dlt_hatch_none', solid: 'dlt_hatch_solid', diagonal: 'dlt_hatch_diagonal', cross: 'dlt_hatch_cross', dots: 'dlt_hatch_dots',
  gesso: 'dlt_hatch_gypsum', brick: 'dlt_hatch_brick', concrete: 'dlt_hatch_concrete', timber: 'dlt_hatch_timber', insulation: 'dlt_hatch_insulation',
  earth: 'dlt_hatch_earth', cmu: 'dlt_hatch_cmu', exposedBrick: 'dlt_hatch_exposedBrick', rcConcrete: 'dlt_hatch_rcConcrete', stone: 'dlt_hatch_stone',
  gravel: 'dlt_hatch_gravel', sand: 'dlt_hatch_sand', eps: 'dlt_hatch_eps', woolZigzag: 'dlt_hatch_woolZigzag', gypsum: 'dlt_hatch_gypsum',
  timberEnd: 'dlt_hatch_timberEnd', steel: 'dlt_hatch_steel',
  horizontal: 'frd_h_horizontal', vertical: 'frd_h_vertical', fill: 'frd_h_fill', grass: 'frd_h_grass', glass: 'frd_h_glass',
  aluminum: 'dlt_hatch_aluminum', water: 'dlt_hatch_water', tileGrid: 'dlt_hatch_tileGrid', planks: 'dlt_hatch_planks',
};
const LABEL_KEY: Record<FilledRegionLabelMode, keyof Dict> = { none: 'frd_label_none', name: 'frd_label_name', area: 'frd_label_area', both: 'frd_label_both' };
const AUTO = 'auto';
const CUSTOM = 'custom';
const NO_BORDER = 'none';
const BG_TRANSPARENT = 'transparent';
const BG_PAPER = 'paper';
const BG_COLOR = 'color';

/**
 * Família "Região preenchida" (Revit: Filled Region Types): o tipo guarda a hachura (padrão, cor, espaçamento e espessura
 * em mm no papel, ângulo), o fundo (transparente, cor do papel ou cor, com opacidade), o contorno (estilo de linha do
 * projeto ou nenhum) e o rótulo. Mesmo diálogo de tipo das outras famílias: Duplicar/Renomear, prévia ao vivo, Excluir |
 * Cancelar, Aplicar, OK. Editar o tipo atualiza todas as regiões dele; excluir um tipo em uso passa as regiões ao tipo
 * escolhido ao lado do botão; o último tipo não se exclui.
 */
export function FilledRegionTypesDialog(): ReactElement | null {
  const p = useProject();
  const { t, lang } = useT();
  const arg = useUi((s) => s.dialogArg);
  const tipos = filledRegionTypesOf(p, lang);
  const typeId = tipos.some((x) => x.id === arg) ? arg! : tipos[0]!.id;
  const src = tipos.find((x) => x.id === typeId)!;
  const [draft, setDraft] = useState<FilledRegionType>(() => ({ ...src }));
  const [current, setCurrent] = useState(typeId);
  const [destino, setDestino] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  if (current !== typeId) {
    setCurrent(typeId);
    setDraft({ ...src });
    setDestino(null);
    setErro(null);
  }

  const uso = filledRegionTypeUsage(p)[draft.id] ?? 0;
  const outros = tipos.filter((x) => x.id !== draft.id);
  const alvo = destino && outros.some((x) => x.id === destino) ? destino : (outros[0]?.id ?? '');
  const problemas = filledRegionTypeIssues(draft, lang);
  const estilos = lineStyleChoices(p, lang);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const set = (patch: Partial<FilledRegionType>): void => { setDraft({ ...draft, ...patch }); setErro(null); };

  const apply = (): boolean => {
    if (problemas.length) { setErro(problemas.join(' ')); return false; }
    const r = saveFilledRegionType(editor.store, draft);
    setErro(r.error);
    return r.ok;
  };
  const duplicate = (): void => {
    const id = nextFilledRegionTypeId(editor.store);
    const r = saveFilledRegionType(editor.store, { ...draft, id, name: `${draft.name} (${t('frd_copy_suffix')})` });
    setErro(r.error);
    if (r.ok) useUi.setState({ dialogArg: id });
  };
  const del = (): void => {
    const r = deleteFilledRegionType(editor.store, draft.id, uso > 0 ? alvo : undefined);
    if (!r.ok) { setErro(r.error); return; }
    const ui = useUi.getState();
    if (ui.options.regionTypeId === draft.id) useUi.setState({ options: { ...ui.options, regionTypeId: alvo || undefined } });
    useUi.setState({ dialogArg: alvo || null });
  };

  const bgMode = draft.background === null ? BG_TRANSPARENT : draft.background === 'paper' ? BG_PAPER : BG_COLOR;
  const hatchHasSpacing = draft.hatch !== 'none' && draft.hatch !== 'solid';

  return (
    <FamilyTypeDialog
      title={t('frd_title')}
      sub={t('frd_usage', { n: String(uso) })}
      onClose={close}
      onSubmit={() => { if (apply()) close(); }}
      size="wide"
      family={t('frd_family')}
      types={tipos}
      currentId={draft.id}
      onDuplicate={duplicate}
      name={{ id: 'frd-name', value: draft.name, onCommit: (v) => set({ name: v }) }}
      rodapeConfig={{
        onDelete: del,
        deleteDisabled: outros.length === 0,
        afterDelete: uso > 0 && outros.length > 0 ? (
          <>
            <span className="soft">{t('frd_reassign')}</span>
            <Lista id="frd-reassign" ariaLabel={t('frd_reassign')} value={alvo} onChange={setDestino} opcoes={outros.map((x) => ({ valor: x.id, rotulo: x.name }))} />
          </>
        ) : null,
        onApply: () => { apply(); },
        onOk: () => { if (apply()) close(); },
        saveDisabled: problemas.length > 0,
        saveTitle: problemas[0],
      }}
    >
      <PreviaConfig
        minConfig={300}
        minPrevia={220}
        proporcao={2.2}
        config={
          <>
            <FamilySection title={t('frd_sec_hatch')} collapsible={false}>
              <FamilyRow label={t('frd_hatch_pattern')} htmlFor="frd-pattern">
                <Lista id="frd-pattern" ajustar value={draft.hatch} onChange={(v) => set({ hatch: v as HatchKind })} opcoes={FILLED_REGION_HATCHES.map((k) => ({ valor: k, rotulo: t(HATCH_KEY[k]) }))} />
              </FamilyRow>
              <FamilyRow label={t('frd_hatch_color')} htmlFor="frd-hatch-color-mode">
                <Lista
                  id="frd-hatch-color-mode"
                  ajustar
                  value={draft.hatchColor === LINE_STYLE_AUTO_COLOR ? AUTO : CUSTOM}
                  onChange={(v) => set({ hatchColor: v === AUTO ? LINE_STYLE_AUTO_COLOR : LINE_STYLE_PICKER_DEFAULT })}
                  opcoes={[{ valor: AUTO, rotulo: t('frd_color_auto') }, { valor: CUSTOM, rotulo: t('frd_color_custom') }]}
                />
                {draft.hatchColor === LINE_STYLE_AUTO_COLOR ? null : (
                  <input id="frd-hatch-color" className="input" type="color" aria-label={t('frd_a11y_color')} value={draft.hatchColor} onChange={(e) => set({ hatchColor: e.target.value })} />
                )}
              </FamilyRow>
              {hatchHasSpacing && (
                <>
                  <FamilyRow label={t('frd_hatch_spacing')} htmlFor="frd-spacing">
                    <NumField id="frd-spacing" value={draft.hatchSpacingMm} decimals={1} unit="mm" min={0.2} max={50} onCommit={(v) => set({ hatchSpacingMm: v })} /> {/* units-ok: espaçamento em mm de papel */}
                  </FamilyRow>
                  <FamilyRow label={t('frd_hatch_angle')} htmlFor="frd-angle">
                    <NumField id="frd-angle" value={draft.hatchAngleDeg} decimals={0} min={-360} max={360} onCommit={(v) => set({ hatchAngleDeg: v })} /> {/* units-ok: ângulo do padrão em graus */}
                  </FamilyRow>
                  <FamilyRow label={t('frd_hatch_line')} htmlFor="frd-line">
                    <NumField id="frd-line" value={draft.hatchLineMm} decimals={2} unit="mm" min={0.05} max={2} onCommit={(v) => set({ hatchLineMm: v })} /> {/* units-ok: espessura da linha em mm de papel */}
                  </FamilyRow>
                </>
              )}
            </FamilySection>
            <FamilySection title={t('frd_sec_background')} collapsible={false}>
              <FamilyRow label={t('frd_bg_mode')} htmlFor="frd-bg-mode">
                <Lista
                  id="frd-bg-mode"
                  ajustar
                  value={bgMode}
                  onChange={(v) => set({ background: v === BG_TRANSPARENT ? null : v === BG_PAPER ? 'paper' : (typeof draft.background === 'string' && draft.background !== 'paper' ? draft.background : FILLED_REGION_BACKGROUND_DEFAULT_COLOR) })}
                  opcoes={[{ valor: BG_TRANSPARENT, rotulo: t('frd_bg_transparent') }, { valor: BG_PAPER, rotulo: t('frd_bg_paper') }, { valor: BG_COLOR, rotulo: t('frd_bg_color') }]}
                />
                {bgMode === BG_COLOR ? (
                  <input id="frd-bg-color" className="input" type="color" aria-label={t('frd_bg_color')} value={draft.background as string} onChange={(e) => set({ background: e.target.value })} />
                ) : null}
              </FamilyRow>
              <FamilyRow label={t('frd_bg_opacity')} htmlFor="frd-opacity">
                <NumField id="frd-opacity" value={Math.round(draft.backgroundOpacity * 100)} decimals={0} suffix="%" min={0} max={100} onCommit={(v) => set({ backgroundOpacity: Math.min(1, Math.max(0, v / 100)) })} /> {/* units-ok: opacidade em porcentagem */}
              </FamilyRow>
            </FamilySection>
            <FamilySection title={t('frd_sec_border')} collapsible={false}>
              <FamilyRow label={t('frd_border_style')} htmlFor="frd-border">
                <Lista
                  id="frd-border"
                  ajustar
                  value={draft.borderStyleId ?? NO_BORDER}
                  onChange={(v) => set({ borderStyleId: v === NO_BORDER ? null : v })}
                  opcoes={[{ valor: NO_BORDER, rotulo: t('frd_border_none') }, ...estilos.map((s) => ({ valor: s.id, rotulo: s.name }))]}
                />
              </FamilyRow>
            </FamilySection>
            <FamilySection title={t('frd_sec_label')} collapsible={false}>
              <FamilyRow label={t('frd_label_mode')} htmlFor="frd-label">
                <Lista id="frd-label" ajustar value={draft.labelMode} onChange={(v) => set({ labelMode: v as FilledRegionLabelMode })} opcoes={FILLED_REGION_LABEL_MODES.map((m) => ({ valor: m, rotulo: t(LABEL_KEY[m]) }))} />
              </FamilyRow>
              {draft.labelMode !== 'none' && (
                <FamilyRow label={t('frd_label_height')} htmlFor="frd-label-h">
                  <NumField id="frd-label-h" value={draft.labelHeightMm} decimals={1} unit="mm" min={0.5} max={20} onCommit={(v) => set({ labelHeightMm: v })} /> {/* units-ok: altura do texto em mm de papel */}
                </FamilyRow>
              )}
            </FamilySection>
            {erro && <Aviso nivel="erro">{erro}</Aviso>}
          </>
        }
        previa={<RegionTypePreview type={draft} />}
      />
    </FamilyTypeDialog>
  );
}
