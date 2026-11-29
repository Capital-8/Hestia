import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  DEFAULT_MATERIALS,
  categoriaFiltroDoMaterial,
  hashCacheEsferaMaterial,
  type AlvoMaterialElemento,
  type CategoriaFiltroBiblioteca,
  type FiltroOrigemMaterial,
  type Material,
  type UsoMaterialCena,
} from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { CHAVE_ESFERA } from '../../../render/materiais/filaEsferas.ts';
import { MaterialLiveEditor } from './MaterialLiveEditor.tsx';
import { MaterialSphereThumb } from './MaterialSphereThumb.tsx';

export interface RenderPanelMaterialsProps {
  materialsMap: Readonly<Record<string, Material>>;
  sceneMaterials: readonly UsoMaterialCena[];
  catalogMaterials?: readonly Material[];
  sphereUrls: ReadonlyMap<string, string>;
  selectedMaterialId: string | null;
  pickedTarget: AlvoMaterialElemento | null;
  eyedropperActive: boolean;
  readOnly?: boolean;
  advanced?: boolean;
  onToggleEyedropper: () => void;
  onSelectMaterial: (materialId: string | null, target?: AlvoMaterialElemento | null) => void;
  onLiveChange: (material: Material) => void;
  onCommit: (material: Material) => void;
  onMakeUnique: () => void;
  onApplyCatalogMaterial?: (material: Material) => void;
  onRequestSphere?: (material: Material, size: 96 | 256) => void;
  onUserImageFile?: (file: File) => void;
}

const ORIGIN_FILTERS: readonly { id: FiltroOrigemMaterial; labelKey: string }[] = [
  { id: 'todos', labelKey: 'render.materials.filter.all' },
  { id: 'arquitetura', labelKey: 'render.materials.filter.architecture' },
  { id: 'componentes', labelKey: 'render.materials.filter.components' },
  { id: 'blocos', labelKey: 'render.materials.filter.blocks' },
];

const LIBRARY_CATEGORIES: readonly { id: CategoriaFiltroBiblioteca; labelKey: string }[] = [
  { id: 'todos', labelKey: 'render.materials.filter.all' },
  { id: 'madeira', labelKey: 'render.materials.cat.wood' },
  { id: 'pedra', labelKey: 'render.materials.cat.stone' },
  { id: 'ceramica', labelKey: 'render.materials.cat.ceramic' },
  { id: 'tecido', labelKey: 'render.materials.cat.fabric' },
  { id: 'metal', labelKey: 'render.materials.cat.metal' },
  { id: 'vidro', labelKey: 'render.materials.cat.glass' },
  { id: 'tinta', labelKey: 'render.materials.cat.paint' },
];

function fallbackMaterialFor(id: string, name: string, color: string): Material {
  return {
    id,
    name,
    color,
    hatch: 'none',
    gloss: 0.25,
    opacity: 1,
    cost: 0,
    unit: 'm2',
  };
}

/**
 * Aba **Materiais** do painel lateral do Render:
 * - Conta-gotas (`M`) para identificar e editar o material diretamente do palco;
 * - "Na cena": grade de esferas 96 px apenas dos materiais usados + filtro por origem;
 * - "Biblioteca": grade de esferas arrastáveis para o palco;
 * - Editor ao vivo inline (~256 px) ao selecionar/clicar em um material.
 */
