/**
 * Painel de settings da view Render — Qualidade/Saída desde a F1.15 e Sombras/Terreno/Câmera desde a
 * F2.7 (`UI §7.1`/`§7.12`).
 *
 * Publica props tipadas para a composição de F1.13 e **não** fala WebSocket, não lê o projeto e não
 * grava: toda escrita chega como patch em `onProject` (que a F1.16 transforma em um comando/undo) e
 * todo ajuste de sessão vai por `onSession` (F1.12 envia ao backend). Abrir, navegar ou alternar seção
 * não chama nenhum dos dois — logo não grava `Project.render`.
 *
 * Qualidade (sessão), Saída, Sol e localização (W10a), Sombras, Terreno, Câmera/exposição, Céu e
 * atmosfera (W20b) e Iluminação geral (W68) têm corpo real. Texturas segue como acordeão desabilitado
 * com motivo e fase (`T-V1-051`).
 */

import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { t as translate, useI18n, useT, type Dict } from '../../../editor/i18n.ts';
import { DEFAULT_RENDER_EDGES, DEFAULT_RENDER_IDLE_REFINEMENT, DEFAULT_RENDER_LENS, DEFAULT_RENDER_LIGHTING, DEFAULT_RENDER_OUTPUT, DEFAULT_RENDER_PHOTO, DEFAULT_RENDER_SHARPNESS, DEFAULT_RENDER_TEXTURES, RENDER_MOVING_SCALE_LIMITS, type Id, type ProjectRender, type RenderDeepPartial } from '@hestia/model';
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
import { changedInProjectSection, type RenderProjectSectionId } from './projectSettings.ts';
import { FUTURE_SECTIONS, RenderSection, type RenderPanelSectionId } from './RenderSection.tsx';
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
  openSections: readonly RenderPanelSectionId[];
}

export const DEFAULT_PANEL_UI: RenderPanelUiState = { advanced: false, openSections: ['quality', 'output'] };

/** Abre/fecha uma seção mantendo a ordem de abertura (estado de sessão, `UI §7.12`). */
export function nextOpenSections(current: readonly RenderPanelSectionId[], id: RenderPanelSectionId): RenderPanelSectionId[] {
  return current.includes(id) ? current.filter((section) => section !== id) : [...current, id];
}

export interface RenderPanelRender {
  output: ProjectRender['output'];
  quality: ProjectRender['quality'];
  shadows: ProjectRender['shadows'];
  ground: ProjectRender['ground'];
  atmosphere: ProjectRender['atmosphere'];
  /** Lente de pós (W20e); ausente = DOF/motion blur desligados. */
  lens?: ProjectRender['lens'];
  /** Iluminação geral (W68); ausente = padrões e render anterior. */
  lighting?: ProjectRender['lighting'];
  /** Ajustes globais de textura (G-materiais); ausente = normal 1 e anti-repetição desligada. */
  textures?: ProjectRender['textures'];
  /** Aparência fotográfica (`G-foto`); ausente = desligado / ACES / Neutro. */
  photo?: ProjectRender['photo'];
  /** Sem localização gravada (W45): a seção Sol mostra a dica e o atalho para definir. */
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
  /** Leitura efetiva (`renderOf`, F1.16); pode ser a semeadura em memória. */
  render: RenderPanelRender;
  session: RenderPanelSession;
  status: RenderPanelStatus;
  capabilities: RenderPanelCapabilities;
  ui: RenderPanelUiState;
  /** Bloco de versão mais nova: somente leitura, sem escrita (`D-R-SCHEMA-BUMP`). */
  readOnly?: boolean;
  /** Luminárias do projeto para a seção Iluminação (ausente = lista vazia). */
  luminarias?: RenderPanelLuminarias;
  /** `true` quando Intel OIDN está instalado (`G-ia-denoise`). */
  aiDenoiseInstalled?: boolean;
  /** Abre `Configurações › Componentes opcionais` pelo painel do render. */
  onOpenOptionalComponents?: () => void;
  /** Um gesto = um patch = um undo (F1.16). */
  onProject: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  /** Ajuste de sessão; não grava e não envia por aqui (F1.12). */
  onSession: (patch: Partial<RenderPanelSession>) => void;
  /** Prévia contínua (debounce 80 ms, ≤20/s); nunca grava no projeto. */
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
  onUi: (patch: Partial<RenderPanelUiState>) => void;
  /** Confirmação do reset (`UI §7.1`/`§7.12`); default usa `window.confirm` quando existe. */
  confirmReset?: (message: string) => boolean;
  onResetSection?: (section: RenderPanelResetSectionId) => void;
  onResetAll?: () => void;
}

