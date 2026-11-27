/**
 * Gestos da navegação livre (W28-C1): olhar, orbitar no ponto, pan, roda e andar.
 *
 * Valores literais: olhar 100 px = 0,3 rad; órbita de −261,79938779914943 px = 90° em torno do
 * ponto (0,−1,2) mantendo 4 m; pan de 100 px a 4 m = 0,313180162 m; roda de −100 num ponto a 4 m
 * anda 0,48 m; ponto a 10 m anda 1,2 m.
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera, SceneSnapshot } from '@hestia/plugin-api';
import { NavegacaoLivre } from './navegacaoLivre.ts';
import { comprimento, subtrair } from './orbit.ts';
import { CAMERA_TESTE } from '../session/testkit.ts';

/** Cubo de −1..1 deslocado para z = 2 (o mesmo plano da câmera de teste). */
function cenaCubo(): SceneSnapshot {
  return {
    projectId: 'p',
    projectName: 'Livre',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities: [
      {
        id: 'cubo',
        kind: 'box',
        transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 2, 1],
        visible: true,
        mesh: {
          vertexCount: 8,
          indexCount: 36,
          positions: [
            -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1,
            -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1,
          ],
          indices: [
            0, 1, 2, 0, 2, 3,
            4, 6, 5, 4, 7, 6,
            0, 4, 5, 0, 5, 1,
            3, 2, 6, 3, 6, 7,
            0, 3, 7, 0, 7, 4,
            1, 5, 6, 1, 6, 2,
          ],
          groups: [{ start: 0, count: 36, materialId: null }],
          hash: 'blake3:livre',
        },
      },
    ],
    materials: [],
    textures: [],
    camera: CAMERA_TESTE,
    overrides: {},
  };
}

