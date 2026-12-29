import { useMemo, useState, type ReactElement } from 'react';
import { CURTAIN_PRESET_ID, PACOTE_FACHADA_MATERIAIS, curtainPresetType, formatQuantity, functionLabels, isCurtainType, newId, validarArmadura, wallThicknessOf, wallTypeUsage, type Id, type Layer, type WallType, type WrapMode } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { combinarMateriaisComPacote, garantirMateriaisDoPacoteNoStore } from '../../editor/garantirMateriaisPacote.ts';
import { useUi } from '../../editor/state.ts';
import { TextField } from '../fields.tsx';
import { Botao, Dica, Lista } from '../kit/index.ts';
import { FamilyCheck, FamilyHint, FamilyRow, FamilyTabs, FamilyTypeDialog } from './familia/index.ts';
import { FAMILY } from '../typeFamilies.ts';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';
import { TabelaCamadas } from '../camadas/TabelaCamadas.tsx';
import { MaterialsDialog } from './MaterialsDialog.tsx';
import { SectionPreview } from './SectionPreview.tsx';
import { StripsTab, stripError } from './StripsTab.tsx';
import { TypeParams } from './TypeParams.tsx';
import { useUnits } from '../useUnits.ts';
import { useT } from '../../editor/i18n.ts';
import { AbaCortina } from './CurtainTab.tsx';
import { AbaMontantes } from './MontantesTab.tsx';
import { SecaoArmadura, comArmadura } from '../SecaoArmadura.tsx';
import { ExcecaoDoElementoDialogo } from '../SecaoArmaduraElemento.tsx';

type Tab = 'estrutura' | 'faixas' | 'graficos' | 'identidade' | 'cortina' | 'montantes';

/** Amostra da cor do material (SVG: a cor vem dos dados, sem estilo inline). */
function Swatch({ cor }: { cor?: string }): ReactElement {
  return (
    <svg className="swatch" viewBox="0 0 14 14" aria-hidden="true">
      <rect width="14" height="14" rx="2" fill={cor ?? 'var(--fg-faint)'} />
    </svg>
  );
}

