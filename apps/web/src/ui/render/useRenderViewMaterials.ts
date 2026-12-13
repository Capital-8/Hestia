import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_RENDER_EDGES,
  DEFAULT_RENDER_IDLE_REFINEMENT,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SHARPNESS,
  comandosAplicarMaterialNoElemento,
  comandosEditarMaterialNaInstancia,
  comandosTornarMaterialUnico,
  formaMiniaturaDoMaterial,
  hashMiniaturaMaterial,
  type ResumoUsoMaterial,
  listarMateriaisNaCena,
  catalogoMateriais as catalogMaterialsOf,
  normalizarMaterial,
  renderOf,
  type AlvoMaterialElemento,
  type Material,
  type Project,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { acaoSubstituir, acaoTornarUnico, elementosQueUsam, resumoDoConta } from '../materiais/contaGotasAcoes.ts';
import { registrarProvedorMiniaturas, useMiniaturasMateriais } from '../materiais/miniaturasMateriais.ts';
import type { Lang } from '../../editor/i18n.ts';
import {
  alternarContaGotasRender,
  definirAbaPainelRender,
  selecionarMaterialRender,
  useRenderView,
} from '../../editor/renderView.ts';
import { t as traduzir } from '../../editor/i18n.ts';
import { emCampoEditavel } from '../../render/camera/input.ts';
import type { IntegracaoRenderView } from '../../render/integracao/sessaoView.ts';
import { criarLimitadorEsferaEditor, type PedidoEsferaMaterial } from '../../render/materiais/filaEsferas.ts';
import { converterMaterialParaScene } from '../../render/materiais/paraSceneMaterial.ts';
import type { RenderPanelMaterialsProps } from './panel/MaterialsTab.tsx';
import { resolverMaterialParaEdicao } from './panel/materialTarget.ts';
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
    useRenderView.setState({ panelSession: { preview: 'balanced', temporalAA: true, maxFps: 60 } });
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
  materialsTabAtiva?: boolean;
  somenteLeitura: boolean;
}): {
  handlePickPixel: (nx: number, ny: number) => Promise<void>;
  handleDropMaterial: (materialId: string, nx: number, ny: number) => Promise<void>;
  panelMaterials: RenderPanelMaterialsProps;
} {
  const { integracao, projeto, lang, s, somenteLeitura, materialsTabAtiva = true } = opts;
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
    if (!materialsTabAtiva) {
      return () => {
        limitadorEsferaRef.current?.descartar();
      };
    }
    setSphereUrls(fila.snapshotUrls());
    const unsub = fila.assinar(() => setSphereUrls(fila.snapshotUrls()));
    return () => {
      unsub();
      limitadorEsferaRef.current?.descartar();
    };
  }, [integracao, materialsTabAtiva]);

  const sceneMaterials = useMemo(() => listarMateriaisNaCena(projeto), [projeto]);

  // Miniaturas do motor para o gerenciador, os componentes e o editor de móveis (mesma fila e mesmo cache).
  useEffect(() => {
    const fila = integracao.filaEsferas();
    useMiniaturasMateriais.getState().publicar(fila.snapshotUrls());
    const unsub = fila.assinar(() => useMiniaturasMateriais.getState().publicar(fila.snapshotUrls()));
    registrarProvedorMiniaturas({
      solicitar: (mat, size, studio, yawDeg) => requestSphereRef.current?.(mat, size, studio, yawDeg),
    });
    return () => {
      unsub();
      registrarProvedorMiniaturas(null);
    };
  }, [integracao]);

  // Conta-gotas: contagem do material capturado e destaque no palco enquanto a aba/painel está aberto.
  const resumoUso: ResumoUsoMaterial | null = useMemo(
    () => (s.pickedTarget ? resumoDoConta(projeto, s.pickedTarget.materialId) : null),
    [projeto, s.pickedTarget],
  );
  const alvoDestaque = s.pickedTarget?.materialId ?? null;
  useEffect(() => {
    if (!materialsTabAtiva || !alvoDestaque) return;
    integracao.destacarMaterial(alvoDestaque, 'pulse', s.pickedTarget?.sceneMaterialId ? [s.pickedTarget.sceneMaterialId] : []);
    return () => {
      integracao.destacarMaterial(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- o destaque segue o clique (alvo), não cada edição do projeto
  }, [integracao, materialsTabAtiva, alvoDestaque, s.pickedTarget]);
  const catalogMaterials = useMemo(() => catalogMaterialsOf(lang), [lang]);

  const stateRef = useRef({
    selectedMaterialId: s.selectedMaterialId,
    pickedTarget: s.pickedTarget,
    somenteLeitura,
    sceneMaterials,
    catalogMaterials,
  });
  stateRef.current = {
    selectedMaterialId: s.selectedMaterialId,
    pickedTarget: s.pickedTarget,
    somenteLeitura,
    sceneMaterials,
    catalogMaterials,
  };

  const requestSphereRef = useRef<((mat: Material, size: 96 | 256, studio?: 'neutral' | 'light' | 'dark' | 'exterior', yawDeg?: number) => void) | null>(null);
  const requestSphere = useCallback(
    (mat: Material, size: 96 | 256, studio?: 'neutral' | 'light' | 'dark' | 'exterior', yawDeg = 0): void => {
      const forma = formaMiniaturaDoMaterial(mat);
      const hash = hashMiniaturaMaterial(mat, studio, yawDeg);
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
        ...(studio && studio !== 'neutral' ? { studio } : {}),
        ...(forma !== 'sphere' ? { forma } : {}),
        ...(yawDeg ? { yawDeg } : {}),
      };
      if (size === 256) limitadorEsferaRef.current?.empurrar(pedido);
      else fila.solicitar(pedido);
    },
    [integracao],
  );

  requestSphereRef.current = requestSphere;

  const applyMaterialToTarget = useCallback((mat: Material, alvo: AlvoMaterialElemento): void => {
    if (stateRef.current.somenteLeitura) return;
    const cmds = comandosAplicarMaterialNoElemento(editor.project, alvo, mat);
    if (cmds.length === 0) return;
    editor.store.exec({ type: 'batch', commands: cmds }, 'render.materials.apply');
    selecionarMaterialRender(mat.id, { ...alvo, materialId: mat.id });
    definirAbaPainelRender('materials');
  }, []);

  const handlePickPixel = useCallback(async (nx: number, ny: number): Promise<void> => {
    alternarContaGotasRender(false);
    const hit = await integracao.escolherMaterialNoPalco(nx, ny);
    if (!hit) return;
    const matId = hit.materialId ?? hit.rawMaterialId ?? null;
    const alvo: AlvoMaterialElemento = {
      entityId: hit.entityId,
      materialId: matId ?? '',
      ...(hit.rawMaterialId ? { sceneMaterialId: hit.rawMaterialId } : {}),
      origem: hit.origem,
      ...(hit.resolved ? { slotId: hit.resolved } : {}),
    };
    definirAbaPainelRender('materials');
    selecionarMaterialRender(matId, alvo);
  }, [integracao]);

  const handleDropMaterial = useCallback(async (materialId: string, nx: number, ny: number): Promise<void> => {
    if (stateRef.current.somenteLeitura) return;
    const mat =
      editor.project.materials[materialId] ??
      stateRef.current.catalogMaterials.find((m) => m.id === materialId);
    if (!mat) return;
    const hit = await integracao.escolherMaterialNoPalco(nx, ny);
    if (!hit) return;
    const matId = hit.materialId ?? hit.rawMaterialId ?? '';
    const alvo: AlvoMaterialElemento = {
      entityId: hit.entityId,
      materialId: matId,
      ...(hit.rawMaterialId ? { sceneMaterialId: hit.rawMaterialId } : {}),
      origem: hit.origem,
      ...(hit.resolved ? { slotId: hit.resolved } : {}),
    };
    applyMaterialToTarget(mat, alvo);
  }, [applyMaterialToTarget, integracao]);

  const onToggleEyedropper = useCallback(() => alternarContaGotasRender(), []);
  const onSelectMaterial = useCallback(
    (id: string | null, target?: AlvoMaterialElemento | null) => selecionarMaterialRender(id, target ?? null),
    [],
  );
  const onLiveChange = useCallback(
    (mat: Material) => {
      const target = stateRef.current.pickedTarget;
      const alvos = [target?.sceneMaterialId, target?.materialId, mat.id].filter(
        (x): x is string => Boolean(x),
      );
      integracao.atualizarMaterialAoVivo(mat, false, alvos);
      requestSphere(mat, 256);
    },
    [integracao, requestSphere],
  );
  const onCommit = useCallback(
    (mat: Material) => {
      const cur = stateRef.current;
      if (cur.somenteLeitura) return;
      const clean = normalizarMaterial(mat);
      const baseFallback = resolverMaterialParaEdicao({
        project: editor.project,
        materialsMap: editor.project.materials,
        sceneMaterials: cur.sceneMaterials,
        catalog: cur.catalogMaterials,
        selectedId: cur.selectedMaterialId ?? clean.id,
        pickedTarget: cur.pickedTarget,
      });
      const res = comandosEditarMaterialNaInstancia(
        editor.project,
        cur.pickedTarget,
        clean,
        baseFallback,
      );
      if (res.commands.length === 1) {
        editor.store.exec(res.commands[0]!, 'render.materials.edit');
      } else if (res.commands.length > 1) {
        editor.store.exec({ type: 'batch', commands: res.commands }, 'render.materials.edit');
      }
      if (
        cur.pickedTarget &&
        (res.material.id !== cur.selectedMaterialId ||
          (res.slotId && res.slotId !== cur.pickedTarget.slotId))
      ) {
        selecionarMaterialRender(res.material.id, {
          ...cur.pickedTarget,
          materialId: res.material.id,
          ...(res.slotId ? { slotId: res.slotId } : {}),
        });
      }
      const alvos = [cur.pickedTarget?.sceneMaterialId, cur.pickedTarget?.materialId, res.material.id].filter(
        (x): x is string => Boolean(x),
      );
      integracao.atualizarMaterialAoVivo(res.material, true, alvos);
      limitadorEsferaRef.current?.finalizar();
      requestSphere(res.material, 256);
    },
    [integracao, requestSphere],
  );
  const onMakeUnique = useCallback(() => {
    const cur = stateRef.current;
    if (cur.somenteLeitura || !cur.pickedTarget) return;
    const baseFallback = resolverMaterialParaEdicao({
      project: editor.project,
      materialsMap: editor.project.materials,
      sceneMaterials: cur.sceneMaterials,
      catalog: cur.catalogMaterials,
      selectedId: cur.selectedMaterialId ?? cur.pickedTarget.materialId,
      pickedTarget: cur.pickedTarget,
    });
    const res = comandosTornarMaterialUnico(editor.project, cur.pickedTarget, {}, baseFallback);
    if (!res) return;
    editor.store.exec({ type: 'batch', commands: res.commands }, 'render.materials.makeUnique');
    selecionarMaterialRender(res.novoMaterial.id, {
      ...cur.pickedTarget,
      materialId: res.novoMaterial.id,
    });
  }, []);
  const onTornarUnicoEscopo = useCallback((escopo: 'elemento' | 'face') => {
    const cur = stateRef.current;
    if (cur.somenteLeitura || !cur.pickedTarget) return;
    const base = resolverMaterialParaEdicao({
      project: editor.project,
      materialsMap: editor.project.materials,
      sceneMaterials: cur.sceneMaterials,
      catalog: cur.catalogMaterials,
      selectedId: cur.selectedMaterialId ?? cur.pickedTarget.materialId,
      pickedTarget: cur.pickedTarget,
    });
    const res = acaoTornarUnico(
      editor.store,
      cur.pickedTarget,
      escopo,
      (n) => traduzir(lang, 'matpro_copia_nome', { name: n }),
      base,
    );
    if (res.materialId) selecionarMaterialRender(res.materialId, { ...cur.pickedTarget, materialId: res.materialId });
  }, [lang]);
  const onSubstituir = useCallback((mat: Material, soSelecionados: boolean) => {
    const cur = stateRef.current;
    if (cur.somenteLeitura || !cur.pickedTarget) return;
    const de = cur.pickedTarget.materialId;
    const sel = useUi.getState().selection as string[];
    const res = acaoSubstituir(editor.store, de, mat, soSelecionados ? sel : undefined);
    if (res.materialId) selecionarMaterialRender(mat.id, { ...cur.pickedTarget, materialId: mat.id });
  }, []);
  const onSelecionarTodos = useCallback(() => {
    const alvo = stateRef.current.pickedTarget;
    if (!alvo) return;
    useUi.setState({ selection: elementosQueUsam(editor.project, alvo.materialId), selectedLevel: null });
  }, []);
  const onDesfazer = useCallback(() => editor.undo(), []);
  const onApplyCatalogMaterial = useCallback((mat: Material) => {
    const target = stateRef.current.pickedTarget;
    if (!target) return;
    applyMaterialToTarget(mat, target);
  }, [applyMaterialToTarget]);
  const onScrollActivity = useCallback(() => {
    integracao.filaEsferas().notificarRolagem();
  }, [integracao]);

  const panelMaterials: RenderPanelMaterialsProps = useMemo(
    () => ({
      project: projeto,
      materialsMap: projeto.materials,
      sceneMaterials,
      catalogMaterials,
      sphereUrls,
      selectedMaterialId: s.selectedMaterialId,
      pickedTarget: s.pickedTarget,
      eyedropperActive: s.eyedropperActive,
      readOnly: somenteLeitura,
      advanced: s.panel.advanced,
      onToggleEyedropper,
      onSelectMaterial,
      onLiveChange,
      onCommit,
      onMakeUnique,
      onApplyCatalogMaterial,
      resumoUso,
      onTornarUnicoEscopo,
      onSubstituir,
      onSelecionarTodos,
      onDesfazer,
      onRequestSphere: requestSphere,
      onScrollActivity,
    }),
    [
      projeto,
      sceneMaterials,
      catalogMaterials,
      sphereUrls,
      s.selectedMaterialId,
      s.pickedTarget,
      s.eyedropperActive,
      somenteLeitura,
      s.panel.advanced,
      onToggleEyedropper,
      onSelectMaterial,
      onLiveChange,
      onCommit,
      onMakeUnique,
      onApplyCatalogMaterial,
      resumoUso,
      onTornarUnicoEscopo,
      onSubstituir,
      onSelecionarTodos,
      onDesfazer,
      requestSphere,
      onScrollActivity,
    ],
  );

  return { handlePickPixel, handleDropMaterial, panelMaterials };
}