/** Campos comparados com o padrão para decidir a confirmação do reset (`UI §7.12`). */
const OUTPUT_RESET_KEYS = ['width', 'height', 'formats', 'samples', 'alpha', 'dir'] as const;
const SESSION_RESET_KEYS = ['preview', 'previewScale', 'temporalAA', 'maxFps'] as const;
/** W69 + G-repouso: campos de projeto dentro da seção Qualidade (contam para o ↺ da seção). */
const EDGES_RESET_KEYS = ['enabled', 'radiusMm'] as const;
const IDLE_REFINEMENT_RESET_KEYS = ['enabled', 'maxLevel'] as const;
/** W76: campos de projeto da nitidez adaptativa (também contam para o ↺ da seção Qualidade). */
const SHARPNESS_RESET_KEYS = ['enabled', 'strength'] as const;

/** Sem `confirmReset`, usa o diálogo nativo; fora do browser (SSR/teste) não há o que perguntar. */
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

/** Motivo que bloqueia o painel inteiro, ou `null` quando os campos podem ser usados. */
export function panelBlockReason(status: RenderPanelStatus, readOnly?: boolean): string | null {
  const lang = useI18n.getState().lang;
  if (readOnly) return translate(lang, 'render.block.readOnly');
  if (status.backend === 'absent') return translate(lang, 'render.block.backendAbsent');
  if (status.backend === 'failed') return translate(lang, 'render.block.backendFailed');
  if (status.backend === 'preparing') return status.message || translate(lang, 'render.block.preparing');
  if (status.state === 'rendering-still') return translate(lang, 'render.block.capturing');
  return null;
}

