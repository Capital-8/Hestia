/**
 * Órbita da câmera (F1.12; `UI §6.1`): distância preservada, limites de zoom/elevação e
 * enquadramento sem tocar no projeto.
 */

import { describe, expect, it } from 'vitest';
import { applyDelta } from '@hestia/plugin-api';
import { FOLGA_DO_ZOOM } from '@hestia/render';
import {
  CacheCaixas,
  caixaDaCena,
  cameraInicial,
  cameraPadrao,
  centroDaCaixa,
  comprimento,
  diagonalDaCaixa,
  distanciaOrbita,
  enquadrarCaixa,
  orbitar,
  panOrbita,
  subtrair,
  zoomOrbita,
} from './orbit.ts';
import { CAMERA_TESTE, cenaDeTeste } from '../session/testkit.ts';

const caixa = { min: { x: -5, y: -5, z: 0 }, max: { x: 5, y: 5, z: 10 } };

describe('caixaDaCena', () => {
  it('aplica a transform da entidade e cobre o modelo', () => {
    const encontrada = caixaDaCena(cenaDeTeste())!;
    expect(encontrada.min).toEqual({ x: 0, y: 0, z: 0 });
    expect(encontrada.max).toEqual({ x: 10, y: 10, z: 0 });
    expect(diagonalDaCaixa(encontrada)).toBeCloseTo(Math.hypot(10, 10), 8);
  });

  it('projeto sem malha não tem caixa', () => {
    expect(caixaDaCena({ entities: [] })).toBeNull();
  });

  it('cacheia por mesh.hash: um delta só recalcula malhas novas (M3)', () => {
    const cache = new CacheCaixas();
    const cena = cenaDeTeste();
    expect(caixaDaCena(cena, cache)).not.toBeNull();
    expect(cache.faltas).toBe(1);
    expect(cache.acertos).toBe(0);

    const delta = { baseRevision: 3, revision: 4, ops: [{ op: 'entity.update' as const, entity: { ...cena.entities[0]! } }] };
    const proxima = applyDelta(cena, delta);
    expect(proxima).not.toBe('resync');
    if (proxima !== 'resync') {
      expect(caixaDaCena(proxima, cache)).not.toBeNull();
      expect(cache.faltas).toBe(1);
      expect(cache.acertos).toBe(1);
    }

    const nova = cenaDeTeste();
    nova.entities = [{ ...cena.entities[0]!, id: 'parede-2', mesh: { ...cena.entities[0]!.mesh!, hash: `blake3:${'b'.repeat(64)}` } }];
    expect(caixaDaCena(nova, cache)).not.toBeNull();
    expect(cache.faltas).toBe(2);
  });

  it('limita o cache e reinicia os contadores ao limpar', () => {
    const cache = new CacheCaixas(1);
    const cena = cenaDeTeste();
    caixaDaCena(cena, cache);
    const outra = cenaDeTeste();
    outra.entities = [{ ...cena.entities[0]!, mesh: { ...cena.entities[0]!.mesh!, hash: `blake3:${'c'.repeat(64)}` } }];
    caixaDaCena(outra, cache);
    expect(cache.faltas).toBe(2);
    cache.limpar();
    expect(cache.faltas).toBe(0);
    expect(cache.acertos).toBe(0);
  });
});

