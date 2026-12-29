/**
 * Navegação livre estilo Enscape (W28-C1): tabela de gestos e matemática pura.
 *
 * Valores literais: 100 px de olhar a 0,003 rad/px = 0,3 rad; 90° de órbita preserva a distância
 * ao pivô; a roda anda 1,2 m num ponto a 10 m com `deltaY = −100` (0,0012 × 10 × 100).
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { comprimento, subtrair } from './orbit.ts';
import {
  FATOR_LENTO,
  FATOR_RAPIDO,
  GIRO_SETAS_RAD_S,
  NAVEGACAO_ENSCAPE,
  OLHAR,
  ORBITAR,
  PIVO_SEM_ACERTO_M,
  RODA,
  orbitarEmTornoDeAngulo,
  orbitarNoPonto,
  panNaTela,
  passoRoda,
  slotDeTecla,
} from './navegacao.ts';

const camera: SceneCamera = {
  projection: 'perspective',
  position: { x: 0, y: -4, z: 2 },
  target: { x: 0, y: 0, z: 2 },
  up: { x: 0, y: 0, z: 1 },
  fovY: 0.8,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

describe('NAVEGACAO_ENSCAPE', () => {
  it('lista os gestos na ordem de leitura com os botões/teclas canônicos', () => {
    expect(NAVEGACAO_ENSCAPE.map((regra) => regra.id)).toEqual([
      'olhar',
      'orbitar',
      'pan',
      'roda',
      'andar',
      'caminhada',
      'setas',
      'q/e',
      'velocidade',
      'enquadrar',
      'home',
      'ponto',
      'vista-salvar',
      'vista-ir',
      'escapar',
    ]);
    expect(OLHAR.botao).toBe(0);
    expect(ORBITAR.botao).toBe(2);
    expect(ORBITAR.distanciaSemAcerto).toBe(10);
    expect(NAVEGACAO_ENSCAPE.find((regra) => regra.id === 'pan')?.botao).toBe(1);
    expect(NAVEGACAO_ENSCAPE.find((regra) => regra.id === 'andar')?.teclas).toEqual(['W', 'A', 'S', 'D']);
    // W28-C2: a barra de espaço alterna voo e caminhada.
    expect(NAVEGACAO_ENSCAPE.find((regra) => regra.id === 'caminhada')?.teclas).toEqual(['Espaço']);
    expect(PIVO_SEM_ACERTO_M).toBe(10);
  });

  it('Shift ×4, Ctrl ×0,25 e setas a 1,6 rad/s vêm da tabela', () => {
    expect(FATOR_RAPIDO).toBe(4);
    expect(FATOR_LENTO).toBe(0.25);
    expect(GIRO_SETAS_RAD_S).toBe(1.6);
    expect(RODA.fracaoRoda).toBe(0.0012);
  });
});

describe('orbitarEmTornoDeAngulo', () => {
  it('90° mantém a distância ao pivô e põe o alvo no ponto', () => {
    const pivo = { x: 0, y: 0, z: 2 };
    const depois = orbitarEmTornoDeAngulo(camera, pivo, Math.PI / 2, 0);
    expect(comprimento(subtrair(depois.position, pivo))).toBeCloseTo(4, 10);
    expect(depois.position.x).toBeCloseTo(4, 10);
    expect(depois.position.y).toBeCloseTo(0, 10);
    expect(depois.position.z).toBeCloseTo(2, 10);
    expect(depois.target).toEqual(pivo);
    expect(comprimento(subtrair(depois.position, camera.position))).toBeCloseTo(Math.hypot(4, 4), 10);
  });

  it('arrasto de 261,79938779914943 px dá exatamente 90° (0,006 rad/px)', () => {
    const pivo = { x: 0, y: 0, z: 2 };
    const depois = orbitarNoPonto(camera, pivo, -261.79938779914943, 0);
    expect(depois.position.x).toBeCloseTo(4, 9);
    expect(depois.position.y).toBeCloseTo(0, 9);
  });

  it('limita a elevação a ±89° sem degenerar o up', () => {
    const depois = orbitarEmTornoDeAngulo(camera, { x: 0, y: 0, z: 2 }, 0, 10);
    const elevacao = Math.asin((depois.position.z - 2) / comprimento(subtrair(depois.position, { x: 0, y: 0, z: 2 })));
    expect(elevacao).toBeCloseTo((89 * Math.PI) / 180, 6);
    expect(depois.up).toEqual({ x: 0, y: 0, z: 1 });
  });
});

describe('passoRoda', () => {
  it('aproxima 1,2 m de um ponto a 10 m com deltaY −100', () => {
    expect(passoRoda(10, -100)).toBeCloseTo(1.2, 12);
    expect(passoRoda(10, 100)).toBeCloseTo(-1.2, 12);
  });

  it('para diante do ponto (a 4 m, deltaY enorme anda 3,75 m) e o passo seguinte atravessa a parede', () => {
    expect(passoRoda(4, -100_000)).toBeCloseTo(3.75, 12);
    expect(passoRoda(0.25, -100)).toBeCloseTo(0.6, 12);
    expect(passoRoda(0.1, -100)).toBeCloseTo(0.45, 12);
  });

  it('perto da parede o passo não morre: 15 cm por clique, para a frente e para trás', () => {
    expect(passoRoda(0.6, -100)).toBeCloseTo(0.15, 12);
    expect(passoRoda(0.25, 100)).toBeCloseTo(-0.15, 12);
    expect(passoRoda(0.05, 100)).toBeCloseTo(-0.15, 12);
    expect(passoRoda(0.05, 0)).toBe(0);
  });
});

describe('panNaTela', () => {
  it('usa a distância do ponto: 100 px a 4 m com fov 0,8 e 1080 px', () => {
    const depois = panNaTela(camera, 100, 0, 4, 1080);
    expect(depois.position.x).toBeCloseTo(-0.3131801620, 8);
    expect(depois.position.y).toBeCloseTo(-4, 10);
    expect(depois.target.x).toBeCloseTo(-0.3131801620, 8);
  });
});

describe('olhar em volta', () => {
  it('100 px a 0,003 rad/px giram 0,3 rad no lugar', () => {
    expect(OLHAR.sensibilidadePx).toBe(0.003);
    expect(100 * (OLHAR.sensibilidadePx ?? 0)).toBeCloseTo(0.3, 12);
  });
});

describe('slotDeTecla', () => {
  it('só os dígitos 1…9 são slots de vista', () => {
    expect(slotDeTecla('1')).toBe(1);
    expect(slotDeTecla('9')).toBe(9);
    expect(slotDeTecla('0')).toBeNull();
    expect(slotDeTecla('10')).toBeNull();
    expect(slotDeTecla('a')).toBeNull();
  });
});
