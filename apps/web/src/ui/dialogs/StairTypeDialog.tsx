import { useEffect, useRef, useState, type ReactElement } from 'react';
import { DEFAULT_STAIR_CALC_RULE, stairTypeUsage, type Id, type StairRunStyle, type StairType } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { keptStairType } from '../../editor/stairActions.ts';
import { saveStairType, stairTypeDeleteBlock, tryDeleteStairType } from '../../editor/stairTypeActions.ts';
import { dictOf, useI18n } from '../../editor/i18n.ts';
import { safeGet, safeSet } from '../../editor/storage.ts';
import { Dialog } from './Dialog.tsx';
import { Aviso, Botao, Rodape } from '../kit/index.ts';
import { FamilyHint, FamilyTypeDialog, FamilySection } from './familia/index.ts';
import { FAMILY } from '../typeFamilies.ts';
import { StairSectionPreview } from './StairSectionPreview.tsx';
import { StairCalculatorPanel } from './StairCalculatorPanel.tsx';
import { StairBlondelCard } from './StairBlondelCard.tsx';
import { StairTypeSections, stairIssueText } from './StairTypeSections.tsx';
import { computeStairCalc } from './stairTypeCalc.ts';
import { duplicateDraft, finalizeForSave, hasUnsavedChanges, preserveOnStyleChange, validateStairType } from './stairTypeForm.ts';
import { CamposNegativa } from './CamposNegativa.tsx';
import { ExcecaoNegativaDoElemento } from './ExcecaoNegativa.tsx';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';

const CALC_H_KEY = 'hestia.stt.calcH';

const fill = (s: string, params: Record<string, string>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => params[k] ?? '');

/** Completa tipos antigos com a regra padrão (a migração pode não ter passado por todos os campos). */
function normalize(t: StairType): StairType {
  return {
    ...t,
    calcRiserFactor: t.calcRiserFactor ?? DEFAULT_STAIR_CALC_RULE.calcRiserFactor,
    calcTreadFactor: t.calcTreadFactor ?? DEFAULT_STAIR_CALC_RULE.calcTreadFactor,
    calcTarget: t.calcTarget ?? DEFAULT_STAIR_CALC_RULE.calcTarget,
    calcMin: t.calcMin ?? DEFAULT_STAIR_CALC_RULE.calcMin,
    calcMax: t.calcMax ?? DEFAULT_STAIR_CALC_RULE.calcMax,
    maxTread: t.maxTread ?? DEFAULT_STAIR_CALC_RULE.maxTread,
    treadOverlap: t.treadOverlap ?? 0,
  };
}

function initialHeight(): number {
  const raw = safeGet(CALC_H_KEY);
  const n = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 300;
}

/** Foca o primeiro campo da seção (abre a seção de identificação, que começa fechada). */
function focusSection(n: number): void {
  const box = document.getElementById(`stt-sec-${n}`);
  const details = box instanceof HTMLDetailsElement ? box : box?.closest('details');
  if (details) details.open = true;
  const el = box?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])');
  el?.focus();
}

/** Só grava o valor digitado no NumField ao sair do campo: desfoca e executa a ação no próximo passo. */
function runAction(action: () => void): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement) active.blur();
  window.setTimeout(action, 0);
}

/**
 * Modal do tipo de escada: nome no topo, seções 1 a 5 à esquerda e calculadora + prévia à direita. Os atalhos são
 * tratados em captura porque o NumField para a propagação do keydown (Ctrl+Enter no Dialog; Ctrl+S e Alt+1..5 aqui).
 */
