import { useState, type ReactElement } from 'react';
import { customFieldKey, type ProjectStampField, type StampFieldKey } from '@hestia/model';
import { stampFieldChoice, stampFieldKeysFor } from '../../editor/stampFieldNames.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { PALETTE_MIME, dragged, type PaletteItem } from '../../editor/stampFieldDrop.ts';
import { CampoTexto, Dica, Vazio } from '../kit/index.ts';

const GROUPS: readonly { title: keyof Dict; keys: readonly StampFieldKey[] }[] = [
  { title: 'selo_group_work', keys: ['project', 'client', 'address', 'builtArea', 'status', 'analysisStatus', 'preventiveTitle', 'free'] },
  { title: 'selo_group_people', keys: ['author', 'responsible', 'responsibleRegistration', 'responsible2', 'responsible2Registration'] },
  { title: 'se31_group_sheet', keys: ['sheetName', 'sheetNumber', 'sheetOf', 'scale', 'discipline', 'date', 'revision'] },
  { title: 'selo_group_office', keys: ['office', 'officeContact'] },
];
const SPECIALS = ['logo', 'signature', 'revisions'] as const;
/** Com mais itens que isto a lista ganha a busca. */
const SEARCH_FROM = 15;

const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

interface Entry {
  key: string;
  label: string;
  item: PaletteItem;
}

/** Lista de campos agrupada: arraste até uma célula ou clique com a célula selecionada. */
export function StampFieldPalette({ fields, onPick }: { fields: readonly ProjectStampField[]; onPick: (item: PaletteItem) => void }): ReactElement {
  const { t, lang } = useT();
  const [search, setSearch] = useState('');
  const groups: { title: string; entries: Entry[] }[] = [
    ...GROUPS.map((g) => ({ title: t(g.title), entries: g.keys.map((k): Entry => ({ key: k, label: stampFieldChoice(k, lang), item: { field: k } })) })),
    { title: t('se31_group_custom'), entries: fields.map((f): Entry => ({ key: customFieldKey(f.id), label: f.name, item: { field: customFieldKey(f.id) } })) },
    { title: t('se31_group_special'), entries: SPECIALS.map((s): Entry => ({ key: s, label: t(`se31_special_${s}` as const), item: { special: s } })) },
  ];
  const total = stampFieldKeysFor().length + fields.length + SPECIALS.length;
  const q = plain(search.trim());
  const shown = groups.map((g) => ({ ...g, entries: q ? g.entries.filter((e) => plain(e.label).includes(q)) : g.entries })).filter((g) => g.entries.length > 0);

  return (
    <div className="pr29-palette">
      <Dica>{t('se31_fields_hint')}</Dica>
      {total > SEARCH_FROM ? <CampoTexto id="se-search" ariaLabel={t('se31_search')} placeholder={t('se31_search')} value={search} onChange={setSearch} onCommit={setSearch} /> : null}
      {shown.map((g) => (
        <div key={g.title} role="group" aria-label={g.title}>
          <h4>{g.title}</h4>
          <div className="pr29-chips">
            {g.entries.map((e) => (
              <button
                key={e.key}
                type="button"
                className="pr29-chip"
                data-field={e.key}
                draggable
                onDragStart={(ev) => { dragged.item = e.item; ev.dataTransfer.setData(PALETTE_MIME, JSON.stringify(e.item)); ev.dataTransfer.effectAllowed = 'copy'; }}
                onDragEnd={() => { dragged.item = null; }}
                onClick={() => onPick(e.item)}
              >
                {e.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      {shown.length === 0 ? <Vazio>{t('se31_search')}: 0</Vazio> : null}
    </div>
  );
}