export function MaterialsTab(props?: RenderPanelMaterialsProps): ReactElement {
  const { t } = useT();
  const [subTab, setSubTab] = useState<'scene' | 'library'>('scene');
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<FiltroOrigemMaterial>('todos');
  const [catFilter, setCatFilter] = useState<CategoriaFiltroBiblioteca>('todos');

  const materialsMap = props?.materialsMap ?? {};
  const sceneMaterials = props?.sceneMaterials ?? [];
  const catalog = props?.catalogMaterials ?? DEFAULT_MATERIALS;
  const sphereUrls = props?.sphereUrls ?? new Map<string, string>();
  const selectedId = props?.selectedMaterialId ?? null;
  const pickedTarget = props?.pickedTarget ?? null;
  const query = search.trim().toLowerCase();

  const filteredScene = useMemo(
    () =>
      sceneMaterials.filter((u) => {
        if (originFilter !== 'todos' && !u.filtros.includes(originFilter)) return false;
        if (query && !u.name.toLowerCase().includes(query) && !u.materialId.toLowerCase().includes(query)) {
          return false;
        }
        return true;
      }),
    [sceneMaterials, originFilter, query],
  );

  const filteredLibrary = useMemo(
    () =>
      catalog.filter((m) => {
        if (catFilter !== 'todos' && categoriaFiltroDoMaterial(m) !== catFilter) return false;
        if (query && !m.name.toLowerCase().includes(query) && !m.id.toLowerCase().includes(query)) {
          return false;
        }
        return true;
      }),
    [catalog, catFilter, query],
  );

  const selectedUso = selectedId ? sceneMaterials.find((u) => u.materialId === selectedId) : undefined;
  const selectedMaterial: Material | null = selectedId
    ? materialsMap[selectedId]
      ?? catalog.find((m) => m.id === selectedId)
      ?? (selectedUso ? fallbackMaterialFor(selectedUso.materialId, selectedUso.name, selectedUso.color) : null)
    : null;

  // Solicita esferas em segundo plano para itens visíveis que ainda estão na esfera CSS.
  useEffect(() => {
    const req = props?.onRequestSphere;
    if (!req) return;
    if (selectedMaterial) {
      req(selectedMaterial, 256);
    }
    if (subTab === 'scene') {
      for (const u of filteredScene) {
        const mat = materialsMap[u.materialId] ?? fallbackMaterialFor(u.materialId, u.name, u.color);
        req(mat, 96);
      }
    } else {
      for (const mat of filteredLibrary) {
        req(mat, 96);
      }
    }
  }, [props?.onRequestSphere, selectedMaterial, subTab, filteredScene, filteredLibrary, materialsMap]);

  const urlOf = (mat: Material, size: 96 | 256): string | null =>
    sphereUrls.get(CHAVE_ESFERA(hashCacheEsferaMaterial(mat), size)) ?? null;

  return (
    <div className="rp-sec rp-mat-root" data-section="materials">
      <div className="rp-mat-toolbar">
        <button
          type="button"
          className="rp-btn rp-mat-eyedropper"
          aria-pressed={props?.eyedropperActive === true}
          disabled={!props}
          title={t('render.materials.eyedropperTip')}
          onClick={() => props?.onToggleEyedropper()}
        >
          {props?.eyedropperActive ? t('render.materials.eyedropperOn') : t('render.materials.eyedropper')}
        </button>

        <input
          type="search"
          className="rp-mat-search"
          placeholder={t('render.materials.search')}
          aria-label={t('render.materials.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {props?.eyedropperActive ? (
        <p className="rp-mat-pick-hint">{t('render.materials.pickHint')}</p>
      ) : null}

      <div className="rp-mat-subtabs" role="tablist" aria-label={t('render.tabs.materials')}>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'scene'}
          className="rp-btn"
          data-active={subTab === 'scene' ? 'true' : undefined}
          onClick={() => setSubTab('scene')}
        >
          {t('render.materials.inScene')} ({sceneMaterials.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'library'}
          className="rp-btn"
          data-active={subTab === 'library' ? 'true' : undefined}
          onClick={() => setSubTab('library')}
        >
          {t('render.materials.library')}
        </button>
      </div>

      {selectedMaterial && props ? (
        <MaterialLiveEditor
          material={selectedMaterial}
          sphereUrl={urlOf(selectedMaterial, 256)}
          usageCount={selectedUso?.count ?? (pickedTarget ? 1 : 0)}
          pickedTarget={pickedTarget}
          readOnly={props.readOnly}
          advanced={props.advanced}
          onBack={() => props.onSelectMaterial(null, null)}
          onLiveChange={props.onLiveChange}
          onCommit={props.onCommit}
          onMakeUnique={props.onMakeUnique}
          onUserImageFile={props.onUserImageFile}
        />
      ) : subTab === 'scene' ? (
        <>
          <div className="rp-mat-chips" role="group" aria-label={t('render.materials.inScene')}>
            {ORIGIN_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className="rp-chip"
                data-active={originFilter === f.id ? 'true' : undefined}
                aria-pressed={originFilter === f.id}
                onClick={() => setOriginFilter(f.id)}
              >
                {t(f.labelKey)}
              </button>
            ))}
          </div>

          {filteredScene.length === 0 ? (
            <p className="rp-empty">{t('render.materials.emptyScene')}</p>
          ) : (
            <div className="rp-mat-grid">
              {filteredScene.map((u) => {
                const mat = materialsMap[u.materialId] ?? fallbackMaterialFor(u.materialId, u.name, u.color);
                return (
                  <button
                    key={u.materialId}
                    type="button"
                    className="rp-mat-card"
                    data-material-id={u.materialId}
                    onClick={() => props?.onSelectMaterial(u.materialId, null)}
                  >
                    <MaterialSphereThumb material={mat} size={96} url={urlOf(mat, 96)} />
                    <span className="rp-mat-card-name">{u.name}</span>
                    <span className="rp-mat-card-meta">{t('render.materials.usedIn', { n: u.count })}</span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="rp-mat-chips" role="group" aria-label={t('render.materials.library')}>
            {LIBRARY_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                className="rp-chip"
                data-active={catFilter === c.id ? 'true' : undefined}
                aria-pressed={catFilter === c.id}
                onClick={() => setCatFilter(c.id)}
              >
                {t(c.labelKey)}
              </button>
            ))}
          </div>

          <p className="rp-note">{t('render.materials.dragTip')}</p>

          <div className="rp-mat-grid">
            {filteredLibrary.map((mat) => (
              <button
                key={mat.id}
                type="button"
                className="rp-mat-card"
                data-material-id={mat.id}
                onClick={() => {
                  if (pickedTarget && props?.onApplyCatalogMaterial) {
                    props.onApplyCatalogMaterial(mat);
                  } else {
                    props?.onSelectMaterial(mat.id, pickedTarget);
                  }
                }}
              >
                <MaterialSphereThumb
                  material={mat}
                  size={96}
                  url={urlOf(mat, 96)}
                  hoverZoom
                  draggable
                />
                <span className="rp-mat-card-name">{mat.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