const CAMERA_INICIAL: SceneCamera = {
  projection: 'perspective',
  position: { x: 0, y: -5, z: 2 },
  target: { x: 0, y: 0, z: 2 },
  up: { x: 0, y: 0, z: 1 },
  fovY: 0.8,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

const SEM_MODIFICADORES = { shift: false, alt: false, ctrl: false };

function montar(cena: SceneSnapshot | null = cenaCubo()): {
  livre: NavegacaoLivre;
  camera: () => SceneCamera;
  chamadas: () => number;
} {
  let camera = CAMERA_INICIAL;
  let chamadas = 0;
  const livre = new NavegacaoLivre({
    camera: () => camera,
    cena: () => cena,
    aoCamera: (nova) => {
      camera = nova;
      chamadas += 1;
    },
    coordenada: (evento) => ({ x: evento.clientX, y: evento.clientY }),
    largura: () => 1920,
    altura: () => 1080,
    piso: {},
    agora: () => 0,
  });
  return { livre, camera: () => camera, chamadas: () => chamadas };
}

const direcao = (camera: SceneCamera): { azimute: number; elevacao: number } => {
  const bruto = subtrair(camera.target, camera.position);
  return {
    azimute: Math.atan2(bruto.y, bruto.x),
    elevacao: Math.asin(bruto.z / comprimento(bruto)),
  };
};

describe('olhar em volta (botão esquerdo)', () => {
  it('100 px giram 0,3 rad no lugar, sem mexer na posição', () => {
    const t = montar();
    t.livre.iniciar(0, 960, 540);
    t.livre.mover(1060, 540);
    t.livre.soltar();
    t.livre.quadro(16, new Set(), SEM_MODIFICADORES, 3);
    expect(t.camera().position).toEqual(CAMERA_INICIAL.position);
    expect(direcao(t.camera()).azimute).toBeCloseTo(Math.PI / 2 - 0.3, 10);
    expect(direcao(t.camera()).elevacao).toBeCloseTo(0, 10);
  });

  it('pitch satura em ±89° e não inverte a câmera', () => {
    const t = montar();
    t.livre.iniciar(0, 960, 540);
    t.livre.mover(960, -100_000);
    t.livre.soltar();
    t.livre.quadro(16, new Set(), SEM_MODIFICADORES, 3);
    expect(direcao(t.camera()).elevacao).toBeCloseTo((89 * Math.PI) / 180, 8);
  });
});

describe('orbitar no ponto sob o mouse (botão direito)', () => {
  it('90° em torno de (0,−1,2) mantém 4 m e põe o alvo no pivô', () => {
    const t = montar();
    t.livre.iniciar(2, 960, 540);
    t.livre.mover(960 - 261.79938779914943, 540);
    t.livre.soltar();
    t.livre.quadro(16, new Set(), SEM_MODIFICADORES, 3);
    const pivô = { x: 0, y: -1, z: 2 };
    expect(comprimento(subtrair(t.camera().position, pivô))).toBeCloseTo(4, 8);
    expect(t.camera().position.x).toBeCloseTo(4, 8);
    expect(t.camera().position.y).toBeCloseTo(-1, 8);
    expect(t.camera().target).toEqual(pivô);
  });

  it('sem acerto usa o ponto a 10 m à frente', () => {
    const t = montar(null);
    t.livre.iniciar(2, 960, 540);
    t.livre.mover(960 - 261.79938779914943, 540);
    t.livre.soltar();
    t.livre.quadro(16, new Set(), SEM_MODIFICADORES, 3);
    expect(t.camera().target).toEqual({ x: 0, y: 5, z: 2 });
    expect(comprimento(subtrair(t.camera().position, { x: 0, y: 5, z: 2 }))).toBeCloseTo(10, 8);
  });
});

describe('pan (botão do meio)', () => {
  it('100 px a 4 m movem 0,313180162 m no plano da tela', () => {
    const t = montar();
    t.livre.iniciar(1, 960, 540);
    t.livre.mover(1060, 540);
    t.livre.soltar();
    t.livre.quadro(16, new Set(), SEM_MODIFICADORES, 3);
    expect(t.camera().position.x).toBeCloseTo(-0.3131801620, 8);
    expect(t.camera().position.y).toBeCloseTo(-5, 8);
    expect(t.camera().target.x).toBeCloseTo(-0.3131801620, 8);
  });
});

describe('roda anda na direção do mouse', () => {
  it('ponto a 4 m: deltaY −100 anda 0,48 m e para antes do ponto', () => {
    const t = montar();
    t.livre.roda(-100, 960, 540);
    expect(t.camera().position.y).toBeCloseTo(-4.52, 10);
  });

  it('deltaY enorme para a 0,25 m do ponto (4 − 0,25 = 3,75 m)', () => {
    const t = montar();
    t.livre.roda(-100_000, 960, 540);
    expect(t.camera().position.y).toBeCloseTo(-1.25, 8);
  });

  it('sem cena usa 10 m: deltaY −100 anda 1,2 m', () => {
    const t = montar(null);
    t.livre.roda(-100, 960, 540);
    expect(t.camera().position.y).toBeCloseTo(-3.8, 10);
  });
});

describe('teclado sempre ativo', () => {
  it('W anda para a frente com suavização e Shift ×4 / Ctrl ×0,25', () => {
    const normal = montar();
    normal.livre.quadro(1000, new Set(['w']), SEM_MODIFICADORES, 3);
    expect(normal.camera().position.y - CAMERA_INICIAL.position.y).toBeCloseTo(3, 8);

    const rapido = montar();
    rapido.livre.quadro(1000, new Set(['w']), { ...SEM_MODIFICADORES, shift: true }, 3);
    expect(rapido.camera().position.y - CAMERA_INICIAL.position.y).toBeCloseTo(12, 8);

    const lento = montar();
    lento.livre.quadro(1000, new Set(['w']), { ...SEM_MODIFICADORES, ctrl: true }, 3);
    expect(lento.camera().position.y - CAMERA_INICIAL.position.y).toBeCloseTo(0.75, 8);
  });

  it('E sobe e Q nunca desce abaixo do piso de 0,3 m', () => {
    const sobe = montar();
    sobe.livre.quadro(1000, new Set(['e']), SEM_MODIFICADORES, 3);
    expect(sobe.camera().position.z).toBeCloseTo(5, 8);

    const desce = montar();
    desce.livre.quadro(1000, new Set(['q']), SEM_MODIFICADORES, 3);
    expect(desce.camera().position.z).toBeCloseTo(0.3, 10);
  });

  it('seta direita vira 1,6 rad/s e seta cima anda', () => {
    const virando = montar();
    virando.livre.quadro(1000, new Set(['arrowright']), SEM_MODIFICADORES, 3);
    expect(virando.camera().target.x - virando.camera().position.x).toBeCloseTo(-4.9978680152, 8);
    expect(virando.camera().target.y - virando.camera().position.y).toBeCloseTo(-0.1459976115, 8);

    const andando = montar();
    andando.livre.quadro(1000, new Set(['arrowup']), SEM_MODIFICADORES, 3);
    expect(andando.camera().position.y).toBeCloseTo(-2, 8);
  });

  it('sem tecla e sem inércia não pede quadro', () => {
    const t = montar();
    expect(t.livre.quadro(16, new Set(), SEM_MODIFICADORES, 3)).toBe(false);
    expect(t.chamadas()).toBe(0);
  });
});