describe('orbitar', () => {
  it('mantém a distância ao pivô e normaliza o up', () => {
    const antes = distanciaOrbita(CAMERA_TESTE);
    const depois = orbitar(CAMERA_TESTE, 40, -25);
    expect(distanciaOrbita(depois)).toBeCloseTo(antes, 8);
    expect(depois.target).toEqual(CAMERA_TESTE.target);
    expect(depois.up).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('limita a elevação antes do polo', () => {
    const quasePolo = orbitar(CAMERA_TESTE, 0, 100_000);
    const direcao = subtrair(quasePolo.position, quasePolo.target);
    const elevacao = Math.asin(direcao.z / comprimento(direcao));
    expect(elevacao).toBeLessThan(Math.PI / 2);
    expect(elevacao).toBeGreaterThan(1.5);
  });
});

describe('panOrbita', () => {
  it('desloca alvo e posição juntos, preservando a distância', () => {
    const depois = panOrbita(CAMERA_TESTE, 120, 60, 1080);
    const deslocamentoAlvo = subtrair(depois.target, CAMERA_TESTE.target);
    const deslocamentoCamera = subtrair(depois.position, CAMERA_TESTE.position);
    expect(deslocamentoAlvo.x).toBeCloseTo(deslocamentoCamera.x, 8);
    expect(deslocamentoAlvo.y).toBeCloseTo(deslocamentoCamera.y, 8);
    expect(deslocamentoAlvo.z).toBeCloseTo(deslocamentoCamera.z, 8);
    expect(comprimento(deslocamentoAlvo)).toBeGreaterThan(0);
    expect(distanciaOrbita(depois)).toBeCloseTo(distanciaOrbita(CAMERA_TESTE), 8);
  });

  it('altura inválida do viewport não move nada', () => {
    expect(panOrbita(CAMERA_TESTE, 10, 10, 0)).toBe(CAMERA_TESTE);
  });
});

describe('zoomOrbita', () => {
  it('aproxima/afasta e nunca atravessa o near plane', () => {
    const perto = zoomOrbita(CAMERA_TESTE, -1_000_000);
    expect(distanciaOrbita(perto)).toBeGreaterThanOrEqual(CAMERA_TESTE.near * 2);
    const longe = zoomOrbita(CAMERA_TESTE, 1_000_000, { distanciaMax: 50 });
    expect(distanciaOrbita(longe)).toBeCloseTo(50, 8);
  });

  it('para na folga diante de uma parede e atravessa no passo seguinte (passoDoZoom)', () => {
    const d0 = distanciaOrbita(CAMERA_TESTE);
    const antes = zoomOrbita(CAMERA_TESTE, -100_000, { distanciaObstaculo: 4 });
    expect(d0 - distanciaOrbita(antes)).toBeCloseTo(4 - FOLGA_DO_ZOOM, 6);
    expect(antes.target).toEqual(CAMERA_TESTE.target);

    const depois = zoomOrbita(antes, -120, { distanciaObstaculo: FOLGA_DO_ZOOM });
    // Atravessou a parede: câmera avança além da face e o alvo acompanha à frente (2 m).
    expect(distanciaOrbita(depois)).toBeCloseTo(2, 6);
    expect(depois.target).not.toEqual(CAMERA_TESTE.target);
  });

  it('avança o alvo quando o alvo estava mais perto que a parede e volta para fora com mesmo N de passos', () => {
    // Parede em x = 0 (face externa em x = -0.1, face interna em x = 0.1), parede oposta em x = 8.
    const paredeExternaX = -0.1;
    const paredeOpostaX = 8.0;
    const obstaculoEm = (posX: number): number => (posX < paredeExternaX ? paredeExternaX - posX : paredeOpostaX - posX);
    let cam = {
      ...CAMERA_TESTE,
      position: { x: -2.0, y: 0, z: 1.6 },
      target: { x: -1.4, y: 0, z: 1.6 }, // alvo a 0.6 m, mais perto que a parede (1.9 m)
    };
    let atravessou = false;
    let passos = 0;
    for (let i = 0; i < 20 && !atravessou; i += 1) {
      const obst = obstaculoEm(cam.position.x);
      const posAntesX = cam.position.x;
      cam = zoomOrbita(cam, -120, { distanciaObstaculo: obst, distanciaMin: 0.2 });
      expect(cam.position.x).toBeGreaterThan(posAntesX);
      passos += 1;
      if (cam.position.x > paredeExternaX) atravessou = true;
    }
    expect(atravessou).toBe(true);
    expect(cam.position.x).toBeGreaterThan(0.1);
    for (let i = 0; i < passos; i += 1) {
      cam = zoomOrbita(cam, 120, { distanciaObstaculo: obstaculoEm(cam.position.x), distanciaMin: 0.2 });
    }
    expect(cam.position.x).toBeLessThan(paredeExternaX);
    expect(Math.abs(cam.position.x - -2.0)).toBeLessThan(1.0);
  });
});

describe('enquadrar e repor', () => {
  it('F centraliza o alvo e cabe a caixa no FOV', () => {
    const enquadrada = enquadrarCaixa(CAMERA_TESTE, caixa, 16 / 9);
    expect(enquadrada.target).toEqual(centroDaCaixa(caixa));
    const distancia = distanciaOrbita(enquadrada);
    const necessaria = diagonalDaCaixa(caixa) / 2 / Math.tan(enquadrada.fovY / 2);
    expect(distancia).toBeGreaterThanOrEqual(necessaria);
  });

  it('cameraInicial/Home é determinística e olha para o centro', () => {
    const inicial = cameraInicial(caixa);
    expect(inicial.target).toEqual(centroDaCaixa(caixa));
    expect(cameraInicial(caixa)).toEqual(inicial);
    expect(distanciaOrbita(inicial)).toBeGreaterThan(0);
    expect(cameraPadrao(null).up).toEqual({ x: 0, y: 0, z: 1 });
  });
});
