import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_RENDER_EDGES,
  DEFAULT_RENDER_IDLE_REFINEMENT,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SHARPNESS,
  comandosAplicarMaterialNoElemento,
  comandosTornarMaterialUnico,
  hashCacheEsferaMaterial,
  listarMateriaisNaCena,
  materials as catalogMaterialsOf,
  normalizarMaterial,
  renderOf,
  type AlvoMaterialElemento,
  type Material,
  type Project,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import type { Lang } from '../../editor/i18n.ts';
import {
  alternarContaGotasRender,
  definirAbaPainelRender,
  selecionarMaterialRender,
  useRenderView,
} from '../../editor/renderView.ts';
import { emCampoEditavel } from '../../render/camera/input.ts';
import type { IntegracaoRenderView } from '../../render/integracao/sessaoView.ts';
import { criarLimitadorEsferaEditor, type PedidoEsferaMaterial } from '../../render/materiais/filaEsferas.ts';
import { converterMaterialParaScene } from '../../render/materiais/paraSceneMaterial.ts';
import type { RenderPanelMaterialsProps } from './panel/MaterialsTab.tsx';
import type { RenderPanelResetSectionId } from './panel/RenderPanel.tsx';
import { tabFromShortcut } from './panel/panelTabs.ts';
import { sectionResetPatch } from './panel/projectSettings.ts';

