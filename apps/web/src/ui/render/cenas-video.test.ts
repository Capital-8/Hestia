/**
 * Testes da faixa inferior de Cenas com miniaturas, Modo vídeo, barra de progresso de vídeo
 * e cobertura i18n nos 7 idiomas (`G-video`).
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RENDER_VIDEO, type RenderSavedView } from '@hestia/model';
import { t, useI18n, type Dict } from '../../editor/i18n.ts';
import type { Lang } from '../../editor/i18n/tipos.ts';
import { CenasLista } from './CenasLista.tsx';
import { VideoStrip } from './VideoStrip.tsx';
import { CaptureProgressBar } from './CaptureProgressBar.tsx';

const LANGS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

const VIDEO_KEYS: ReadonlyArray<keyof Dict> = [
  'rv_scenes_strip_toggle',
  'rv_cenas_duplicar',
  'rv_cenas_menu_acoes',
  'rv_cenas_transicao_suave',
  'rv_video_mode',
  'rv_video_play_preview',
  'rv_video_pause_preview',
  'rv_video_stop_preview',
  'rv_video_timeline',
  'rv_video_name',
  'rv_video_resolution',
  'rv_video_fps',
  'rv_video_quality',
  'rv_video_quality_fast',
  'rv_video_quality_final',
  'rv_video_samples',
  'rv_video_generate',
  'rv_video_need_scenes',
  'rv_video_duration_s',
  'rv_video_transition',
  'rv_video_trans_smooth',
  'rv_video_trans_cut',
  'rv_video_trans_hold',
  'rv_video_animate_hour',
  'rv_video_missing_ffmpeg_hint',
  'rv_video_install_ffmpeg',
  'rv_video_done_mp4',
  'rv_video_no_ffmpeg',
  'rv_video_done_png',
  'rv_video_progress_title',
  'rv_video_progress_frames',
  'rv_video_pause',
  'rv_video_resume',
  // G-profissional: vídeo timeline + editor de materiais
  'rv_video_add_keyframe',
  'rv_video_import_scenes',
  'rv_video_camera_path',
  'rv_video_track_camera',
  'rv_video_track_hour',
  'rv_video_track_dof',
  'rv_video_easing',
  'rv_video_easing_in_out',
  'rv_video_easing_in',
  'rv_video_easing_out',
  'rv_video_easing_linear',
  'rv_video_jump_to',
  'rv_video_update_keyframe',
  'rv_video_duplicate_keyframe',
  'rv_video_delete_keyframe',
  'rv_video_move_left',
  'rv_video_move_right',
  'rv_video_format',
  'rv_video_format_mp4',
  'rv_video_format_png',
  'rv_video_estimate',
  'rv_video_focus_m',
  'rv_video_keyframe_default',
  'rv_video_hour_label',
  'render.materials.reset',
  'render.materials.studioLabel',
  'render.materials.studioLight',
  'render.materials.studioNeutral',
  'render.materials.studioDark',
  'render.materials.type.label',
  'render.materials.type.generic',
  'render.materials.type.glass',
  'render.materials.type.water',
  'render.materials.type.fabric',
  'render.materials.type.foliage',
  'render.materials.type.emissive',
  'render.materials.type.metal',
  'render.materials.ch.albedo',
  'render.materials.ch.roughness',
  'render.materials.ch.relief',
  'render.materials.ch.metal',
  'render.materials.ch.transparency',
  'render.materials.ch.emissive',
  'render.materials.tint',
  'render.materials.brightness',
  'render.materials.contrast',
  'render.materials.scaleX',
  'render.materials.scaleY',
  'render.materials.lockScale',
  'render.materials.offsetX',
  'render.materials.offsetY',
  'render.materials.invert',
  'render.materials.roughnessMap',
  'render.materials.reliefType',
  'render.materials.reliefNormal',
  'render.materials.reliefHeight',
  'render.materials.reliefMap',
  'render.materials.anisotropy',
  'render.materials.anisotropyAngle',
  'render.materials.sheen',
  'render.materials.glassTint',
  'render.materials.thicknessMm',
  'render.materials.mapEmpty',
  'render.materials.mapLibrary',
  'render.materials.mapFile',
  'render.materials.mapRemove',
];

const sampleView = (slot: number, withThumb: boolean): RenderSavedView => ({
  slot,
  name: `Cena ${slot}`,
  savedAt: '2026-11-28T12:00:00.000Z',
  ...(withThumb ? { thumb: 'data:image/webp;base64,UklGRg==' } : {}),
  camera: {
    projection: 'perspective',
    position: { x: slot * 2, y: -5, z: 2 },
    target: { x: 0, y: 0, z: 1 },
    up: { x: 0, y: 0, z: 1 },
    fovY: 0.8,
    orthoHeight: 12,
    near: 0.1,
    far: 500,
  },
});

afterEach(() => {
  useI18n.getState().setLang('pt');
});

describe('G-video UI — CenasLista, VideoStrip e CaptureProgressBar', () => {
  it('renderiza faixa inferior com miniaturas, vista legada sem thumb e todos botões com type="button"', () => {
    const html = renderToStaticMarkup(
      createElement(CenasLista, {
        cenas: [sampleView(1, true), sampleView(12, false)],
        irPara: vi.fn(),
        salvarNova: vi.fn(),
        regravar: vi.fn(),
        renomear: vi.fn(),
        duplicar: vi.fn(),
        reordenar: vi.fn(),
        excluir: vi.fn(),
      }),
    );
    expect(html).toContain('data-testid="scenes-strip"');
    expect(html).toContain('data:image/webp;base64,UklGRg==');
    expect(html).toContain('Ctrl+1');
    expect(html).toContain('id="rv-cenas-add"');
    expect(html).not.toMatch(/<button(?![^>]*type="button")/);
  });

  it('renderiza VideoStrip vazio (< 2 cenas) e montado (>= 2 cenas) sem ffmpeg instalado', () => {
    const poucos = renderToStaticMarkup(
      createElement(VideoStrip, {
        cenas: [sampleView(1, true)],
        video: { ...DEFAULT_RENDER_VIDEO },
        ffmpegAvailable: false,
        onChangeVideo: vi.fn(),
        onPreverFrame: vi.fn(),
        onGerarVideo: vi.fn(),
        onOpenOptionalComponents: vi.fn(),
      }),
    );
    expect(poucos).toContain(t('pt', 'rv_video_need_scenes'));
    expect(poucos).toContain('data-testid="video-ffmpeg-hint"');
    expect(poucos).toContain('id="rv-video-install-ffmpeg"');
    expect(poucos).not.toMatch(/<button(?![^>]*type="button")/);

    const completo = renderToStaticMarkup(
      createElement(VideoStrip, {
        cenas: [sampleView(1, true), sampleView(2, false)],
        video: { ...DEFAULT_RENDER_VIDEO },
        ffmpegAvailable: true,
        onChangeVideo: vi.fn(),
        onPreverFrame: vi.fn(),
        onGerarVideo: vi.fn(),
      }),
    );
    expect(completo).not.toContain('data-testid="video-ffmpeg-hint"');
    expect(completo).toContain('1280×720');
    expect(completo).toContain('1920×1080');
    expect(completo).toContain('3840×2160');
    expect(completo).not.toMatch(/<button(?![^>]*type="button")/);
  });

  it('renderiza CaptureProgressBar no modo vídeo com contagem de quadros e Pausar/Retomar', () => {
    const html = renderToStaticMarkup(
      createElement(CaptureProgressBar, {
        captura: {
          jobId: 'vid-1',
          kind: 'video',
          phase: 'rendering',
          fraction: 0.4,
          samplesDone: 8,
          totalSamples: 16,
          frame: 36,
          totalFrames: 90,
          paused: false,
          etaMs: 12_000,
          stage: null,
          startedAt: 1000,
          stopRequested: false,
        },
        onCancel: vi.fn(),
        onStopAndSave: vi.fn(),
        onPauseVideo: vi.fn(),
        onResumeVideo: vi.fn(),
        agora: () => 5000,
      }),
    );
    expect(html).toContain('data-kind="video"');
    expect(html).toContain('data-testid="video-frames"');
    expect(html).toContain('36');
    expect(html).toContain('90');
    expect(html).toContain(t('pt', 'rv_video_pause'));
    expect(html).not.toMatch(/<button(?![^>]*type="button")/);
  });

  it('renderiza VideoTimeline com keyframes diretos, selecao de formato MP4/PNG, estimativa e trilhas', () => {
    const html = renderToStaticMarkup(
      createElement(VideoStrip, {
        cenas: [sampleView(1, true), sampleView(2, false)],
        video: {
          ...DEFAULT_RENDER_VIDEO,
          outputFormat: 'png',
          hourTrackEnabled: true,
          dofTrackEnabled: true,
          keyframes: [
            { id: 'kf1', timeS: 0, camera: sampleView(1, true).camera, hour: 9, focusDistanceM: 4, easing: 'ease-in-out' },
            { id: 'kf2', timeS: 5, camera: sampleView(2, false).camera, hour: 17, focusDistanceM: 12, easing: 'linear' },
          ],
        },
        ffmpegAvailable: true,
        onChangeVideo: vi.fn(),
        onPreverFrame: vi.fn(),
        onGerarVideo: vi.fn(),
      }),
    );
    expect(html).toContain('id="rv-video-add-kf"');
    expect(html).toContain('id="rv-video-format"');
    expect(html).toContain('rv-tl-root');
    expect(html).toContain('data-testid="video-keyframe-inspector"');
    expect(html).toContain('Est.');
    expect(html).not.toMatch(/<button(?![^>]*type="button")/);
  });

  it('cobre todas as chaves de video e materiais nos 7 idiomas com os mesmos marcadores do PT', () => {
    const marcadores = (s: string): string => (s.match(/\{\w+\}/g) ?? []).sort().join(' ');
    const params = { path: '/tmp/v.mp4', dir: '/tmp/v', frame: 3, total: 90, n: 1, time: '12s' };
    for (const lang of LANGS) {
      for (const key of VIDEO_KEYS) {
        const ptRaw = t('pt', key);
        const valRaw = t(lang, key);
        expect(valRaw, `${lang}/${key}`).not.toBe(key);
        expect(valRaw.trim().length, `${lang}/${key}`).toBeGreaterThan(0);
        expect(marcadores(valRaw), `${lang}/${key} placeholders`).toBe(marcadores(ptRaw));
        const val = t(lang, key, params);
        expect(val).not.toContain('{');
      }
    }
  });
});
