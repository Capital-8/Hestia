/**
 * Metadados das capturas (W35b) com valores literais: o que é gravado/relido, o patch do
 * "Refazer este render" e o filtro por vista salva. Nenhum valor é calculado pelo código testado.
 */

import { describe, expect, it } from 'vitest';
import type { RenderCamera, RenderSettings } from '@hestia/plugin-api';
import type { RenderSavedView } from '@hestia/model';
import {
  criarMetadadosCaptura,
  normalizarMetadados,
  patchDeRefazer,
  cameraDeMetadados,
  slotDeVistaDaCamera,
  vistasDisponiveis,
  filtrarPorVista,
  METADADOS_VERSAO,
  type MetadadosCaptura,
} from './metadados.ts';

const CAMERA: RenderCamera = {
  projection: 'perspective',
  position: { x: 1.5, y: -2.25, z: 1.6 },
  target: { x: 0, y: 0, z: 1.2 },
  up: { x: 0, y: 0, z: 1 },
  fovY: 1.0471975511965976,
  orthoHeight: 0,
  near: 0.05,
  far: 500,
};

const SETTINGS = {
  version: 1,
  atmosphere: {
    timeOfDay: 18.5,
    date: '2026-11-26',
    timeZone: -3,
    latitude: -23.55,
    longitude: -46.63,
    trueNorthOffset: 12,
    clouds: {
      auto: false,
      density: 0.4,
      variety: 0.5,
      cirrus: 0.3,
      contrails: 0,
      baseHeight: 1200,
      thickness: 800,
      offsetX: 0,
      offsetZ: 0,
    },
  },
  quality: {
    capture: 'capture',
    atmosphere: 'high',
    shadows: 'high',
    denoise: false,
    preview: 'balanced',
    temporalAA: true,
  },
} as unknown as RenderSettings;

const OUTPUT = { width: 3840, height: 2160, samples: 64, formats: ['png'] };

const metadados = (extra: Partial<MetadadosCaptura> = {}): MetadadosCaptura => ({
  ...criarMetadadosCaptura({
    camera: CAMERA,
    settings: SETTINGS,
    output: OUTPUT,
    imagem: 'render-20261126-183000.png',
    formato: 'png',
    criadoEmEpochMs: 1_795_435_200_000,
    projetoNome: 'Casa da Praça',
    vistaSlot: 3,
  }),
  ...extra,
});

const VISTA: RenderSavedView = {
  slot: 3,
  camera: {
    projection: 'perspective',
    position: { x: 1.5, y: -2.25, z: 1.6 },
    target: { x: 0, y: 0, z: 1.2 },
    up: { x: 0, y: 0, z: 1 },
    fovY: 1.0471975511965976,
    orthoHeight: 0,
    near: 0.05,
    far: 500,
  },
};

describe('criarMetadadosCaptura', () => {
  it('grava pose, data/hora/local do sol, nuvens, qualidade/amostras e resolução', () => {
    const meta = metadados();
    expect(meta.versao).toBe(METADADOS_VERSAO);
    expect(meta.versao).toBe(1);
    expect(meta.criadoEmEpochMs).toBe(1_795_435_200_000);
    expect(meta.imagem).toBe('render-20261126-183000.png');
    expect(meta.formato).toBe('png');
    expect(meta.resolucao).toEqual({ largura: 3840, altura: 2160 });
    expect(meta.camera.position).toEqual({ x: 1.5, y: -2.25, z: 1.6 });
    expect(meta.camera.fovY).toBe(1.0471975511965976);
    expect(meta.atmosfera).toEqual({
      date: '2026-11-26',
      timeOfDay: 18.5,
      timeZone: -3,
      latitude: -23.55,
      longitude: -46.63,
      trueNorthOffset: 12,
    });
    expect(meta.nuvens).toEqual({
      auto: false,
      density: 0.4,
      variety: 0.5,
      cirrus: 0.3,
      contrails: 0,
      baseHeight: 1200,
      thickness: 800,
      offsetX: 0,
      offsetZ: 0,
    });
    expect(meta.qualidade).toEqual({
      capture: 'capture',
      atmosphere: 'high',
      shadows: 'high',
      denoise: false,
      samples: 64,
      preview: 'balanced',
      temporalAA: true,
    });
    expect(meta.vista).toEqual({ slot: 3 });
    expect(meta.projetoNome).toBe('Casa da Praça');
  });

  it('sem vista salva não inventa slot', () => {
    const meta = criarMetadadosCaptura({
      camera: CAMERA,
      settings: SETTINGS,
      output: OUTPUT,
      imagem: 'a.png',
      formato: 'png',
      criadoEmEpochMs: 1,
      projetoNome: 'Sem vista',
    });
    expect(meta.vista).toBeUndefined();
    expect(JSON.stringify(meta)).not.toContain('"vista"');
  });
});