export function useRenderViewAtalhos(ativa: boolean): void {
  useEffect(() => {
    if (!ativa) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (emCampoEditavel(e.target)) return;
      const tab = tabFromShortcut(e);
      if (tab) {
        e.preventDefault();
        definirAbaPainelRender(tab);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        const next = !useRenderView.getState().eyedropperActive;
        alternarContaGotasRender(next);
        if (next) definirAbaPainelRender('materials');
        return;
      }
      if (e.key === 'Escape' && useRenderView.getState().eyedropperActive) {
        alternarContaGotasRender(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ativa]);
}

export function resetarSecaoRender(
  section: RenderPanelResetSectionId,
  integracao: IntegracaoRenderView,
): void {
  if (section === 'quality') {
    useRenderView.setState({ panelSession: { preview: 'balanced', previewScale: 100, temporalAA: true, maxFps: 60 } });
    // W69: o ↺ da seção também restaura o subgrupo de arestas arredondadas (projeto), sem sujar
    // o arquivo quando ele já está no padrão.
    const edges = renderOf(editor.project).quality.edges;
    if (edges && (edges.enabled !== DEFAULT_RENDER_EDGES.enabled || edges.radiusMm !== DEFAULT_RENDER_EDGES.radiusMm)) {
      editor.store.exec({ type: 'setRender', patch: { quality: { edges: { ...DEFAULT_RENDER_EDGES } } } }, 'rv_panel_title');
    }
    const idle = renderOf(editor.project).quality.idleRefinement;
    if (idle && (idle.enabled !== DEFAULT_RENDER_IDLE_REFINEMENT.enabled || idle.maxLevel !== DEFAULT_RENDER_IDLE_REFINEMENT.maxLevel)) {
      editor.store.exec({ type: 'setRender', patch: { quality: { idleRefinement: { ...DEFAULT_RENDER_IDLE_REFINEMENT } } } }, 'rv_panel_title');
    }
    // W76: o ↺ também restaura a nitidez adaptativa; ausente já é o padrão (ligada/0,4).
    const sharpness = renderOf(editor.project).quality.sharpness;
    if (
      sharpness &&
      (sharpness.enabled !== DEFAULT_RENDER_SHARPNESS.enabled || sharpness.strength !== DEFAULT_RENDER_SHARPNESS.strength)
    ) {
      editor.store.exec({ type: 'setRender', patch: { quality: { sharpness: { ...DEFAULT_RENDER_SHARPNESS } } } }, 'rv_panel_title');
    }
    if (renderOf(editor.project).quality.aiDenoise === false) {
      editor.store.exec({ type: 'setRender', patch: { quality: { aiDenoise: true } } }, 'rv_panel_title');
    }
    integracao.atualizarSettings();
    return;
  }
  if (section === 'output') {
    editor.store.exec(
      { type: 'setRender', patch: { output: { ...DEFAULT_RENDER_OUTPUT, formats: [...DEFAULT_RENDER_OUTPUT.formats] } } },
      'rv_panel_title',
    );
    integracao.atualizarSettings();
    return;
  }
  editor.store.exec({ type: 'setRender', patch: sectionResetPatch(section) }, 'rv_panel_title');
  integracao.atualizarSettings();
}

export function useRenderViewMaterials(opts: {
  integracao: IntegracaoRenderView;
  projeto: Project;
  lang: Lang;
  s: {
    selectedMaterialId: string | null;
    pickedTarget: AlvoMaterialElemento | null;
    eyedropperActive: boolean;
    panel: { advanced: boolean };
  };
  somenteLeitura: boolean;
}): {
  handlePickPixel: (nx: number, ny: number) => Promise<void>;
  handleDropMaterial: (materialId: string, nx: number, ny: number) => Promise<void>;
  panelMaterials: RenderPanelMaterialsProps;
} {
  const { integracao, projeto, lang, s, somenteLeitura } = opts;
  const [sphereUrls, setSphereUrls] = useState<ReadonlyMap<string, string>>(() =>
    integracao.filaEsferas().snapshotUrls(),
  );
  const limitadorEsferaRef = useRef<ReturnType<typeof criarLimitadorEsferaEditor> | null>(null);
  if (!limitadorEsferaRef.current) {
    limitadorEsferaRef.current = criarLimitadorEsferaEditor((pedido) =>
      integracao.filaEsferas().solicitar(pedido),
    );
  }
  useEffect(() => {
    const fila = integracao.filaEsferas();
    const unsub = fila.assinar(() => setSphereUrls(fila.snapshotUrls()));
    return () => {
      unsub();
      limitadorEsferaRef.current?.descartar();
    };
  }, [integracao]);

  const sceneMaterials = useMemo(() => listarMateriaisNaCena(projeto), [projeto]);
  const catalogMaterials = useMemo(() => catalogMaterialsOf(lang), [lang]);

  const requestSphere = useCallback(
    (mat: Material, size: 96 | 256): void => {
      const hash = hashCacheEsferaMaterial(mat);
      const fila = integracao.filaEsferas();
      if (fila.obterUrl(hash, size)) return;
      const bundle = converterMaterialParaScene(editor.project, mat);
      if (!bundle) return;
      const pedido: PedidoEsferaMaterial = {
        hash,
        size,
        material: bundle.material as unknown as Record<string, unknown>,
        textures: bundle.textures as unknown as Array<Record<string, unknown>>,
        catalogPresetId: mat.id,
      };
      if (size === 256) limitadorEsferaRef.current?.empurrar(pedido);
      else fila.solicitar(pedido);
    },
    [integracao],
  );

  const applyMaterialToTarget = (mat: Material, alvo: AlvoMaterialElemento): void => {
    if (somenteLeitura) return;
    const cmds = comandosAplicarMaterialNoElemento(editor.project, alvo, mat);
    if (cmds.length === 0) return;
    editor.store.exec({ type: 'batch', commands: cmds }, 'render.materials.apply');
    selecionarMaterialRender(mat.id, { ...alvo, materialId: mat.id });
    definirAbaPainelRender('materials');
  };

  const handlePickPixel = async (nx: number, ny: number): Promise<void> => {
    alternarContaGotasRender(false);
    const hit = await integracao.escolherMaterialNoPalco(nx, ny);
    if (!hit) return;
    const matId = hit.materialId;
    const alvo: AlvoMaterialElemento = {
      entityId: hit.entityId,
      materialId: matId ?? '',
      origem: hit.origem,
      ...(hit.resolved ? { slotId: hit.resolved } : {}),
    };
    definirAbaPainelRender('materials');
    selecionarMaterialRender(matId, alvo);
  };

  const handleDropMaterial = async (materialId: string, nx: number, ny: number): Promise<void> => {
    if (somenteLeitura) return;
    const mat =
      editor.project.materials[materialId] ??
      catalogMaterials.find((m) => m.id === materialId);
    if (!mat) return;
    const hit = await integracao.escolherMaterialNoPalco(nx, ny);
    if (!hit) return;
    const matId = hit.materialId ?? '';
    const alvo: AlvoMaterialElemento = {
      entityId: hit.entityId,
      materialId: matId,
      origem: hit.origem,
      ...(hit.resolved ? { slotId: hit.resolved } : {}),
    };
    applyMaterialToTarget(mat, alvo);
  };

  const panelMaterials: RenderPanelMaterialsProps = {
    materialsMap: projeto.materials,
    sceneMaterials,
    catalogMaterials,
    sphereUrls,
    selectedMaterialId: s.selectedMaterialId,
    pickedTarget: s.pickedTarget,
    eyedropperActive: s.eyedropperActive,
    readOnly: somenteLeitura,
    advanced: s.panel.advanced,
    onToggleEyedropper: () => alternarContaGotasRender(),
    onSelectMaterial: (id, target) => selecionarMaterialRender(id, target ?? null),
    onLiveChange: (mat) => {
      integracao.atualizarMaterialAoVivo(mat, false);
      requestSphere(mat, 256);
    },
    onCommit: (mat) => {
      if (somenteLeitura) return;
      const clean = normalizarMaterial(mat);
      editor.store.exec({ type: 'upsertMaterial', material: clean }, 'render.materials.edit');
      integracao.atualizarMaterialAoVivo(clean, true);
      limitadorEsferaRef.current?.finalizar();
      requestSphere(clean, 256);
    },
    onMakeUnique: () => {
      if (somenteLeitura || !s.pickedTarget) return;
      const res = comandosTornarMaterialUnico(editor.project, s.pickedTarget);
      if (!res) return;
      editor.store.exec({ type: 'batch', commands: res.commands }, 'render.materials.makeUnique');
      selecionarMaterialRender(res.novoMaterial.id, {
        ...s.pickedTarget,
        materialId: res.novoMaterial.id,
      });
    },
    onApplyCatalogMaterial: (mat) => {
      if (!s.pickedTarget) return;
      applyMaterialToTarget(mat, s.pickedTarget);
    },
    onRequestSphere: requestSphere,
  };

  return { handlePickPixel, handleDropMaterial, panelMaterials };
}
