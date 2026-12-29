/**
 * Testes da interpolação de câmera (Catmull-Rom + SLERP) e linha do tempo de vídeo (`G-video`).
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_RENDER_ATMOSPHERE, DEFAULT_RENDER_VIDEO, type RenderSavedView } from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import {
  adicionarKeyframeDaCamera,
  aplicarEasing,
  atualizarDuracaoTrecho,
  catmullRomVec3,
  construirKeyframesDeVideo,
  construirKeyframesDiretos,
  converterCenasParaKeyframes,
  duplicarKeyframe,
  duracaoTotalKeyframes,
  duracaoTotalVideo,
  estimarTempoExportacaoVideo,
  interpolarCameraEmTempo,
  interpolarHora,
  interpolarTransicaoCamera,
  interpolarTrilhaFoco,
  interpolarTrilhaHora,
  moverTempoKeyframe,
  nomeQuadroPng,
  removerKeyframe,
  reordenarKeyframe,
  resolverKeyframesAtivos,
  totalQuadrosVideo,
} from './interpolacao.ts';
import {
  amostrarCurvaCamera3D,
  deslocarPontoNoPlanoDaCamera,
  projetarPonto3D,
} from './cameraPath.ts';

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

  it('aplicarEasing respeita monotonicidade, extremidades e curvas linear / ease-in / ease-out / ease-in-out', () => {
    for (const easing of ['linear', 'ease-in', 'ease-out', 'ease-in-out'] as const) {
      expect(aplicarEasing(0, easing)).toBe(0);
      expect(aplicarEasing(1, easing)).toBe(1);
      expect(aplicarEasing(0.5, easing)).toBeGreaterThan(0);
      expect(aplicarEasing(0.5, easing)).toBeLessThan(1);
    }
    expect(aplicarEasing(0.25, 'ease-in')).toBeLessThan(aplicarEasing(0.25, 'linear'));
    expect(aplicarEasing(0.25, 'ease-out')).toBeGreaterThan(aplicarEasing(0.25, 'linear'));
    expect(aplicarEasing(0.5, 'ease-in-out')).toBeCloseTo(0.5, 6);
  });

  it('trilhas de hora e foco interpolam suavemente entre 3 pontos sem salto brusco e cruzam meia-noite', () => {
    const kfs = construirKeyframesDiretos(
      [
        { id: 'k1', timeS: 0, camera: cam(0), hour: 22, focusDistanceM: 4, apertureFStop: 2.8, easing: 'ease-in-out' },
        { id: 'k2', timeS: 4, camera: cam(6), hour: 2, focusDistanceM: 12, apertureFStop: 5.6, easing: 'linear' },
        { id: 'k3', timeS: 8, camera: cam(12), hour: 8, focusDistanceM: 8, apertureFStop: 4.0, easing: 'ease-out' },
      ],
      { hourTrackEnabled: true, dofTrackEnabled: true },
    );

    const t1 = interpolarTrilhaHora(kfs, 2);
    expect(t1).toBeCloseTo(0, 4);
    const t2 = interpolarTrilhaHora(kfs, 6);
    expect(t2).toBeGreaterThan(4.5);
    expect(t2).toBeLessThan(5.5);

    const foco = interpolarTrilhaFoco(kfs, 2);
    expect(foco.focusDistanceM).toBeCloseTo(8, 4);
    expect(foco.apertureFStop).toBeCloseTo(4.2, 3);
  });

  it('trilha de data e hora interpola continuamente através da meia-noite e entre meses', () => {
    const kfs = construirKeyframesDiretos(
      [
        { id: 'd1', timeS: 0, camera: cam(0), hour: 22, date: '2026-03-21', easing: 'linear' },
        { id: 'd2', timeS: 4, camera: cam(6), hour: 2, date: '2026-03-22', easing: 'linear' },
      ],
      { hourTrackEnabled: true },
    );
    const meioNoite = interpolarCameraEmTempo(kfs, 2);
    expect(meioNoite?.date).toBe('2026-03-22');
    expect(meioNoite?.hour).toBeCloseTo(0, 4);

    const anual = construirKeyframesDiretos(
      [
        { id: 'a1', timeS: 0, camera: cam(0), hour: 10, date: '2026-01-15', easing: 'linear' },
        { id: 'a2', timeS: 12, camera: cam(6), hour: 10, date: '2026-12-15', easing: 'linear' },
      ],
      { hourTrackEnabled: true },
    );
    const metade = interpolarCameraEmTempo(anual, 6);
    expect(metade?.hour).toBeCloseTo(10, 4);
    expect(metade?.date).toBe('2026-07-01');

    let dataAnterior = '2026-01-15';
    for (let i = 1; i <= 10; i += 1) {
      const t = (i * 12) / 11;
      const amostra = interpolarCameraEmTempo(anual, t);
      expect(amostra?.hour).toBeCloseTo(10, 6);
      expect(amostra?.date).toBeDefined();
      expect(amostra!.date! >= dataAnterior).toBe(true);
      dataAnterior = amostra!.date!;
    }
  });

  it('edita keyframes diretos (adicionar, mover, duracao, duplicar, reordenar, remover), importa cenas e estima exportacao', () => {
    const views: RenderSavedView[] = [
      { slot: 1, name: 'Sala', camera: cam(0), atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, timeOfDay: 10 } },
      { slot: 2, name: 'Varanda', camera: cam(10), atmosphere: { ...DEFAULT_RENDER_ATMOSPHERE, timeOfDay: 15 } },
    ];
    let list = converterCenasParaKeyframes(views, 4);
    expect(list).toHaveLength(2);
    expect(list[1]!.timeS).toBe(4);

    list = adicionarKeyframeDaCamera(list, cam(20), { name: 'Fundo', hour: 18, duracaoPadraoS: 3 });
    expect(list).toHaveLength(3);
    expect(list[2]!.timeS).toBe(7);

    // Tentar mover o ponto do meio para além dos vizinhos respeita margem mínima de 0,25 s
    list = moverTempoKeyframe(list, list[1]!.id, 99);
    expect(list[1]!.timeS).toBeCloseTo(6.75, 2);

    list = atualizarDuracaoTrecho(list, 0, 5);
    expect(list[1]!.timeS).toBeCloseTo(5, 2);

    list = duplicarKeyframe(list, list[1]!.id);
    expect(list).toHaveLength(4);

    const reord = reordenarKeyframe(list, 0, 1);
    expect(reord[0]!.name).toBe('Varanda');
    expect(reord[0]!.timeS).toBe(0);

    const removido = removerKeyframe(reord, reord[3]!.id);
    expect(removido).toHaveLength(3);

    const resolvidosDiretos = resolverKeyframesAtivos(views, { ...DEFAULT_RENDER_VIDEO, keyframes: removido });
    expect(resolvidosDiretos).toHaveLength(3);
    expect(duracaoTotalKeyframes(resolvidosDiretos)).toBeGreaterThan(0);

    const resolvidosLegado = resolverKeyframesAtivos(views, { ...DEFAULT_RENDER_VIDEO });
    expect(resolvidosLegado).toHaveLength(2);

    const est = estimarTempoExportacaoVideo({
      width: 1920,
      height: 1080,
      fps: 30,
      durationS: 8,
      quality: 'fast',
    });
    expect(est.totalFrames).toBe(240);
    expect(est.estimatedSeconds).toBeGreaterThan(0);
  });

  it('cameraPath projeta pontos 3D visiveis e oculta pontos atras da camera, amostra curva e desloca no plano da camera', () => {
    const viewCam = cam(0, -10, 2, 0);
    const frente = projetarPonto3D({ x: 0, y: 0, z: 2 }, viewCam, 800, 600);
    expect(frente.visible).toBe(true);
    expect(frente.x).toBeCloseTo(400, 1);
    expect(frente.y).toBeCloseTo(300, 1);

    const atras = projetarPonto3D({ x: 0, y: -20, z: 2 }, viewCam, 800, 600);
    expect(atras.visible).toBe(false);

    const kfs = construirKeyframesDiretos([
      { id: 'a', timeS: 0, camera: cam(0) },
      { id: 'b', timeS: 4, camera: cam(8) },
    ]);
    const amostras = amostrarCurvaCamera3D(kfs, 8);
    expect(amostras.length).toBeGreaterThanOrEqual(8);

    const movido = deslocarPontoNoPlanoDaCamera({ x: 0, y: 0, z: 2 }, 100, -50, viewCam, 800, 600);
    expect(movido.x).toBeGreaterThan(0);
    expect(movido.z).toBeGreaterThan(2);
  });
});
