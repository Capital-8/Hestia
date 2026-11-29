/**
 * Painel de settings da view Render em abas verticais com ícones (`G-materiais-vivo`),
 * mantendo a separação entre sessão (`onSession`) e projeto (`onProject` / undo único).
 */

import { useEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { t as translate, useI18n, useT, type Dict } from '../../../editor/i18n.ts';
import {
  DEFAULT_RENDER_EDGES,
  DEFAULT_RENDER_IDLE_REFINEMENT,
  DEFAULT_RENDER_LENS,
  DEFAULT_RENDER_LIGHTING,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_PHOTO,
  DEFAULT_RENDER_SHARPNESS,
  DEFAULT_RENDER_TEXTURES,
  RENDER_MOVING_SCALE_LIMITS,
  type Id,
  type ProjectRender,
  type RenderDeepPartial,
} from '@hestia/model';
import { Icon } from '../../Icon.tsx';
import { createPreviewScheduler } from './commit.ts';
import { QualitySection, DEFAULT_PANEL_SESSION, type RenderPanelSession } from './QualitySection.tsx';
import { OutputSection, type RenderPanelCapabilities } from './OutputSection.tsx';
import { ShadowsSection, shadowsSummary } from './ShadowsSection.tsx';
import { GroundSection, groundSummary } from './GroundSection.tsx';
import { CameraSection, cameraSummary } from './CameraSection.tsx';
import { ImageSection, imageSummary } from './ImageSection.tsx';
import { SunSection, sunSummary } from './SunSection.tsx';
import { CeuSection, skySummary } from './CeuSection.tsx';
import { LightingSection, lightingSummary, type GrupoLuzCampo } from './LightingSection.tsx';
import type { LuminariaGrupo } from './luminarias.ts';
import { TexturesSection, texturesSummary } from './TexturesSection.tsx';
import { MaterialsTab, type RenderPanelMaterialsProps } from './MaterialsTab.tsx';
import { ScenesPanelSection, type RenderPanelScenesProps } from './ScenesPanelSection.tsx';
import {
  RENDER_PANEL_TAB_SPECS,
  nextTabByArrow,
  resolveActiveTab,
  tabSpecOf,
  type RenderPanelTabId,
} from './panelTabs.ts';
import { changedInProjectSection, type RenderProjectSectionId } from './projectSettings.ts';
import type { RenderPanelSectionId } from './RenderSection.tsx';
import { countChanged, requestReset } from './reset.ts';

/** Estado da máquina da view que o painel precisa conhecer (`FLUXO §3.2`). */
export type RenderPanelState = 'idle' | 'preparing' | 'preview' | 'rendering-still' | 'paused' | 'done' | 'error';
export type RenderPanelBackend = 'ready' | 'preparing' | 'absent' | 'failed';

export interface RenderPanelStatus {
  state: RenderPanelState;
  backend: RenderPanelBackend;
  message: string;
}

/** Preferências de UI do painel; a sessão guarda (`FLUXO §3.1`), não o projeto. */
export interface RenderPanelUiState {
  advanced: boolean;
  /** Aba selecionada na coluna lateral com ícones (persistida em `localStorage`). */
  activeTab?: RenderPanelTabId;
  openSections: readonly RenderPanelSectionId[];
}

export const DEFAULT_PANEL_UI: RenderPanelUiState = {
  advanced: false,
  activeTab: 'quality',
  openSections: ['quality', 'output'],
};

/** Abre/fecha uma seção mantendo a ordem de abertura (compatibilidade de sessão/testes). */
export function nextOpenSections(current: readonly RenderPanelSectionId[], id: RenderPanelSectionId): RenderPanelSectionId[] {
  return current.includes(id) ? current.filter((section) => section !== id) : [...current, id];
}

export interface RenderPanelRender {
  output: ProjectRender['output'];
  quality: ProjectRender['quality'];
  shadows: ProjectRender['shadows'];
  ground: ProjectRender['ground'];
  atmosphere: ProjectRender['atmosphere'];
  lens?: ProjectRender['lens'];
  lighting?: ProjectRender['lighting'];
  textures?: ProjectRender['textures'];
  photo?: ProjectRender['photo'];
  localizacaoNaoDefinida?: boolean;
}

/** Luminárias do projeto e a gravação por grupo (W67/W68). */
export interface RenderPanelLuminarias {
  grupos: readonly LuminariaGrupo[];
  onGrupoLuz: (ids: readonly Id[], campo: GrupoLuzCampo, valor: number | boolean) => void;
}

/** Reset de seção: Qualidade é sessão; as demais gravam em `Project.render`. */
export type RenderPanelResetSectionId = 'quality' | 'output' | RenderProjectSectionId;

export interface RenderPanelProps {
  render: RenderPanelRender;
  session: RenderPanelSession;
  status: RenderPanelStatus;
  capabilities: RenderPanelCapabilities;
  ui: RenderPanelUiState;
  readOnly?: boolean;
  luminarias?: RenderPanelLuminarias;
  materials?: RenderPanelMaterialsProps;
  scenes?: RenderPanelScenesProps;
  aiDenoiseInstalled?: boolean;
  onOpenOptionalComponents?: () => void;
  onProject: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  onSession: (patch: Partial<RenderPanelSession>) => void;
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
  onUi: (patch: Partial<RenderPanelUiState>) => void;
  confirmReset?: (message: string) => boolean;
  onResetSection?: (section: RenderPanelResetSectionId) => void;
  onResetTab?: (tab: RenderPanelTabId) => void;
  onResetAll?: () => void;
}

const OUTPUT_RESET_KEYS = ['width', 'height', 'formats', 'samples', 'alpha', 'dir'] as const;
const SESSION_RESET_KEYS = ['preview', 'previewScale', 'temporalAA', 'maxFps'] as const;
const EDGES_RESET_KEYS = ['enabled', 'radiusMm'] as const;
const IDLE_REFINEMENT_RESET_KEYS = ['enabled', 'maxLevel'] as const;
const SHARPNESS_RESET_KEYS = ['enabled', 'strength'] as const;

const nativeConfirm = (message: string): boolean =>
  typeof globalThis.confirm === 'function' ? globalThis.confirm(message) : true;

const STATE_KEYS: Record<RenderPanelState, keyof Dict> = {
  idle: 'render.state.idle',
  preparing: 'render.state.preparing',
  preview: 'render.state.preview',
  'rendering-still': 'render.state.rendering',
  paused: 'render.state.paused',
  done: 'render.state.done',
  error: 'render.state.error',
};

const BACKEND_KEYS: Record<RenderPanelBackend, keyof Dict> = {
  ready: 'render.backend.ready',
  preparing: 'render.backend.preparing',
  absent: 'render.backend.absent',
  failed: 'render.backend.failed',
};

/** Motivo que bloqueia os controles de edição/captura do painel, ou `null`. */
export function panelBlockReason(status: RenderPanelStatus, readOnly?: boolean): string | null {
  const lang = useI18n.getState().lang;
  if (readOnly) return translate(lang, 'render.block.readOnly');
  if (status.backend === 'absent') return translate(lang, 'render.block.backendAbsent');
  if (status.backend === 'failed') return translate(lang, 'render.block.backendFailed');
  if (status.backend === 'preparing') return status.message || translate(lang, 'render.block.preparing');
  if (status.state === 'rendering-still') return translate(lang, 'render.block.capturing');
  return null;
}

function TabSubSection({
  id,
  title,
  summary,
  children,
}: {
  id: string;
  title: string;
  summary?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section className="rp-sec is-open" data-section={id} data-enabled="true">
      <div className="rp-sec-head">
        <span className="rp-sec-title">{title}</span>
        {summary ? <span className="rp-sec-summary">{summary}</span> : null}
      </div>
      <div className="rp-sec-body">{children}</div>
    </section>
  );
}

export function RenderPanel(props: RenderPanelProps): ReactElement {
  const {
    render,
    session,
    status,
    capabilities,
    ui,
    readOnly,
    luminarias,
    materials,
    scenes,
    aiDenoiseInstalled,
    onOpenOptionalComponents,
    confirmReset,
    onProject,
    onSession,
    onPreview,
    onUi,
    onResetSection,
    onResetTab,
    onResetAll,
  } = props;
  const { t } = useT();
  const blockReason = panelBlockReason(status, readOnly);
  const activeTab = resolveActiveTab(ui.activeTab);
  const tabSpec = tabSpecOf(activeTab);

  const tabButtonRefs = useRef<Partial<Record<RenderPanelTabId, HTMLButtonElement | null>>>({});
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  const scheduler = useMemo(
    () => createPreviewScheduler<RenderDeepPartial<ProjectRender>>((patch) => previewRef.current?.(patch)),
    [],
  );
  useEffect(() => () => scheduler.cancel(), [scheduler]);

  const changedBySection: Record<RenderPanelResetSectionId, number> = {
    quality:
      countChanged(session, DEFAULT_PANEL_SESSION, SESSION_RESET_KEYS) +
      countChanged(render.quality.edges ?? DEFAULT_RENDER_EDGES, DEFAULT_RENDER_EDGES, EDGES_RESET_KEYS) +
      countChanged(
        render.quality.idleRefinement ?? DEFAULT_RENDER_IDLE_REFINEMENT,
        DEFAULT_RENDER_IDLE_REFINEMENT,
        IDLE_REFINEMENT_RESET_KEYS,
      ) +
      ((render.quality.movingRenderScale ?? RENDER_MOVING_SCALE_LIMITS.defaultPct) === RENDER_MOVING_SCALE_LIMITS.defaultPct ? 0 : 1) +
      countChanged(render.quality.sharpness ?? DEFAULT_RENDER_SHARPNESS, DEFAULT_RENDER_SHARPNESS, SHARPNESS_RESET_KEYS) +
      ((render.quality.aiDenoise ?? true) ? 0 : 1),
    output: countChanged(render.output, DEFAULT_RENDER_OUTPUT, OUTPUT_RESET_KEYS),
    sun: changedInProjectSection(render, 'sun'),
    shadows: changedInProjectSection(render, 'shadows'),
    ground: changedInProjectSection(render, 'ground'),
    camera: changedInProjectSection(render, 'camera'),
    image: changedInProjectSection(render, 'image'),
    atmosphere: changedInProjectSection(render, 'atmosphere'),
    lighting: changedInProjectSection(render, 'lighting'),
    textures: changedInProjectSection(render, 'textures'),
  };

  const changedTotal = Object.values(changedBySection).reduce((sum, value) => sum + value, 0);
  const changedInActiveTab = tabSpec.resetSections.reduce((sum, s) => sum + changedBySection[s], 0);
  const confirm = confirmReset ?? nativeConfirm;

  const selectTab = (next: RenderPanelTabId, moveFocus = false): void => {
    onUi({ activeTab: next });
    if (moveFocus) tabButtonRefs.current[next]?.focus();
  };

  const resetActiveTab = (): void => {
    if (blockReason || tabSpec.resetSections.length === 0) return;
    if (!requestReset('section', changedInActiveTab, confirm)) return;
    if (onResetTab) {
      onResetTab(activeTab);
      return;
    }
    for (const section of tabSpec.resetSections) {
      onResetSection?.(section);
    }
  };

  const resetAll = (): void => {
    if (blockReason) return;
    if (!requestReset('all', changedTotal, confirm)) return;
    onResetAll?.();
  };

  const commitProject = (patch: RenderDeepPartial<ProjectRender>, label: string): void => {
    scheduler.cancel();
    onProject(patch, label);
  };

  return (
    <aside className="rp-panel" aria-label={t('rv_panel_aria')}>
      <header className="rp-header">
        <h2 className="rp-title">{t('rv_panel_title')}</h2>
        <div className="rp-segmented" role="group" aria-label={t('rv_panel_detail')}>
          <button type="button" aria-pressed={!ui.advanced} className="rp-seg" onClick={() => onUi({ advanced: false })}>
            {t('rv_panel_basic')}
          </button>
          <button type="button" aria-pressed={ui.advanced} className="rp-seg" onClick={() => onUi({ advanced: true })}>
            {t('rv_panel_advanced')}
          </button>
        </div>
        <button
          type="button"
          className="rp-reset"
          aria-label={t('rv_panel_reset_all')}
          title={blockReason ?? t('rv_panel_reset_all')}
          aria-disabled={blockReason ? true : undefined}
          disabled={!!blockReason}
          onClick={resetAll}
        >
          {t('rv_panel_reset_all_short')}
        </button>
      </header>

      {blockReason ? (
        <p className="rp-banner" role="note">
          {blockReason}
        </p>
      ) : null}

      <div className="rp-shell">
        <nav className="rp-rail" role="tablist" aria-orientation="vertical" aria-label={t('rv_panel_title')}>
          {RENDER_PANEL_TAB_SPECS.map((spec) => {
            const active = spec.id === activeTab;
            const title = `${t(spec.labelKey)} (${spec.shortcut})`;
            return (
              <button
                key={spec.id}
                ref={(el) => {
                  tabButtonRefs.current[spec.id] = el;
                }}
                id={`rp-tab-${spec.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`rp-panel-${spec.id}`}
                tabIndex={active ? 0 : -1}
                className="rp-rail-btn"
                data-tab={spec.id}
                data-active={active ? 'true' : undefined}
                aria-label={t(spec.labelKey)}
                title={title}
                onClick={() => selectTab(spec.id)}
                onKeyDown={(e) => {
                  const target = nextTabByArrow(spec.id, e.key);
                  if (!target) return;
                  e.preventDefault();
                  selectTab(target, true);
                }}
              >
                <Icon name={spec.icon} size={18} />
                <span className="rp-rail-label">{t(spec.labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div
          className="rp-tab-content"
          role="tabpanel"
          id={`rp-panel-${activeTab}`}
          aria-labelledby={`rp-tab-${activeTab}`}
        >
          <div className="rp-tab-head">
            <h3 className="rp-tab-title">{t(tabSpec.labelKey)}</h3>
            {tabSpec.resetSections.length > 0 ? (
              <button
                type="button"
                className="rp-sec-reset"
                aria-label={t('render.tabs.resetTab', { tab: t(tabSpec.labelKey) })}
                title={blockReason ?? t('render.tabs.resetTab', { tab: t(tabSpec.labelKey) })}
                aria-disabled={blockReason ? true : undefined}
                disabled={!!blockReason}
                onClick={resetActiveTab}
              >
                ↺
              </button>
            ) : null}
          </div>

          <div className="rp-sections">
            {activeTab === 'quality' ? (
              <>
                <TabSubSection id="quality" title={t('render.section.quality')}>
                  <QualitySection
                    session={session}
                    advanced={ui.advanced}
                    edges={render.quality.edges ?? DEFAULT_RENDER_EDGES}
                    idleRefinement={render.quality.idleRefinement ?? DEFAULT_RENDER_IDLE_REFINEMENT}
                    movingRenderScale={render.quality.movingRenderScale}
                    sharpness={render.quality.sharpness ?? DEFAULT_RENDER_SHARPNESS}
                    aiDenoise={render.quality.aiDenoise}
                    aiDenoiseInstalled={aiDenoiseInstalled}
                    onOpenOptionalComponents={onOpenOptionalComponents}
                    disabled={!!blockReason}
                    disabledReason={blockReason ?? undefined}
                    onChange={onSession}
                    onCommit={commitProject}
                    onPreview={(patch) => scheduler.push(patch)}
                  />
                </TabSubSection>

                <TabSubSection
                  id="image"
                  title={t('render.section.image')}
                  summary={imageSummary(render.photo ?? DEFAULT_RENDER_PHOTO)}
                >
                  <ImageSection
                    photo={render.photo ?? DEFAULT_RENDER_PHOTO}
                    grade={render.atmosphere.grade}
                    disabled={!!blockReason}
                    disabledReason={blockReason ?? undefined}
                    onCommit={commitProject}
                    onPreview={(patch) => scheduler.push(patch)}
                  />
                </TabSubSection>

                {ui.advanced ? (
                  <>
                    <TabSubSection
                      id="camera"
                      title={t('render.section.camera')}
                      summary={cameraSummary(render.atmosphere)}
                    >
                      <CameraSection
                        atmosphere={render.atmosphere}
                        lens={render.lens ?? DEFAULT_RENDER_LENS}
                        advanced={ui.advanced}
                        disabled={!!blockReason}
                        disabledReason={blockReason ?? undefined}
                        onCommit={commitProject}
                        onPreview={(patch) => scheduler.push(patch)}
                      />
                    </TabSubSection>

                    <TabSubSection
                      id="textures"
                      title={t('render.section.textures')}
                      summary={texturesSummary(render.quality.textures, render.textures ?? DEFAULT_RENDER_TEXTURES)}
                    >
                      <TexturesSection
                        textureQuality={render.quality.textures}
                        textures={render.textures ?? DEFAULT_RENDER_TEXTURES}
                        disabled={!!blockReason}
                        disabledReason={blockReason ?? undefined}
                        onCommit={commitProject}
                        onPreview={(patch) => scheduler.push(patch)}
                      />
                    </TabSubSection>
                  </>
                ) : null}
              </>
            ) : null}

            {activeTab === 'sky' ? (
              <>
                <TabSubSection
                  id="sun"
                  title={t('render.section.sun')}
                  summary={sunSummary(render.atmosphere)}
                >
                  <SunSection
                    atmosphere={render.atmosphere}
                    localizacaoNaoDefinida={render.localizacaoNaoDefinida}
                    disabled={!!blockReason}
                    disabledReason={blockReason ?? undefined}
                    onCommit={commitProject}
                    onPreview={(patch) => scheduler.push(patch)}
                  />
                </TabSubSection>

                <TabSubSection
                  id="atmosphere"
                  title={t('render.section.atmosphere')}
                  summary={skySummary(render.atmosphere)}
                >
                  <CeuSection
                    atmosphere={render.atmosphere}
                    advanced={ui.advanced}
                    disabled={!!blockReason}
                    disabledReason={blockReason ?? undefined}
                    onCommit={commitProject}
                    onPreview={(patch) => scheduler.push(patch)}
                  />
                </TabSubSection>

                <TabSubSection
                  id="shadows"
                  title={t('render.section.shadows')}
                  summary={shadowsSummary(render.shadows)}
                >
                  <ShadowsSection
                    shadows={render.shadows}
                    advanced={ui.advanced}
                    disabled={!!blockReason}
                    disabledReason={blockReason ?? undefined}
                    onCommit={commitProject}
                    onPreview={(patch) => scheduler.push(patch)}
                  />
                </TabSubSection>

                <TabSubSection
                  id="ground"
                  title={t('render.section.ground')}
                  summary={groundSummary(render.ground)}
                >
                  <GroundSection
                    ground={render.ground}
                    advanced={ui.advanced}
                    disabled={!!blockReason}
                    disabledReason={blockReason ?? undefined}
                    onCommit={commitProject}
                    onPreview={(patch) => scheduler.push(patch)}
                  />
                </TabSubSection>
              </>
            ) : null}

            {activeTab === 'lighting' ? (
              <TabSubSection
                id="lighting"
                title={t('render.section.lighting')}
                summary={lightingSummary(render.lighting ?? DEFAULT_RENDER_LIGHTING)}
              >
                <LightingSection
                  lighting={render.lighting ?? DEFAULT_RENDER_LIGHTING}
                  luminarias={luminarias?.grupos}
                  disabled={!!blockReason}
                  disabledReason={blockReason ?? undefined}
                  onCommit={commitProject}
                  onPreview={(patch) => scheduler.push(patch)}
                  onGrupoLuz={luminarias?.onGrupoLuz}
                />
              </TabSubSection>
            ) : null}

            {activeTab === 'materials' ? (
              <MaterialsTab {...(materials ?? {
                materialsMap: {},
                sceneMaterials: [],
                sphereUrls: new Map<string, string>(),
                selectedMaterialId: null,
                pickedTarget: null,
                eyedropperActive: false,
                readOnly: !!blockReason,
                advanced: ui.advanced,
                onToggleEyedropper: () => undefined,
                onSelectMaterial: () => undefined,
                onLiveChange: () => undefined,
                onCommit: () => undefined,
                onMakeUnique: () => undefined,
              })} />
            ) : null}

            {activeTab === 'scenes' ? <ScenesPanelSection {...scenes} /> : null}

            {activeTab === 'output' ? (
              <TabSubSection id="output" title={t('render.section.output')}>
                <OutputSection
                  output={render.output}
                  capture={render.quality.capture}
                  capabilities={capabilities}
                  advanced={ui.advanced}
                  aiDenoiseInstalled={aiDenoiseInstalled}
                  onOpenOptionalComponents={onOpenOptionalComponents}
                  disabled={!!blockReason}
                  disabledReason={blockReason ?? undefined}
                  onCommit={commitProject}
                  onPreview={(patch) => scheduler.push(patch)}
                  onResetField={commitProject}
                />
              </TabSubSection>
            ) : null}
          </div>
        </div>
      </div>

      <footer className="rp-status" role="status" aria-live="polite" data-state={status.state} data-backend={status.backend}>
        <span className="rp-status-dot" aria-hidden="true" />
        <span className="rp-status-state">{t(STATE_KEYS[status.state])}</span>
        <span className="rp-status-backend">{t(BACKEND_KEYS[status.backend])}</span>
        <span className="rp-status-message">{status.message}</span>
      </footer>
    </aside>
  );
}

/** Estado inicial de UI para a sessão (F1.13) — exportado para não duplicar o literal. */
export const PANEL_DEFAULTS = { session: DEFAULT_PANEL_SESSION, ui: DEFAULT_PANEL_UI } as const;