export function WallTypeDialog({ typeId, elementoId }: { typeId: string; elementoId?: Id | null }): ReactElement | null {
  const units = useUnits();
  const { t, lang } = useT();
  const fnLabels = functionLabels(lang);
  const WRAP_OPTIONS: Array<[WrapMode, string]> = [
    ['none', t('dlt_wrap_none')],
    ['both', t('dlt_wrap_both')],
    ['exterior', t('dlt_wrap_exterior')],
    ['interior', t('dlt_wrap_interior')],
  ];
  const p = useProject();
  const src = p.wallTypes[typeId];
  const [draft, setDraft] = useState<WallType | null>(src ? structuredClone(src) : null);
  const [tab, setTab] = useState<Tab>('estrutura');
  const [pick, setPick] = useState<number | null>(null);
  const [stripPick, setStripPick] = useState<number | null>(null);
  const [current, setCurrent] = useState(typeId);
  if (current !== typeId) {
    setCurrent(typeId);
    setDraft(p.wallTypes[typeId] ? structuredClone(p.wallTypes[typeId]!) : null);
  }
  const usage = useMemo(() => (draft ? wallTypeUsage(p, draft.id) : 0), [p, draft]);
  const materiaisDisponiveis = useMemo(() => combinarMateriaisComPacote(p.materials, lang), [p.materials, lang]);
  const opcoesFachada = (atual: string | undefined): Array<{ valor: string; rotulo: string }> => {
    const vistas = new Set<string>();
    const out: Array<{ valor: string; rotulo: string }> = [];
    if (atual && !PACOTE_FACHADA_MATERIAIS.includes(atual)) {
      vistas.add(atual);
      out.push({ valor: atual, rotulo: materiaisDisponiveis[atual]?.name ?? atual });
    }
    for (const id of PACOTE_FACHADA_MATERIAIS) {
      if (vistas.has(id)) continue;
      const m = materiaisDisponiveis[id];
      if (!m) continue;
      vistas.add(id);
      out.push({ valor: id, rotulo: m.name });
    }
    return out;
  };
  if (!draft) return null;
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const stripsInvalid = draft.strips.some((s) => stripError(s, lang) !== null);
  const armaduraError = validarArmadura(draft.armadura ?? [], 'armadura');
  const saveDisabled = stripsInvalid || armaduraError.length > 0;
  const saveTitle = stripsInvalid ? t('dlt_wall_fix_strips') : armaduraError[0];
  // Tipo cortina (decisão 0056): tem as abas Cortina e Montantes, e não tem camadas, faixas nem gráficos de camada.
  const curtainDraft = isCurtainType(draft) ? draft : null;
  const aba: Tab = curtainDraft
    ? (tab === 'identidade' || tab === 'montantes' ? tab : 'cortina')
    : (tab === 'cortina' || tab === 'montantes' ? 'estrutura' : tab);
  const setLayer = (i: number, patch: Partial<Layer>): void => setDraft({ ...draft, layers: draft.layers.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  /** Grava como o OK, mas o diálogo segue aberto com o rascunho. Erro de validação (cortina inválida) vai para a barra de status. */
  const gravar = (fechar: boolean): void => {
    if (saveDisabled) return;
    try {
      garantirMateriaisDoPacoteNoStore(editor.store, draft.layers.map((l) => l.materialId), lang);
      editor.store.exec({ type: 'upsertWallType', wallType: draft }, 'undo_edit_wall_type');
      if (fechar) close();
    } catch (e) {
      useUi.setState({ status: e instanceof Error ? e.message : { key: 'dlt_err_delete_generic' } });
    }
  };
  const apply = (): void => gravar(false);
  const ok = (): void => gravar(true);
  const duplicate = (): void => {
    const copy = { ...draft, id: newId('wt'), name: `${draft.name} ${t('dlt_duplicate_suffix')}` };
    editor.store.exec({ type: 'upsertWallType', wallType: copy }, 'dlo_cmd_duplicate');
    useUi.setState({ dialogArg: copy.id });
  };
  /** Cria um tipo cortina a partir da predefinição "vidraça de fachada" (decisão 0056, §4.5). */
  const duplicateAsCurtain = (): void => {
    const base = curtainPresetType(CURTAIN_PRESET_ID.vitrine, lang);
    if (!base) return;
    const novo: WallType = { ...base, id: newId('wt') };
    try {
      editor.store.exec({ type: 'upsertWallType', wallType: novo }, 'dlo_cmd_duplicate');
      useUi.setState({ dialogArg: novo.id });
    } catch (e) {
      useUi.setState({ status: e instanceof Error ? e.message : { key: 'dlt_err_delete_generic' } });
    }
  };
  const del = (): void => {
    try {
      editor.store.exec({ type: 'deleteWallType', id: draft.id });
      close();
    } catch (e) {
      useUi.setState({ status: e instanceof Error ? e.message : { key: 'dlt_err_delete_generic' } });
    }
  };
  return (
    <>
      <FamilyTypeDialog
        title={t('dlt_wall_title')}
        sub={t(usage === 1 ? 'dlt_wall_sub_one' : 'dlt_wall_sub_many', { n: usage })}
        onClose={close}
        family={curtainDraft ? t('pct_fam_curtain') : FAMILY.wall}
        types={Object.values(p.wallTypes)}
        currentId={draft.id}
        onDuplicate={duplicate}
        name={{ id: 'wt-name', value: draft.name, onCommit: (v) => setDraft({ ...draft, name: v }) }}
        rodapeConfig={{
          onDelete: del,
          deleteDisabled: usage > 0 || draft.id === p.defaults.wallTypeId,
          deleteTitle: usage > 0 ? t('dlt_wall_in_use') : t('dlt_tt_delete_type'),
          onApply: apply,
          onOk: ok,
          saveDisabled,
          saveTitle,
          afterDelete: curtainDraft ? undefined : <Botao onClick={duplicateAsCurtain}>{t('pct_dup_curtain')}</Botao>,
        }}
      >
        <ExcecaoDoElementoDialogo elementoId={elementoId} typeId={draft.id} idPrefix="wt-excecao" />
        <FamilyTabs
          tabs={
            curtainDraft
              ? [
                  { id: 'cortina', label: t('pct_tab_curtain') },
                  { id: 'montantes', label: t('pct_tab_mullions') },
                  { id: 'identidade', label: t('dlt_tab_identity') },
                ]
              : [
                  { id: 'estrutura', label: t('dlt_tab_structure') },
                  { id: 'faixas', label: t('dlt_tab_strips') },
                  { id: 'graficos', label: t('dlt_tab_graphics') },
                  { id: 'identidade', label: t('dlt_tab_identity') },
                ]
          }
          value={aba}
          onChange={setTab}
        />
        {aba === 'cortina' && curtainDraft?.curtain && (
          <AbaCortina curtain={curtainDraft.curtain} project={p} onChange={(curtain) => setDraft({ ...draft, curtain })} />
        )}
        {aba === 'montantes' && <AbaMontantes project={p} />}
        {aba === 'estrutura' && (
          <PreviaConfig
            minConfig={440}
            minPrevia={200}
            proporcao={1.7}
            config={
              <>
                <TabelaCamadas key={draft.id} tipo="wall" layers={draft.layers} materials={materiaisDisponiveis} onChange={(layers) => setDraft({ ...draft, layers })} onPickMaterial={setPick} idPrefix="wt-layer" faceTopo={t('dlt_face_exterior')} faceFundo={t('dlt_face_interior')} rotuloAdicionar={t('dlt_add_layer')}>
                <div className="total"><span>{t('dlt_total_thickness')}</span><strong>{formatQuantity(units, 'smallLength', wallThicknessOf(draft))}</strong></div>
                </TabelaCamadas>
                <div className="fam-gap" />
                {draft.layers.length > 0 && (
                  <FamilyRow label={t('dlt_wall_quick_ext')} htmlFor="wt-quick-ext">
                    <Lista
                      ajustar
                      id="wt-quick-ext"
                      value={draft.layers[0]!.materialId}
                      opcoes={opcoesFachada(draft.layers[0]?.materialId)}
                      onChange={(v) => setLayer(0, { materialId: v })}
                    />
                  </FamilyRow>
                )}
                {draft.layers.length > 1 && (
                  <FamilyRow label={t('dlt_wall_quick_int')} htmlFor="wt-quick-int">
                    <Lista
                      ajustar
                      id="wt-quick-int"
                      value={draft.layers[draft.layers.length - 1]!.materialId}
                      opcoes={opcoesFachada(draft.layers[draft.layers.length - 1]?.materialId)}
                      onChange={(v) => setLayer(draft.layers.length - 1, { materialId: v })}
                    />
                  </FamilyRow>
                )}
                <FamilyRow label={t('dlt_wrap_inserts')} htmlFor="wt-wrap-ins" title={t('dlt_tt_wrap_inserts')}>
                  <Lista
                    ajustar
                    id="wt-wrap-ins"
                    value={draft.wrapInserts}
                    opcoes={WRAP_OPTIONS.map(([k, l]) => ({ valor: k, rotulo: l }))}
                    onChange={(v) => setDraft({ ...draft, wrapInserts: v as WrapMode })}
                  />
                </FamilyRow>
                <FamilyRow label={t('dlt_wrap_ends')} htmlFor="wt-wrap-end" title={t('dlt_tt_wrap_ends')}>
                  <Lista
                    ajustar
                    id="wt-wrap-end"
                    value={draft.wrapEnds}
                    opcoes={WRAP_OPTIONS.map(([k, l]) => ({ valor: k, rotulo: l }))}
                    onChange={(v) => setDraft({ ...draft, wrapEnds: v as WrapMode })}
                  />
                </FamilyRow>
                <FamilyCheck id="wt-estrutural" checked={draft.estrutural === true} onChange={(v) => setDraft({ ...draft, estrutural: v })}>
                  {t('arm_estrutural')}
                </FamilyCheck>
                {draft.estrutural === true ? (
                  <SecaoArmadura
                    tipo="wall"
                    regras={draft.armadura ?? []}
                    onChange={(regras) => setDraft((d) => (d ? comArmadura(d, regras) : d))}
                    idPrefix="wt-arm"
                    geometria={{ thicknessM: wallThicknessOf(draft) }}
                  />
                ) : (
                  <FamilyHint>{t('arm_estrutural_dica')}</FamilyHint>
                )}
              </>
            }
            previa={
              <>
                <SectionPreview type={draft} materials={materiaisDisponiveis} />
                <Dica>
                  {t('dlt_wall_core_help')}
                </Dica>
              </>
            }
          />
        )}
        {aba === 'faixas' && (
          <StripsTab strips={draft.strips} materials={p.materials} onChange={(strips) => setDraft({ ...draft, strips })} onPickMaterial={setStripPick} />
        )}
        {aba === 'graficos' && (
          <div>
            <Dica>{t('dlt_wall_graphics_help')}</Dica>
            <table className="layers">
              <thead><tr><th>{t('dlt_col_layer')}</th><th>{t('dlt_col_material')}</th><th>{t('dlt_col_hatch')}</th></tr></thead>
              <tbody>
                {draft.layers.map((l, i) => {
                  const m = p.materials[l.materialId];
                  return (
                    <tr key={i}>
                      <td>{fnLabels[l.function]}</td>
                      <td><Swatch cor={m?.color} /> {m?.name}</td>
                      <td>{m?.hatch}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p><button className="chiplink" onClick={() => setPick(0)}>{t('dlt_open_material_browser')}</button></p>
          </div>
        )}
        {aba === 'identidade' && (
          <>
            <FamilyRow label={t('dlt_col_code')} htmlFor="wt-code"><TextField id="wt-code" value={draft.code} onCommit={(v) => setDraft({ ...draft, code: v })} /></FamilyRow>
            <FamilyRow label={t('stt_f_description')} htmlFor="wt-desc"><TextField id="wt-desc" value={draft.description} onCommit={(v) => setDraft({ ...draft, description: v })} /></FamilyRow>
            <TypeParams type={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} />
          </>
        )}
      </FamilyTypeDialog>
      {pick !== null && (
        <MaterialsDialog
          pickFor={draft.layers[pick]?.materialId ?? null}
          onPick={(id) => {
            if (tab === 'estrutura') setLayer(pick, { materialId: id });
            setPick(null);
          }}
          onClose={() => setPick(null)}
        />
      )}
      {stripPick !== null && (
        <MaterialsDialog
          pickFor={draft.strips[stripPick]?.materialId ?? null}
          onPick={(id) => {
            setDraft({ ...draft, strips: draft.strips.map((s, k) => (k === stripPick ? { ...s, materialId: id } : s)) });
            setStripPick(null);
          }}
          onClose={() => setStripPick(null)}
        />
      )}
    </>
  );
}
