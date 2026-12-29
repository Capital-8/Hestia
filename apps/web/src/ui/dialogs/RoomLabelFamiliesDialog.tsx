import { useState, type ReactElement } from 'react';
import {
  defaultRoomLabelFamilyIdOf,
  roomLabelFamiliesOf,
  roomLabelFamilyIssue,
  ROOM_LABEL_TEXT_MM_MAX,
  ROOM_LABEL_TEXT_MM_MIN,
  type RoomLabelFamily,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Aviso, CampoNumero, Lista } from '../kit/index.ts';
import { FamilyCheck, FamilyRow, FamilyTypeDialog } from './familia/index.ts';

const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
const uid = (): string => `roomlab_${Math.random().toString(36).slice(2, 9)}`;

/**
 * "Famílias do rótulo de ambiente": estilos/tipos nomeados com altura da linha principal e da secundária em mm de papel.
 * Sem alturas, o corpo sai automático pela escala da vista; com alturas, vale o que foi escolhido.
 */
export function RoomLabelFamiliesDialog(): ReactElement {
  const { t } = useT();
  const p = useProject();
  const initialId = useUi.getState().dialogArg || defaultRoomLabelFamilyIdOf(p.settings);
  const [list, setList] = useState<RoomLabelFamily[]>(() => roomLabelFamiliesOf(p.settings).map((f) => ({ ...f })));
  const [selId, setSelId] = useState<string>(() => list.find((x) => x.id === initialId)?.id ?? list[0]!.id);
  const [padrao, setPadrao] = useState<string>(() => defaultRoomLabelFamilyIdOf(p.settings));
  const [erro, setErro] = useState<string | null>(null);
  const draft = list.find((x) => x.id === selId) ?? list[0]!;
  const patch = (k: Partial<RoomLabelFamily>): void => {
    setList((xs) => xs.map((x) => (x.id === draft.id ? { ...x, ...k } : x)));
    setErro(null);
  };
  const duplicate = (): void => {
    const next: RoomLabelFamily = { ...draft, id: uid(), name: `${draft.name} (2)` };
    setList((xs) => [...xs, next]);
    setSelId(next.id);
  };
  const del = (): void => {
    if (list.length <= 1) return;
    const next = list.filter((x) => x.id !== draft.id);
    setList(next);
    const nextId = next[0]!.id;
    setSelId(nextId);
    if (padrao === draft.id) setPadrao(nextId);
  };
  const apply = (): void => {
    for (const f of list) {
      const issue = roomLabelFamilyIssue(f, list.filter((o) => o.id !== f.id));
      if (issue) {
        setSelId(f.id);
        setErro(issue);
        return;
      }
    }
    const originais = roomLabelFamiliesOf(editor.project.settings);
    editor.store.transaction(t('d22_room_label_undo'), () => {
      for (const f of list) {
        const antes = originais.find((o) => o.id === f.id);
        if (!antes || JSON.stringify(antes) !== JSON.stringify(f)) editor.store.exec({ type: 'upsertRoomLabelFamily', family: f });
      }
      for (const antes of originais) if (!list.some((f) => f.id === antes.id)) editor.store.exec({ type: 'removeRoomLabelFamily', id: antes.id });
      if (padrao !== defaultRoomLabelFamilyIdOf(editor.project.settings) && list.some((f) => f.id === padrao)) editor.store.exec({ type: 'setDefaultRoomLabelFamily', id: padrao });
    });
    close();
  };
  return (
    <FamilyTypeDialog
      title={t('d22_room_label_family_title')}
      onClose={close}
      onSubmit={apply}
      size="mid"
      family={t('d22_room_label_family')}
      types={list}
      currentId={draft.id}
      onSelectType={(id) => { setSelId(id); setErro(null); }}
      onDuplicate={duplicate}
      name={{ id: 'rlf-name', value: draft.name, onCommit: (v) => patch({ name: v }) }}
      rodapeConfig={{
        onDelete: del,
        deleteDisabled: list.length <= 1,
        onApply: apply,
        onOk: () => { apply(); close(); },
      }}
    >
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      <FamilyRow label={t('d22_room_label_name_mm')} htmlFor="rlf-name-mm">
        {/* units-ok: altura do texto em mm de papel */}
        <CampoNumero
          id="rlf-name-mm"
          value={draft.nameMm ?? null}
          decimals={1}
          unit="mm" // units-ok: altura de texto em mm de papel
          min={ROOM_LABEL_TEXT_MM_MIN}
          max={ROOM_LABEL_TEXT_MM_MAX}
          placeholder={t('d22_room_label_auto')}
          onCommit={(v) => patch({ nameMm: v })}
          onClear={() => patch({ nameMm: undefined })}
        />
      </FamilyRow>
      <FamilyRow label={t('d22_room_label_info_mm')} htmlFor="rlf-info-mm">
        {/* units-ok: altura do texto em mm de papel */}
        <CampoNumero
          id="rlf-info-mm"
          value={draft.infoMm ?? null}
          decimals={1}
          unit="mm" // units-ok: altura de texto em mm de papel
          min={ROOM_LABEL_TEXT_MM_MIN}
          max={ROOM_LABEL_TEXT_MM_MAX}
          placeholder={t('d22_room_label_auto')}
          onCommit={(v) => patch({ infoMm: v })}
          onClear={() => patch({ infoMm: undefined })}
        />
      </FamilyRow>
      <div className="fam-hint">{t('d22_room_label_auto_hint')}</div>
      <FamilyRow label={t('d22_room_label_family')} htmlFor="rlf-font">
        <Lista
          id="rlf-font"
          value={draft.font ?? ''}
          onChange={(v) => patch({ font: v === '' ? undefined : v })}
          opcoes={[
            { valor: '', rotulo: t('d22_room_label_auto') },
            { valor: 'Arial Narrow, Arial, sans-serif', rotulo: 'Arial Narrow' },
            { valor: 'monospace', rotulo: 'Monospace' },
            { valor: 'serif', rotulo: 'Serif' },
          ]}
        />
      </FamilyRow>
      <FamilyRow label={t('d22_room_label_family')} htmlFor="rlf-padrao">
        <Lista
          id="rlf-padrao"
          value={padrao}
          onChange={setPadrao}
          opcoes={list.map((f) => ({ valor: f.id, rotulo: f.name }))}
        />
      </FamilyRow>
      <FamilyCheck id="rlf-bold" checked={draft.bold === true} onChange={(v) => patch({ bold: v || undefined })}>{t('pra_fld_bold')}</FamilyCheck>
      <FamilyCheck id="rlf-italic" checked={draft.italic === true} onChange={(v) => patch({ italic: v || undefined })}>{t('pra_fld_italic')}</FamilyCheck>
      <div className="fam-hint">{t('d22_room_label_family_hint')}</div>
    </FamilyTypeDialog>
  );
}
