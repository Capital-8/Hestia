/**
 * Dados mínimos para os testes da sessão (F1.12). Não é produção: nenhum arquivo de `session/`
 * importa este módulo fora dos `*.test.ts`.
 */

import type { RenderCamera, RenderSettings, SceneSnapshot } from '@hestia/plugin-api';

export const CAMERA_TESTE: RenderCamera = {
  projection: 'perspective',
  target: { x: 0, y: 0, z: 0 },
  position: { x: 12, y: -18, z: 10 },
  up: { x: 0, y: 0, z: 1 },
  fovY: (50 * Math.PI) / 180,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

export const SETTINGS_TESTE: RenderSettings = {
  version: 1,
  atmosphere: {
    timeOfDay: 14,
    date: '2026-03-21',
    timeZone: -3,
    latitude: -23.55,
    longitude: -46.63,
    trueNorthOffset: 0,
    sun: { intensity: 1, moonIntensity: 1, moonSize: 1, starBrightness: 1 },
    clouds: { density: 0.4, variety: 0.5, cirrus: 0.3, contrails: 0, baseHeight: 1200, thickness: 800, offsetX: 0, offsetZ: 0 },
    wind: { strength: 0.3, direction: 0 },
    fog: { density: 0, height: 50, steps: 0 },
    sky: {
      mode: 'cubemap',
      updateInterval: 0.1,
      horizonPlate: 'off',
      horizonRotation: 0,
      skybox: { file: null, rotation: 0, brightness: 1, sunFromBrightest: true },
    },
    exposure: { auto: true, target: 0.18, ev: 0, adaptationSpeed: 2 },
    grade: {
      autoContrast: false,
      saturation: 1,
      colorTemperature: 6500,
      colorTemperatureStrength: 0,
      vignette: 0,
      bloom: 0.1,
      lensFlare: 0.1,
      chromaticAberration: 0,
    },
  },
  quality: {
    preview: 'balanced',
    atmosphere: 'high',
    shadows: 'high',
    textures: 'auto',
    capture: 'capture',
    denoise: false,
    temporalAA: true,
    maxFps: 60,
  },
  shadows: { enabled: true, quality: 'high', sharpness: 0.5, cloudShadow: true },
  ground: { mode: 'project', color: '#9d9c96', roughness: 0.95 },
};

export function cenaDeTeste(revisao = 3): SceneSnapshot {
  return {
    projectId: 'proj-teste',
    projectName: 'Teste F1.12',
    revision: revisao,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities: [
      {
        id: 'parede-1',
        kind: 'wall',
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        mesh: {
          vertexCount: 3,
          indexCount: 3,
          positions: [0, 0, 0, 10, 0, 0, 0, 10, 0],
          indices: [0, 1, 2],
          groups: [{ start: 0, count: 3, materialId: null }],
          hash: 'blake3:' + 'a'.repeat(64),
        },
        visible: true,
      },
    ],
    materials: [],
    textures: [],
    camera: CAMERA_TESTE,
    overrides: {},
  };
}