export function StairTypeDialog({ typeId, elementoId }: { typeId: string; elementoId?: Id | null }): ReactElement | null {
  const p = useProject();
  const selection = useUi((s) => s.selection);
  const lang = useI18n((s) => s.lang);
  const t = dictOf(lang);
  const src = p.stairTypes[typeId];
  const base = src ? normalize(structuredClone(src)) : null;
  const [draft, setDraftState] = useState<StairType | null>(() => (src ? normalize(structuredClone(src)) : null));
  const draftRef = useRef<StairType | null>(draft);
  const [current, setCurrent] = useState(typeId);
  const styleStore = useRef<Partial<StairType>>({});
  const [calcHeight, setCalcHeightState] = useState<number>(initialHeight);
  const [saveError, setSaveError] = useState<string | null>(null);
  draftRef.current = draft;
  if (current !== typeId) {
    setCurrent(typeId);
    setSaveError(null);
    const next = p.stairTypes[typeId] ? normalize(structuredClone(p.stairTypes[typeId]!)) : null;
    draftRef.current = next;
    styleStore.current = {};
    setDraftState(next);
  }

  const set = (patch: Partial<StairType>): void => {
    const cur = draftRef.current;
    if (!cur) return;
    const next = { ...cur, ...patch };
    draftRef.current = next;
    setDraftState(next);
  };
  const changeStyle = (style: StairRunStyle): void => {
    const cur = draftRef.current;
    if (!cur) return;
    const next = preserveOnStyleChange(cur, style, styleStore);
    draftRef.current = next;
    setDraftState(next);
  };
  const setCalcHeight = (v: number): void => {
    setCalcHeightState(v);
    safeSet(CALC_H_KEY, String(v));
  };

  const materialIds = Object.keys(p.materials);
  const issues = draft ? validateStairType(draft, materialIds) : [];
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const canSave = errors.length === 0;
  const usage = draft ? stairTypeUsage(p, draft.id) : 0;
  const dirty = hasUnsavedChanges(draft, base);
  const impact = Boolean(
    draft && base && usage > 0 &&
    (['maxRiser', 'minRiser', 'minTread', 'calcRiserFactor', 'calcTreadFactor'] as const).some((f) => draft[f] !== base[f]),
  );
  const calc = draft ? computeStairCalc(draft, calcHeight / 100) : null;
  const nameIssue = issues.find((i) => i.field === 'name' && i.severity === 'error') ?? issues.find((i) => i.field === 'name');
  const nameMsg = nameIssue ? stairIssueText(nameIssue, t) : undefined;

  const closeNow = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const requestClose = (): void => {
    if (dirty && !window.confirm(t.stt_discard)) return;
    closeNow();
  };
  const persist = (): boolean => {
    const cur = draftRef.current;
    if (!cur) return false;
    if (validateStairType(cur, materialIds).some((i) => i.severity === 'error')) return false;
    const saved = finalizeForSave(cur);
    const r = saveStairType(editor.store, saved);
    if (!r.ok) {
      // O modelo recusou (regras mais estritas que as do modal): o diálogo continua aberto com o rascunho.
      setSaveError(fill(t.dlt_stair_err_save, { error: r.error }));
      return false;
    }
    setSaveError(null);
    draftRef.current = saved;
    setDraftState(saved);
    return true;
  };
  const apply = (): void => {
    persist();
  };
  const ok = (): void => {
    if (persist()) closeNow();
  };
  const okRef = useRef(ok);
  const applyRef = useRef(apply);
  okRef.current = ok;
  applyRef.current = apply;

  useEffect(() => {
    const h = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        e.stopPropagation();
        runAction(() => applyRef.current());
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        focusSection(Number(e.key));
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);

  const duplicate = (): void => {
    const cur = draftRef.current;
    if (!cur) return;
    // Parte do rascunho atual (com as alterações não salvas), não do tipo salvo.
    if (validateStairType(cur, materialIds).some((i) => i.severity === 'error')) {
      useUi.setState({ status: { key: 'dlt_stair_err_fix_duplicate' } });
      return;
    }
    const copy = duplicateDraft(finalizeForSave(cur), undefined, lang);
    editor.store.exec({ type: 'upsertStairType', stairType: copy }, 'edc_undo_duplicate_stair');
    useUi.setState({ dialogArg: copy.id });
  };
  const selectType = (id: string): void => {
    if (id === typeId) return;
    if (dirty && !window.confirm(t.stt_discard)) return;
    useUi.setState({ dialogArg: id });
  };
  const del = (): void => {
    if (!draftRef.current) return;
    const r = tryDeleteStairType(editor.store, draftRef.current.id);
    if (!r.ok) {
      useUi.setState({ status: { key: 'dlt_err_delete_with_reason', args: { error: r.error } } });
      return;
    }
    const ui = useUi.getState();
    if (ui.options.stair?.typeId === draftRef.current.id) {
      useUi.setState({ options: { ...ui.options, stair: { ...ui.options.stair, typeId: keptStairType(editor.project, undefined) } } });
    }
    closeNow();
  };

  if (!draft) {
    return (
      <Dialog title={t.stt_title} onClose={closeNow} size="mid" footer={<Rodape onFechar={closeNow} />}>
        <FamilyHint>{t.stt_missing}</FamilyHint>
      </Dialog>
    );
  }

  const blocked = stairTypeDeleteBlock(p, draft.id);
  const target = selection.map((id) => p.elements[id]).find((e) => e?.kind === 'stair');
  const goProps = (): void => {
    if (!target) return;
    if (dirty && !window.confirm(t.stt_discard)) return;
    useUi.setState({ selection: [target.id], dialog: null, dialogArg: null });
  };
  const focusFirstError = (): void => {
    const field = errors[0]?.field;
    if (!field) return;
    const el = document.getElementById(`stt-${field}`);
    if (el instanceof HTMLElement) {
      const details = el.closest('details');
      if (details) details.open = true;
      el.focus();
    }
  };
  const errorWord = errors.length === 1 ? t.stt_err_word_one : t.stt_err_word_many;
  const warnWord = warnings.length === 1 ? t.stt_warn_word_one : t.stt_warn_word_many;
  const count = `${errors.length} ${errorWord}, ${warnings.length} ${warnWord}`;
  const sub = fill(usage === 1 ? t.stt_sub_one : t.stt_sub_many, { n: String(usage) });
  const disabledReason = errors.length > 0 ? stairIssueText(errors[0]!, t) : undefined;

  return (
    <FamilyTypeDialog
      title={t.stt_title}
      sub={sub}
      onClose={requestClose}
      onSubmit={() => runAction(() => okRef.current())}
      size="fam"
      family={FAMILY.stair}
      types={Object.values(p.stairTypes)}
      currentId={draft.id}
      onDuplicate={duplicate}
      onSelectType={selectType}
      name={{ id: 'stt-name', value: draft.name, onCommit: (v) => set({ name: v }), error: nameMsg, autofocus: true }}
      rodapeConfig={{
        onDelete: del,
        deleteDisabled: blocked !== null,
        deleteTitle: blocked ?? t.stt_delete_type_tip,
        afterDelete: blocked ? <span className="stt-ref">{fill(t.stt_delete_blocked, { reason: blocked })}</span> : null,
        beforeCancel: (
          <>
            {errors.length > 0 ? (
              <Botao variante="small" onClick={focusFirstError} title={disabledReason}>{count}</Botao>
            ) : (
              <span className="stt-ref">{count}</span>
            )}
            {disabledReason ? <span className="stt-ref fam-ellipsis">{disabledReason}</span> : null}
          </>
        ),
        onApply: apply,
        onOk: ok,
        saveDisabled: !canSave,
        saveTitle: disabledReason,
        end: <span className="stt-ref">{t.stt_kbd_hint}</span>,
      }}
    >
      {saveError ? <Aviso nivel="erro">{saveError}</Aviso> : null}
      {impact ? <FamilyHint warn role="status">{fill(t.stt_impact, { n: String(usage) })}</FamilyHint> : null}
      <ExcecaoNegativaDoElemento elementoId={elementoId} typeId={draft.id} />
      <PreviaConfig
        minConfig={360}
        minPrevia={280}
        proporcao={1.4}
        config={
          <div className="stt-main">
            <StairTypeSections
              draft={draft}
              set={set}
              onStyle={changeStyle}
              materials={p.materials}
              issues={issues}
              canGoProps={Boolean(target)}
              onGoProps={goProps}
            />
          </div>
        }
        previa={
          <div className="stt-side">
            <div>
              <FamilyHint tone="title">{t.stt_preview_title}</FamilyHint>
              <StairSectionPreview
                type={draft}
                riser={calc?.valid ? calc.riser : undefined}
                tread={calc?.valid ? calc.tread : undefined}
              />
            </div>
            <StairCalculatorPanel type={draft} heightCm={calcHeight} onHeight={setCalcHeight} />
            <StairBlondelCard type={draft} heightCm={calcHeight} />
          </div>
        }
      />
      {/* Na largura toda: na coluna estreita os rótulos sairiam cortados. */}
      <FamilySection id="stt-sec-negativa" title={t.det031_neg_titulo} defaultOpen={draft.armaduraApoioSuperior !== undefined}>
        <CamposNegativa idPrefix="stt-neg" value={draft.armaduraApoioSuperior} onChange={(v) => set({ armaduraApoioSuperior: v.saida || v.chegada ? v : undefined })} />
      </FamilySection>
    </FamilyTypeDialog>
  );
}
