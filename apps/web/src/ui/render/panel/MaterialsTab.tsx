import { memo, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  DEFAULT_MATERIALS,
  categoriaFiltroDoMaterial,
  hashMiniaturaMaterial,
  type AlvoMaterialElemento,
  type CategoriaFiltroBiblioteca,
  type FiltroOrigemMaterial,
  type Material,
  type Project,
  type ResumoUsoMaterial,
  type UsoMaterialCena,
} from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { useUi } from '../../../editor/state.ts';
import { ContaGotasPainel } from '../../materiais/ContaGotasPainel.tsx';
import { CHAVE_ESFERA } from '../../../render/materiais/filaEsferas.ts';
import { Icon } from '../../Icon.tsx';
import { MaterialLiveEditor, type StudioPreset } from './MaterialLiveEditor.tsx';
import {
  VirtualMaterialGrid,
  type VirtualMaterialGridItem,
} from './VirtualMaterialGrid.tsx';
import { fallbackMaterialCena, resolverMaterialParaEdicao } from './materialTarget.ts';

export interface RenderPanelMaterialsProps {
  project?: Project;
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
  onRequestSphere?: (material: Material, size: 96 | 256, studio?: StudioPreset) => void;
  onScrollActivity?: () => void;
  onUserImageFile?: (file: File) => void;
  /** Conta-gotas: contagem e ações do material capturado. */
  resumoUso?: ResumoUsoMaterial | null;
  onTornarUnicoEscopo?: (escopo: 'elemento' | 'face') => void;
  onSubstituir?: (material: Material, soSelecionados: boolean) => void;
  onSelecionarTodos?: () => void;
  onDesfazer?: () => void;
}

const ORIGIN_FILTERS = [
  { id: 'todos', labelKey: 'render.materials.filter.all' },
  { id: 'arquitetura', labelKey: 'render.materials.filter.architecture' },
  { id: 'componentes', labelKey: 'render.materials.filter.components' },
  { id: 'blocos', labelKey: 'render.materials.filter.blocks' },
] as const;

const LIBRARY_CATEGORIES = [
  { id: 'todos', labelKey: 'render.materials.filter.all' },
  { id: 'madeira', labelKey: 'render.materials.cat.wood' },
  { id: 'pedra', labelKey: 'render.materials.cat.stone' },
  { id: 'ceramica', labelKey: 'render.materials.cat.ceramic' },
  { id: 'tecido', labelKey: 'render.materials.cat.fabric' },
  { id: 'metal', labelKey: 'render.materials.cat.metal' },
  { id: 'vidro', labelKey: 'render.materials.cat.glass' },
  { id: 'tinta', labelKey: 'render.materials.cat.paint' },
] as const;

/**
 * Aba **Materiais** do painel lateral do Render:
 * - Conta-gotas (`M`) para identificar e editar o material diretamente do palco;
 * - "Na cena": grade virtualizada de esferas 96 px apenas dos materiais usados + filtro por origem;
 * - "Biblioteca": grade virtualizada de esferas arrastáveis para o palco;
 * - Editor ao vivo inline (~256 px) ao selecionar/clicar em um material.
 */
