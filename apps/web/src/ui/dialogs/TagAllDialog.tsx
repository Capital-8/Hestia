import { useMemo, useState, type ReactElement } from 'react';
import { defaultTagFamilyIdOf, MEP_TAG_CATEGORIES, tagFamiliesOf, type Id, type Lang } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useI18n } from '../../editor/i18n.ts';
import { tagAllNotTagged, untaggedCountsByCategory } from '../../editor/tagActions.ts';
import { useUi } from '../../editor/state.ts';
import { Alternar, Lista, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import './kitMigrados.css';

interface CategorySpec {
  kind: string;
  pt: string;
  en: string;
  /** Categorias MEP: nome nos sete idiomas (as de arquitetura seguem em pt/en, como as demais listas da janela). */
  labels?: Record<Lang, string>;
}

const ARQUITETURA: readonly CategorySpec[] = [
  { kind: 'door', pt: 'Portas', en: 'Doors' },
  { kind: 'window', pt: 'Janelas', en: 'Windows' },
  { kind: 'wall', pt: 'Paredes', en: 'Walls' },
  { kind: 'floor', pt: 'Pisos', en: 'Floors' },
  { kind: 'slab', pt: 'Lajes', en: 'Slabs' },
  { kind: 'ceiling', pt: 'Forros', en: 'Ceilings' },
  { kind: 'roof', pt: 'Telhados', en: 'Roofs' },
  { kind: 'column', pt: 'Pilares', en: 'Columns' },
  { kind: 'beam', pt: 'Vigas', en: 'Beams' },
  { kind: 'footing', pt: 'Sapatas', en: 'Footings' },
  { kind: 'stair', pt: 'Escadas', en: 'Stairs' },
  { kind: 'ramp', pt: 'Rampas', en: 'Ramps' },
  { kind: 'guardaCorpo', pt: 'Guarda-corpos', en: 'Railings' },
];

/** Categorias elétricas e hidráulicas (G4 da vistoria de 11/12): mesmas famílias de etiqueta do resto do diálogo. */
const CATEGORIES: readonly CategorySpec[] = [
  ...ARQUITETURA,
  ...MEP_TAG_CATEGORIES.map((c): CategorySpec => ({ kind: c.id, pt: c.labels.pt, en: c.labels.en, labels: c.labels })),
];

const labelOf = (cat: CategorySpec, lang: Lang): string => cat.labels?.[lang] ?? (lang === 'en' ? cat.en : cat.pt);

/** Diálogo "Etiquetar todos" (estilo Revit: Tag All Not Tagged): escolhe categorias e família de etiqueta por categoria. */
export function TagAllDialog(): ReactElement {
  const p = useProject();
  const { lang } = useI18n();
  const pt = lang !== 'en';
  const close = (): void => useUi.setState({ dialog: null });
  const options = useUi((s) => s.options);
  const families = useMemo(() => tagFamiliesOf(p.settings, lang), [p.settings, lang]);
  const counts = untaggedCountsByCategory();
  const defaultFam = options.tagFamilyId ?? defaultTagFamilyIdOf(p.settings);
  const openingFam = families.some((f) => f.id === 'tagfam_marca') ? 'tagfam_marca' : defaultFam;

  const [enabled, setEnabled] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const c of CATEGORIES) init[c.kind] = (counts[c.kind] ?? 0) > 0;
    return init;
  });

  const [familiesByCategory, setFamiliesByCategory] = useState<Record<string, Id>>(() => {
    const init: Record<string, Id> = {};
    const markFam = families.some((f) => f.id === 'tagfam_marca') ? 'tagfam_marca' : defaultFam;
    for (const c of CATEGORIES) {
      init[c.kind] = c.kind === 'door' || c.kind === 'window' || c.kind === 'column' || c.kind === 'beam' || c.kind === 'footing'
        ? (c.kind === 'door' || c.kind === 'window' ? openingFam : markFam)
        : defaultFam;
    }
    return init;
  });

  const [orientation, setOrientation] = useState<'horizontal' | 'vertical'>(options.tagOrientation ?? 'horizontal');
  const [leader, setLeader] = useState(false);

  const selectedCount = CATEGORIES.reduce((sum, c) => sum + (enabled[c.kind] ? (counts[c.kind] ?? 0) : 0), 0);

  const apply = (): void => {
    const categories = new Set(CATEGORIES.filter((c) => enabled[c.kind]).map((c) => c.kind));
    tagAllNotTagged({ categories, familiesByCategory, orientation, leader });
    close();
  };

  return (
    <Dialog
      title={pt ? 'Etiquetar todos os elementos sem etiqueta' : 'Tag All Not Tagged'}
      sub={pt ? 'Escolha as categorias e a família de etiqueta para cada tipo de elemento desta vista.' : 'Choose categories and the tag family for each element type in this view.'}
      size="mid"
      onClose={close}
      onSubmit={selectedCount > 0 ? apply : undefined}
      footer={<Rodape
        onCancelar={close}
        onOk={apply}
        rotuloOk={pt ? `Aplicar (${selectedCount})` : `Apply (${selectedCount})`}
        okDesabilitado={selectedCount === 0}
      />}
    >
      <div className="tagall-col">
        <div className="tagall-scroll">
          <table className="tagall-table">
            <thead>
              <tr>
                <th>{pt ? 'Categoria' : 'Category'}</th>
                <th className="right">{pt ? 'Sem etiqueta' : 'Untagged'}</th>
                <th>{pt ? 'Família de etiqueta carregada' : 'Loaded Tag Family'}</th>
              </tr>
            </thead>
            <tbody>
              {CATEGORIES.map((cat) => {
                const count = counts[cat.kind] ?? 0;
                const checked = !!enabled[cat.kind];
                return (
                  <tr key={cat.kind} className={count === 0 ? 'vazia' : undefined}>
                    <td>
                      <Alternar
                        checked={checked}
                        disabled={count === 0}
                        onChange={(v) => setEnabled((prev) => ({ ...prev, [cat.kind]: v }))}
                      >
                        {labelOf(cat, lang)}
                      </Alternar>
                    </td>
                    <td className="mono km-right">{count}</td>
                    <td>
                      <Lista
                        value={familiesByCategory[cat.kind] ?? defaultFam}
                        disabled={!checked || count === 0}
                        opcoes={families.map((f) => ({ valor: f.id, rotulo: f.name }))}
                        onChange={(v) => setFamiliesByCategory((prev) => ({ ...prev, [cat.kind]: v as Id }))}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="tagall-foot">
          <label className="tagall-field">
            <span>{pt ? 'Orientação:' : 'Orientation:'}</span>
            <Lista
              value={orientation}
              opcoes={[
                { valor: 'horizontal', rotulo: 'Horizontal' },
                { valor: 'vertical', rotulo: 'Vertical' },
              ]}
              onChange={(v) => setOrientation(v as 'horizontal' | 'vertical')}
            />
          </label>
          <Alternar checked={leader} onChange={setLeader}>
            {pt ? 'Incluir linha de chamada (leader)' : 'Include leader'}
          </Alternar>
        </div>
      </div>
    </Dialog>
  );
}