describe('normalizarMetadados', () => {
  it('relê o JSON que o host devolve (round-trip pelo texto)', () => {
    const meta = metadados();
    const lido = normalizarMetadados(JSON.parse(JSON.stringify(meta)));
    expect(lido).toEqual(meta);
  });

  it('recusa objeto sem os campos essenciais em vez de inventar valores', () => {
    expect(normalizarMetadados(null)).toBeNull();
    expect(normalizarMetadados({})).toBeNull();
    expect(normalizarMetadados({ ...metadados(), camera: null })).toBeNull();
    expect(normalizarMetadados({ ...metadados(), resolucao: { largura: 0, altura: 2160 } })).not.toBeNull();
    expect(normalizarMetadados({ ...metadados(), vista: { slot: 99 } })?.vista).toBeUndefined();
  });
});

describe('patchDeRefazer', () => {
  it('restaura atmosfera/nuvens, qualidade e resolução/amostras com valores literais', () => {
    expect(patchDeRefazer(metadados())).toEqual({
      atmosphere: {
        date: '2026-11-26',
        timeOfDay: 18.5,
        timeZone: -3,
        latitude: -23.55,
        longitude: -46.63,
        trueNorthOffset: 12,
        clouds: {
          auto: false,
          density: 0.4,
          variety: 0.5,
          cirrus: 0.3,
          contrails: 0,
          baseHeight: 1200,
          thickness: 800,
          offsetX: 0,
          offsetZ: 0,
        },
      },
      quality: { atmosphere: 'high', shadows: 'high', capture: 'capture', denoise: false },
      output: { width: 3840, height: 2160, samples: 64, formats: ['png'] },
    });
  });

  it('descarta valores fora do schema (o comando normaliza de novo)', () => {
    const invalido = metadados();
    invalido.qualidade.atmosphere = 'impossivel';
    invalido.qualidade.samples = 7;
    invalido.formato = 'jpg';
    expect(patchDeRefazer(invalido)).toEqual({
      atmosphere: expect.objectContaining({ timeOfDay: 18.5 }),
      quality: { shadows: 'high', capture: 'capture', denoise: false },
      output: { width: 3840, height: 2160 },
    });
  });
});

describe('cameraDeMetadados', () => {
  it('reconstrói a pose e copia os vetores (sem compartilhar objetos)', () => {
    const camera = cameraDeMetadados(metadados());
    expect(camera).toEqual(CAMERA);
    expect(camera?.position).not.toBe(metadados().camera.position);
    expect(cameraDeMetadados(null)).toBeNull();
  });
});

describe('vista salva (filtro da galeria)', () => {
  it('encontra o slot pela pose e não confunde uma pose diferente', () => {
    expect(slotDeVistaDaCamera([VISTA], CAMERA)).toBe(3);
    expect(slotDeVistaDaCamera([], CAMERA)).toBeNull();
    expect(slotDeVistaDaCamera([VISTA], { ...CAMERA, position: { x: 9, y: 9, z: 9 } })).toBeNull();
  });

  it('lista os slots disponíveis e filtra por vista/sem vista, mantendo a ordem', () => {
    const lista = [
      { metadados: metadados({ imagem: 'a.png' }) },
      { metadados: metadados({ imagem: 'b.png', vista: undefined }) },
      { metadados: metadados({ imagem: 'c.png', vista: { slot: 1 } }) },
    ];
    expect(vistasDisponiveis(lista)).toEqual([1, 3]);
    expect(filtrarPorVista(lista, 'todas').map((c) => c.metadados?.imagem)).toEqual(['a.png', 'b.png', 'c.png']);
    expect(filtrarPorVista(lista, 3).map((c) => c.metadados?.imagem)).toEqual(['a.png']);
    expect(filtrarPorVista(lista, 1).map((c) => c.metadados?.imagem)).toEqual(['c.png']);
    expect(filtrarPorVista(lista, 'sem').map((c) => c.metadados?.imagem)).toEqual(['b.png']);
    expect(lista.map((c) => c.metadados?.imagem)).toEqual(['a.png', 'b.png', 'c.png']);
  });
});
