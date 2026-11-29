import type { ReactElement, ReactNode } from 'react';
import { useT } from '../../../editor/i18n.ts';
import {
  DEFAULT_RENDER_EDGES,
  DEFAULT_RENDER_IDLE_REFINEMENT,
  DEFAULT_RENDER_LENS,
  DEFAULT_RENDER_LIGHTING,
  DEFAULT_RENDER_PHOTO,
  DEFAULT_RENDER_SHARPNESS,
  DEFAULT_RENDER_TEXTURES,
  type ProjectRender,
  type RenderDeepPartial,
} from '@hestia/model';
import type { PreviewScheduler } from './commit.ts';
import { QualitySection, type RenderPanelSession } from './QualitySection.tsx';
import { OutputSection, type RenderPanelCapabilities } from './OutputSection.tsx';
import { ShadowsSection, shadowsSummary } from './ShadowsSection.tsx';
import { GroundSection, groundSummary } from './GroundSection.tsx';
import { CameraSection, cameraSummary } from './CameraSection.tsx';
import { ImageSection, imageSummary } from './ImageSection.tsx';
import { SunSection, sunSummary } from './SunSection.tsx';
import { CeuSection, skySummary } from './CeuSection.tsx';
import { LightingSection, lightingSummary } from './LightingSection.tsx';
import { TexturesSection, texturesSummary } from './TexturesSection.tsx';
import { MaterialsTab, type RenderPanelMaterialsProps } from './MaterialsTab.tsx';
import { ScenesPanelSection, type RenderPanelScenesProps } from './ScenesPanelSection.tsx';
import type { RenderPanelLuminarias, RenderPanelRender, RenderPanelUiState } from './RenderPanel.tsx';
import type { RenderPanelTabId } from './panelTabs.ts';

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

export interface RenderPanelTabBodyProps {
  activeTab: RenderPanelTabId;
  render: RenderPanelRender;
  session: RenderPanelSession;
  capabilities: RenderPanelCapabilities;
  ui: RenderPanelUiState;
  blockReason: string | null;
  luminarias?: RenderPanelLuminarias;
  materials?: RenderPanelMaterialsProps;
  scenes?: RenderPanelScenesProps;
  aiDenoiseInstalled?: boolean;
  onOpenOptionalComponents?: () => void;
  commitProject: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  onSession: (patch: Partial<RenderPanelSession>) => void;
  scheduler: PreviewScheduler<RenderDeepPartial<ProjectRender>>;
}

export function RenderPanelTabBody(props: RenderPanelTabBodyProps): ReactElement {
  const {
    activeTab,
    render,
    session,
    capabilities,
    ui,
    blockReason,
    luminarias,
    materials,
    scenes,
    aiDenoiseInstalled,
    onOpenOptionalComponents,
    commitProject,
    onSession,
    scheduler,
  } = props;
  const { t } = useT();

  return (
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
        <MaterialsTab
          {...(materials ?? {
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
          })}
        />
      ) : null}

      {activeTab === 'scenes' ? (
        <ScenesPanelSection
          {...(scenes ?? {
            cenas: [],
            stripOpen: false,
            stripMode: 'scenes',
            readOnly: true,
            onGoTo: () => undefined,
            onSaveNew: () => undefined,
            onToggleStrip: () => undefined,
            onSetStripMode: () => undefined,
            onGenerateVideo: () => undefined,
          })}
        />
      ) : null}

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
  );
}