export const MaterialsTab = memo(function MaterialsTab(props: RenderPanelMaterialsProps): ReactElement {
  const { t } = useT();
  const [subTab, setSubTab] = useState<'scene' | 'library'>('scene');
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<FiltroOrigemMaterial>('todos');
  const [catFilter, setCatFilter] = useState<CategoriaFiltroBiblioteca>('todos');
  const [studio, setStudio] = useState<StudioPreset>('neutral');

  const materialsMap = props.materialsMap;
  const sceneMaterials = props.sceneMaterials;
  const catalog = props.catalogMaterials ?? DEFAULT_MATERIALS;
  const sphereUrls = props.sphereUrls;
  const selectedId = props.selectedMaterialId;
  const pickedTarget = props.pickedTarget;
  const onSelectMaterial = props.onSelectMaterial;
  const onApplyCatalogMaterial = props.onApplyCatalogMaterial;
  const onRequestSphere = props.onRequestSphere;
  const project = props.project;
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

  const sceneGridItems = useMemo<VirtualMaterialGridItem[]>(
    () =>
      filteredScene.map((u) => ({
        id: u.materialId,
        material:
          resolverMaterialParaEdicao({
            project,
            materialsMap,
            sceneMaterials,
            catalog,
            selectedId: u.materialId,
            pickedTarget: null,
          }) ?? fallbackMaterialCena(u.materialId, u.name, u.color),
        name: u.name,
        meta: t('render.materials.usedIn', { n: u.count }),
      })),
    [filteredScene, project, materialsMap, sceneMaterials, catalog, t],
  );

  const libraryGridItems = useMemo<VirtualMaterialGridItem[]>(
    () =>
      filteredLibrary.map((mat) => ({
        id: mat.id,
        material: mat,
        name: mat.name,
      })),
    [filteredLibrary],
  );

  const nSelecionados = useUi((s) => s.selection.length);
  const usadosIds = useMemo(() => new Set(sceneMaterials.map((u) => u.materialId)), [sceneMaterials]);
  const selectedUso = selectedId ? sceneMaterials.find((u) => u.materialId === selectedId) : undefined;
  const selectedMaterial: Material | null = useMemo(
    () =>
      resolverMaterialParaEdicao({
        project,
        materialsMap,
        sceneMaterials,
        catalog,
        selectedId,
        pickedTarget,
      }),
    [project, materialsMap, sceneMaterials, catalog, selectedId, pickedTarget],
  );

  // Solicita apenas a esfera 256 px do material aberto no editor ao vivo, fora do caminho de rolagem.
  useEffect(() => {
    if (!onRequestSphere || !selectedMaterial) return;
    const timer = setTimeout(() => onRequestSphere(selectedMaterial, 256, studio), 0);
    return () => clearTimeout(timer);
  }, [onRequestSphere, selectedMaterial, studio]);

  const handleSelectSceneItem = useCallback(
    (item: VirtualMaterialGridItem) => onSelectMaterial(item.id, null),
    [onSelectMaterial],
  );

  const handleSelectLibraryItem = useCallback(
    (item: VirtualMaterialGridItem) => {
      if (pickedTarget && onApplyCatalogMaterial) {
        onApplyCatalogMaterial(item.material);
      } else {
        onSelectMaterial(item.id, pickedTarget);
      }
    },
    [pickedTarget, onApplyCatalogMaterial, onSelectMaterial],
  );

  const selectedHash = useMemo(
    () => (selectedMaterial ? hashMiniaturaMaterial(selectedMaterial, studio) : null),
    [selectedMaterial, studio],
  );
  const selectedUrl256 = selectedHash ? (sphereUrls.get(CHAVE_ESFERA(selectedHash, 256)) ?? null) : null;

  return (
    <div className="rp-sec rp-mat-root" data-section="materials">
      <div className="rp-mat-toolbar">
        <button
          type="button"
          className="rp-btn rp-mat-eyedropper"
          aria-pressed={props?.eyedropperActive === true}
          aria-label={props?.eyedropperActive ? t('render.materials.eyedropperOn') : t('render.materials.eyedropper')}
          disabled={!props}
          title={t('render.materials.eyedropperTip')}
          onClick={() => props?.onToggleEyedropper()}
        >
          <Icon name="eyedropper" size={16} />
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

      {props.resumoUso && pickedTarget && selectedMaterial && props.onTornarUnicoEscopo && props.onSubstituir && props.onSelecionarTodos ? (
        <ContaGotasPainel
          resumo={props.resumoUso}
          nomeMaterial={selectedMaterial.name}
          readOnly={props.readOnly}
          materiais={catalog}
          usados={usadosIds}
          selecionados={nSelecionados}
          onEditar={() => document.getElementById('rp-mat-type')?.scrollIntoView({ block: 'center' })}
          onTornarUnico={props.onTornarUnicoEscopo}
          onSubstituir={props.onSubstituir}
          onSelecionarTodos={props.onSelecionarTodos}
          onDesfazer={props.onDesfazer}
        />
      ) : null}

      {selectedMaterial && props ? (
        <MaterialLiveEditor
          material={selectedMaterial}
          originalMaterial={catalog.find((m) => m.id === selectedMaterial.id)}
          sphereUrl={selectedUrl256}
          studio={studio}
          usageCount={selectedUso?.count ?? (pickedTarget ? 1 : 0)}
          pickedTarget={pickedTarget}
          readOnly={props.readOnly}
          advanced={props.advanced}
          onBack={() => props.onSelectMaterial(null, null)}
          onChangeStudio={(nextStudio) => {
            setStudio(nextStudio);
            onRequestSphere?.(selectedMaterial, 256, nextStudio);
          }}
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

          {sceneGridItems.length === 0 ? (
            <p className="rp-empty">{t('render.materials.emptyScene')}</p>
          ) : (
            <VirtualMaterialGrid
              items={sceneGridItems}
              sphereUrls={sphereUrls}
              rowHeight={122}
              onSelectItem={handleSelectSceneItem}
              onRequestSphere={props.onRequestSphere}
              onScrollActivity={props.onScrollActivity}
            />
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

          <VirtualMaterialGrid
            items={libraryGridItems}
            sphereUrls={sphereUrls}
            hoverZoom
            draggable
            rowHeight={114}
            onSelectItem={handleSelectLibraryItem}
            onRequestSphere={props.onRequestSphere}
            onScrollActivity={props.onScrollActivity}
          />
        </>
      )}
    </div>
  );
});
