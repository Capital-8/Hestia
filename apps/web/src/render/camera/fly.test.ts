/**
 * Voo livre (F1.12; `UI §6.2`): eixos da câmera, orientação limitada, velocidade suavizada e
 * multiplicadores `Shift`/`Alt` sem `Ctrl`.
 */

import { describe, expect, it } from 'vitest';
import {
  ajustarVelocidadeRoda,
  baseDaCamera,
  multiplicadorDeVelocidade,
  olhar,
  velocidadeSuavizada,
  voar,
  VELOCIDADE_PADRAO,
} from './fly.ts';
import { comprimento, distanciaOrbita, subtrair } from './orbit.ts';
import type { SceneCamera } from '@hestia/plugin-api';

const olhandoParaX: SceneCamera = {
  projection: 'perspective',
  position: { x: 0, y: 0, z: 0 },
  target: { x: 10, y: 0, z: 0 },
  up: { x: 0, y: 0, z: 1 },
  fovY: 0.8,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

describe('baseDaCamera', () => {
  it('frente/direita/cima formam uma base ortonormal', () => {
    const base = baseDaCamera(olhandoParaX);
    expect(base.frente.x).toBeCloseTo(1, 8);
    expect(base.direita.y).toBeCloseTo(-1, 8);
    expect(base.cima.z).toBeCloseTo(1, 8);
  });
});

describe('voar', () => {
  it('W anda para a frente na velocidade × tempo', () => {
    const depois = voar(olhandoParaX, { frente: 1, direita: 0, cima: 0 }, 1, 3);
    expect(depois.position.x).toBeCloseTo(3, 8);
    expect(depois.target.x).toBeCloseTo(13, 8);
    expect(depois.position.y).toBeCloseTo(0, 8);
  });

  it('A/D andam nos eixos locais e Q/E no Z do mundo', () => {
    const direita = voar(olhandoParaX, { frente: 0, direita: 1, cima: 0 }, 1, 2);
    expect(direita.position.y).toBeCloseTo(-2, 8);
    const cima = voar(olhandoParaX, { frente: 0, direita: 0, cima: 1 }, 1, 2);
    expect(cima.position.z).toBeCloseTo(2, 8);
  });

  it('sem eixo pressionado não move (sem inércia)', () => {
    expect(voar(olhandoParaX, { frente: 0, direita: 0, cima: 0 }, 1, 3)).toBe(olhandoParaX);
    expect(voar(olhandoParaX, { frente: 1, direita: 0, cima: 0 }, 0, 3)).toBe(olhandoParaX);
  });

  it('a velocidade base padrão é 3 m/s', () => {
    expect(VELOCIDADE_PADRAO).toBe(3);
    expect(multiplicadorDeVelocidade(false, false)).toBe(1);
    expect(multiplicadorDeVelocidade(true, false)).toBe(4);
    expect(multiplicadorDeVelocidade(false, true)).toBe(0.3);
    expect(multiplicadorDeVelocidade(false, false, true)).toBe(0.25);
  });
});

describe('olhar', () => {
  it('gira mantendo a distância ao alvo e limita a elevação', () => {
    const antes = comprimento(subtrair(olhandoParaX.target, olhandoParaX.position));
    const depois = olhar(olhandoParaX, Math.PI / 3, 100);
    const direcao = subtrair(depois.target, depois.position);
    expect(comprimento(direcao)).toBeCloseTo(antes, 8);
    expect(Math.asin(direcao.z / comprimento(direcao))).toBeLessThan(Math.PI / 2);
  });

  it('yaw de ±π/2 troca a direção sem degenerar', () => {
    const depois = olhar(olhandoParaX, Math.PI / 2, 0);
    expect(depois.target.y).toBeCloseTo(10, 6);
    expect(depois.target.x).toBeCloseTo(0, 6);
  });
});

describe('velocidade', () => {
  it('suaviza em ~150 ms e converge para o alvo', () => {
    expect(velocidadeSuavizada(0, 3, 0)).toBe(0);
    const meio = velocidadeSuavizada(0, 3, 150);
    expect(meio).toBeGreaterThan(1.5);
    expect(meio).toBeLessThan(2.2);
    expect(velocidadeSuavizada(0, 3, 10_000)).toBeCloseTo(3, 6);
  });

  it('roda ajusta a base dentro dos limites e não vira zero/negativo', () => {
    expect(ajustarVelocidadeRoda(3, -100_000)).toBeLessThanOrEqual(100);
    expect(ajustarVelocidadeRoda(3, 100_000)).toBeGreaterThanOrEqual(0.1);
    expect(ajustarVelocidadeRoda(3, 0)).toBeCloseTo(3, 8);
  });

  it('distância de órbita é reaproveitada para manter a pose', () => {
    expect(distanciaOrbita(olhandoParaX)).toBeCloseTo(10, 8);
  });
});
