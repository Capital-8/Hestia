/**
 * Testes da interpolação de câmera (Catmull-Rom + SLERP) e linha do tempo de vídeo (`G-video`).
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_ATMOSPHERE, DEFAULT_RENDER_VIDEO, type RenderSavedView } from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import {
  catmullRomVec3,
  construirKeyframesDeVideo,
  duracaoTotalVideo,
  interpolarCameraEmTempo,
  interpolarHora,
  interpolarTransicaoCamera,
  nomeQuadroPng,
  totalQuadrosVideo,
} from './interpolacao.ts';

const cam = (x: number, y = -6, z = 2, lookX = 0): SceneCamera => ({
  projection: 'perspective',
  position: { x, y, z },
  target: { x: lookX, y: 0, z: 2 },
  up: { x: 0, y: 0, z: 1 },
  fovY: 0.8,
  orthoHeight: 10,
  near: 0.1,
  far: 500,
});

describe('video/interpolacao — Catmull-Rom, SLERP, hora e quadros PNG', () => {
  it('Catmull-Rom passa exatamente pelos pontos p1 (t=0) e p2 (t=1)', () => {
    const p0 = { x: -2, y: 0, z: 1 };
    const p1 = { x: 0, y: 0, z: 1 };
    const p2 = { x: 4, y: 2, z: 3 };
    const p3 = { x: 6, y: 2, z: 3 };
    expect(catmullRomVec3(p0, p1, p2, p3, 0)).toEqual(p1);
    expect(catmullRomVec3(p0, p1, p2, p3, 1)).toEqual(p2);
    const meio = catmullRomVec3(p0, p1, p2, p3, 0.5);
    expect(meio.x).toBeGreaterThan(1.5);
    expect(meio.x).toBeLessThan(2.5);
  });

  it('interpolarHora cruza a meia-noite pelo menor caminho sem saltar', () => {
    expect(interpolarHora(23, 1, 0.5)).toBeCloseTo(0, 5);
    expect(interpolarHora(8, 12, 0.5)).toBeCloseTo(10, 5);
  });

  it('interpolarTransicaoCamera preserva ortonormalidade entre origem e destino', () => {
    const a = cam(0, -6, 2, 0);
    const b = cam(6, -6, 4, 4);
    const ini = interpolarTransicaoCamera(a, b, 0);
    const fim = interpolarTransicaoCamera(a, b, 1);
    expect(ini.position).toEqual(a.position);
    expect(fim.position).toEqual(b.position);
    const mid = interpolarTransicaoCamera(a, b, 0.5);
    const lenUp = Math.hypot(mid.up.x, mid.up.y, mid.up.z);
    expect(lenUp).toBeCloseTo(1, 5);
  });

  it('constrói keyframes, respeita transições cut/hold/smooth, animarHora e formata frame_00001.png', () => {
    const views: RenderSavedView[] = [
      { slot: 1, camera: cam(0), atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, timeOfDay: 8 } },
      { slot: 2, camera: cam(10), atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, timeOfDay: 12 } },
      { slot: 3, camera: cam(20), atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, timeOfDay: 18 } },
    ];
    const video = {
      ...DEFAULT_RENDER_VIDEO,
      fps: 30 as const,
      clips: [
        { slot: 1, durationS: 4, transition: 'smooth' as const, animateHour: true },
        { slot: 2, durationS: 3, transition: 'cut' as const, animateHour: false },
        { slot: 3, durationS: 2, transition: 'hold' as const, animateHour: false },
      ],
    };
    const keys = construirKeyframesDeVideo(views, video.clips);
    expect(keys).toHaveLength(3);
    const dur = duracaoTotalVideo(video.clips);
    expect(dur).toBe(9);
    expect(totalQuadrosVideo(dur, 30)).toBe(270);
    expect(nomeQuadroPng(1)).toBe('frame_00001.png');
    expect(nomeQuadroPng(120)).toBe('frame_00120.png');

    const meio1 = interpolarCameraEmTempo(keys, 2);
    expect(meio1?.camera.position.x).toBeGreaterThan(2);
    expect(meio1?.camera.position.x).toBeLessThan(8);
    expect(meio1?.hour).toBeCloseTo(10, 4);

    // Segundo clipe é corte: permanece exatamente na pose 2 antes de 7s.
    const corte = interpolarCameraEmTempo(keys, 5.5);
    expect(corte?.camera.position.x).toBeCloseTo(10, 4);
    expect(corte?.hour).toBe(12);
  });
});