export function RenderPanel(props: RenderPanelProps): ReactElement {
  const { render, session, status, capabilities, ui, readOnly, luminarias, aiDenoiseInstalled, onOpenOptionalComponents, confirmReset, onProject, onSession, onPreview, onUi, onResetSection, onResetAll } = props;
  const { t } = useT();
  const blockReason = panelBlockReason(status, readOnly);
  const open = new Set(ui.openSections);

  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  const scheduler = useMemo(
    () => createPreviewScheduler<RenderDeepPartial<ProjectRender>>((patch) => previewRef.current?.(patch)),
    [],
  );
  useEffect(() => () => scheduler.cancel(), [scheduler]);

  const toggle = (id: RenderPanelSectionId): void => {
    onUi({ openSections: nextOpenSections(ui.openSections, id) });
  };

  // M3: reset total sempre confirma; reset de seção confirma acima de 3 campos alterados.
  const changedBySection: Record<RenderPanelResetSectionId, number> = {
    quality: countChanged(session, DEFAULT_PANEL_SESSION, SESSION_RESET_KEYS) +
      countChanged(render.quality.edges ?? DEFAULT_RENDER_EDGES, DEFAULT_RENDER_EDGES, EDGES_RESET_KEYS) +
      countChanged(render.quality.idleRefinement ?? DEFAULT_RENDER_IDLE_REFINEMENT, DEFAULT_RENDER_IDLE_REFINEMENT, IDLE_REFINEMENT_RESET_KEYS) +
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
  const confirm = confirmReset ?? nativeConfirm;
  const resetSection = (section: RenderPanelResetSectionId): void => {
    if (blockReason) return;
    if (!requestReset('section', changedBySection[section], confirm)) return;
    onResetSection?.(section);
  };
  const resetAll = (): void => {
    if (blockReason) return;
    if (!requestReset('all', changedTotal, confirm)) return;
    onResetAll?.();
  };
  // L9: nada de prévia pendente depois do commit.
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

      <div className="rp-sections">
        <RenderSection
          id="quality"
          title={t('render.section.quality')}
          open={open.has('quality')}
          enabled
          onToggle={() => toggle('quality')}
          onReset={() => resetSection('quality')}
          resetLabel={t('render.reset.quality')}
          resetBlockedReason={blockReason ?? undefined}
        >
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
        </RenderSection>

        <RenderSection
          id="output"
          title={t('render.section.output')}
          open={open.has('output')}
          enabled
          onToggle={() => toggle('output')}
          onReset={() => resetSection('output')}
          resetLabel={t('render.reset.output')}
          resetBlockedReason={blockReason ?? undefined}
        >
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
        </RenderSection>

        <RenderSection
          id="sun"
          title={t('render.section.sun')}
          summary={sunSummary(render.atmosphere)}
          open={open.has('sun')}
          enabled
          onToggle={() => toggle('sun')}
          onReset={() => resetSection('sun')}
          resetLabel={t('render.reset.sun')}
          resetBlockedReason={blockReason ?? undefined}
        >
          <SunSection
            atmosphere={render.atmosphere}
            localizacaoNaoDefinida={render.localizacaoNaoDefinida}
            disabled={!!blockReason}
            disabledReason={blockReason ?? undefined}
            onCommit={commitProject}
            onPreview={(patch) => scheduler.push(patch)}
          />
        </RenderSection>

        <RenderSection
          id="shadows"
          title={t('render.section.shadows')}
          summary={shadowsSummary(render.shadows)}
          open={open.has('shadows')}
          enabled
          onToggle={() => toggle('shadows')}
          onReset={() => resetSection('shadows')}
          resetLabel={t('render.reset.shadows')}
          resetBlockedReason={blockReason ?? undefined}
        >
          <ShadowsSection
            shadows={render.shadows}
            advanced={ui.advanced}
            disabled={!!blockReason}
            disabledReason={blockReason ?? undefined}
            onCommit={commitProject}
            onPreview={(patch) => scheduler.push(patch)}
          />
        </RenderSection>

        <RenderSection
          id="ground"
          title={t('render.section.ground')}
          summary={groundSummary(render.ground)}
          open={open.has('ground')}
          enabled
          onToggle={() => toggle('ground')}
          onReset={() => resetSection('ground')}
          resetLabel={t('render.reset.ground')}
          resetBlockedReason={blockReason ?? undefined}
        >
          <GroundSection
            ground={render.ground}
            advanced={ui.advanced}
            disabled={!!blockReason}
            disabledReason={blockReason ?? undefined}
            onCommit={commitProject}
            onPreview={(patch) => scheduler.push(patch)}
          />
        </RenderSection>

        <RenderSection
          id="camera"
          title={t('render.section.camera')}
          summary={cameraSummary(render.atmosphere)}
          open={open.has('camera')}
          enabled
          onToggle={() => toggle('camera')}
          onReset={() => resetSection('camera')}
          resetLabel={t('render.reset.camera')}
          resetBlockedReason={blockReason ?? undefined}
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
        </RenderSection>

        <RenderSection
          id="image"
          title={t('render.section.image')}
          summary={imageSummary(render.photo ?? DEFAULT_RENDER_PHOTO)}
          open={open.has('image')}
          enabled
          onToggle={() => toggle('image')}
          onReset={() => resetSection('image')}
          resetLabel={t('render.reset.image')}
          resetBlockedReason={blockReason ?? undefined}
        >
          <ImageSection
            photo={render.photo ?? DEFAULT_RENDER_PHOTO}
            grade={render.atmosphere.grade}
            disabled={!!blockReason}
            disabledReason={blockReason ?? undefined}
            onCommit={commitProject}
            onPreview={(patch) => scheduler.push(patch)}
          />
        </RenderSection>

        <RenderSection
          id="atmosphere"
          title={t('render.section.atmosphere')}
          summary={skySummary(render.atmosphere)}
          open={open.has('atmosphere')}
          enabled
          onToggle={() => toggle('atmosphere')}
          onReset={() => resetSection('atmosphere')}
          resetLabel={t('render.reset.atmosphere')}
          resetBlockedReason={blockReason ?? undefined}
        >
          <CeuSection
            atmosphere={render.atmosphere}
            advanced={ui.advanced}
            disabled={!!blockReason}
            disabledReason={blockReason ?? undefined}
            onCommit={commitProject}
            onPreview={(patch) => scheduler.push(patch)}
          />
        </RenderSection>

        <RenderSection
          id="lighting"
          title={t('render.section.lighting')}
          summary={lightingSummary(render.lighting ?? DEFAULT_RENDER_LIGHTING)}
          open={open.has('lighting')}
          enabled
          onToggle={() => toggle('lighting')}
          onReset={() => resetSection('lighting')}
          resetLabel={t('render.reset.lighting')}
          resetBlockedReason={blockReason ?? undefined}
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
        </RenderSection>

        {FUTURE_SECTIONS.map((section) => (
          <RenderSection
            key={section.id}
            id={section.id}
            title={t(section.title)}
            phase={section.phase}
            reason={t(section.reason)}
            enabled={false}
            open={false}
            onToggle={() => undefined}
          />
        ))}

        <RenderSection
          id="textures"
          title={t('render.section.textures')}
          summary={texturesSummary(render.quality.textures, render.textures ?? DEFAULT_RENDER_TEXTURES)}
          open={open.has('textures')}
          enabled
          onToggle={() => toggle('textures')}
          onReset={() => resetSection('textures')}
          resetLabel={t('render.reset.textures')}
          resetBlockedReason={blockReason ?? undefined}
        >
          <TexturesSection
            textureQuality={render.quality.textures}
            textures={render.textures ?? DEFAULT_RENDER_TEXTURES}
            disabled={!!blockReason}
            disabledReason={blockReason ?? undefined}
            onCommit={commitProject}
            onPreview={(patch) => scheduler.push(patch)}
          />
        </RenderSection>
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
