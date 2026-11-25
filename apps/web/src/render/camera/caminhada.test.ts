/**
 * Modo caminhada (W28-C2) contra uma cena sintética: piso em z = 0, degrau de 0,30 m, degrau de
 * 0,60 m, parede em x = 4 e uma laje a 2 m com borda em x = 2.
 *
 * Literais: olhos a 1,60 m; degrau baixo leva os olhos a 1,90 m; o alto para o avanço em 1,75 m
 * (parede/degrau − raio de 0,25 m); a parede também para em 3,75 m e o resto do passo desliza;
 * a queda na borda segue v = −g·t (10 quadros de 16 ms = 0,1381248 m).
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera, SceneEntity, SceneSnapshot } from '@hestia/plugin-api';
import { EntradaCamera, type AcoesEntradaCamera, type EventoTecla } from './input.ts';
import {
  ALTURA_OLHOS_M,
  DEGRAU_MAX_M,
  NavegacaoCaminhada,
  RAIO_CORPO_M,
} from './caminhada.ts';
import { CAMERA_TESTE } from '../session/testkit.ts';

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const CUBO_POSICOES = [
  -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1,
  -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1,
];
const CUBO_INDICES = [
  0, 1, 2, 0, 2, 3,
  4, 6, 5, 4, 7, 6,
  0, 4, 5, 0, 5, 1,
  3, 2, 6, 3, 6, 7,
  0, 3, 7, 0, 7, 4,
  1, 5, 6, 1, 6, 2,
];

/** Caixa alinhada aos eixos: o cubo unitário escalado/deslocado pela matriz da entidade. */
function caixa(id: string, min: [number, number, number], max: [number, number, number]): SceneEntity {
  const escala = [Math.max((max[0] - min[0]) / 2, 1e-6), Math.max((max[1] - min[1]) / 2, 1e-6), Math.max((max[2] - min[2]) / 2, 1e-6)];
  const centro = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  return {
    id,
    kind: 'box',
    transform: [
      escala[0]!, 0, 0, 0,
      0, escala[1]!, 0, 0,
      0, 0, escala[2]!, 0,
      centro[0]!, centro[1]!, centro[2]!, 1,
    ],
    visible: true,
    mesh: {
      vertexCount: 8,
      indexCount: 36,
      positions: [...CUBO_POSICOES],
      indices: [...CUBO_INDICES],
      groups: [{ start: 0, count: 36, materialId: null }],
      hash: `blake3:${id}`,
    },
  };
}

/** Quad em z = constante (piso sem espessura). */
function piso(id: string, x0: number, x1: number, y0: number, y1: number, z: number): SceneEntity {
  return {
    id,
    kind: 'plane',
    transform: [...IDENTIDADE],
    visible: true,
    mesh: {
      vertexCount: 4,
      indexCount: 6,
      positions: [x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z],
      indices: [0, 1, 2, 0, 2, 3],
      groups: [{ start: 0, count: 6, materialId: null }],
      hash: `blake3:${id}`,
    },
  };
}

function cenaCaminhada(): SceneSnapshot {
  return {
    projectId: 'p',
    projectName: 'Caminhada',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities: [
      piso('piso', -10, 10, -50, 50, 0),
      caixa('degrau-baixo', [2, -2, 0], [4, 2, 0.3]),
      caixa('degrau-alto', [2, 4, 0], [4, 8, 0.6]),
      caixa('parede', [4, -50, 0], [4.2, 50, 3]),
      caixa('laje', [-2, 8, 0], [2, 12, 2]),
    ],
    materials: [],
    textures: [],
    camera: CAMERA_TESTE,
    overrides: {},
  };
}

/** Câmera olhando para +x com os olhos na altura de caminhada (z = 1,60 m no piso 0). */
function cameraOlhandoParaX(x = 0, y = 0, z = ALTURA_OLHOS_M): SceneCamera {
  return {
    projection: 'perspective',
    position: { x, y, z },
    target: { x: x + 10, y, z },
    up: { x: 0, y: 0, z: 1 },
    fovY: 0.8,
    orthoHeight: 0,
    near: 0.1,
    far: 1000,
  };
}

const SEM_MODIFICADORES = { shift: false, alt: false, ctrl: false };

function montar(inicial: SceneCamera, cena: SceneSnapshot | null = cenaCaminhada()): {
  nav: NavegacaoCaminhada;
  camera: () => SceneCamera;
  andar: (quadros: number, teclas: ReadonlySet<string>, dtMs?: number) => void;
} {
  let camera = inicial;
  const nav = new NavegacaoCaminhada({
    camera: () => camera,
    cena: () => cena,
    aoCamera: (nova) => {
      camera = nova;
    },
    piso: {},
  });
  return {
    nav,
    camera: () => camera,
    andar: (quadros, teclas, dtMs = 100) => {
      for (let i = 0; i < quadros; i += 1) nav.quadro(dtMs, teclas, SEM_MODIFICADORES, 3);
    },
  };
}

describe('altura dos olhos', () => {
  it('entrar no piso 0 põe os olhos a 1,60 m, preservando a direção do olhar', () => {
    const t = montar(cameraOlhandoParaX(0.5, -3, 10));
    const camera = t.nav.entrar(t.camera());
    expect(camera.position.z).toBe(ALTURA_OLHOS_M);
    expect(camera.position.x).toBe(0.5);
    expect(camera.position.y).toBe(-3);
    expect(t.nav.alturaDosPes()).toBe(0);
    expect(camera.target.x - camera.position.x).toBeCloseTo(10, 10);
    expect(camera.target.z).toBeCloseTo(ALTURA_OLHOS_M, 10);
  });

  it('sem cena vale o pisoZ de piso.ts (padrão 0)', () => {
    const t = montar(cameraOlhandoParaX(), null);
    expect(t.nav.entrar(t.camera()).position.z).toBe(ALTURA_OLHOS_M);
  });
});

describe('degraus', () => {
  it('sobe sozinho o degrau de 0,30 m: olhos a 1,90 m depois de 3 m andados', () => {
    const t = montar(cameraOlhandoParaX(0, 0));
    t.andar(10, new Set(['w']));
    expect(t.camera().position.x).toBeCloseTo(3, 10);
    // A cota vem do BVH em float32 (0,30000001192092896), por isso a folga de 6 casas.
    expect(t.camera().position.z).toBeCloseTo(1.9, 6);
    expect(t.nav.alturaDosPes()).toBeCloseTo(0.3, 6);
  });

  it('não sobe o degrau de 0,60 m: para em x = 2 − 0,25 = 1,75 m, olhos em 1,60 m', () => {
    const t = montar(cameraOlhandoParaX(0, 6));
    t.andar(10, new Set(['w']));
    expect(t.camera().position.x).toBeCloseTo(2 - RAIO_CORPO_M, 10);
    expect(t.camera().position.z).toBe(ALTURA_OLHOS_M);
    expect(t.nav.alturaDosPes()).toBe(0);
  });

  it('DEGRAU_MAX_M é 0,40 m (o degrau baixo passa, o alto não)', () => {
    expect(DEGRAU_MAX_M).toBe(0.4);
  });
});

describe('paredes', () => {
  it('anda em diagonal, para na parede em 3,75 m e desliza ao longo dela', () => {
    const t = montar(cameraOlhandoParaX(0, -6));
    t.andar(20, new Set(['w', 'd']));
    expect(t.camera().position.x).toBeCloseTo(4 - RAIO_CORPO_M, 9);
    // Sem deslizar, y ficaria parado em −6; o resto do passo virou −y.
    expect(t.camera().position.y).toBeLessThan(-9);
    expect(t.camera().position.z).toBe(ALTURA_OLHOS_M);
  });

  it('de frente para a parede não atravessa nem ganha z', () => {
    const t = montar(cameraOlhandoParaX(0, -6));
    t.andar(20, new Set(['w']));
    expect(t.camera().position.x).toBeCloseTo(4 - RAIO_CORPO_M, 9);
    expect(t.camera().position.z).toBe(ALTURA_OLHOS_M);
  });
});

describe('gravidade', () => {
  it('cai ao sair da laje de 2 m e pousa no piso 0 com os olhos em 1,60 m', () => {
    const t = montar(cameraOlhandoParaX(0, 10, 2 + ALTURA_OLHOS_M));
    t.andar(7, new Set(['w']));
    expect(t.camera().position.x).toBeCloseTo(2.1, 10);
    expect(t.camera().position.z).toBeCloseTo(2 + ALTURA_OLHOS_M, 10);
    // 10 quadros de 16 ms: Δz = g·dt²·(1+…+10) = 9,81 × 0,000256 × 55 = 0,1381248 m.
    t.andar(10, new Set(['w']), 16);
    expect(t.camera().position.z).toBeCloseTo(3.6 - 0.1381248, 6);
    t.andar(500, new Set<string>(), 16);
    expect(t.camera().position.z).toBe(ALTURA_OLHOS_M);
    expect(t.nav.alturaDosPes()).toBe(0);
  });
});

describe('teclado da caminhada', () => {
  it('Q/E não mudam a altura (o eixo vertical é da gravidade)', () => {
    const t = montar(cameraOlhandoParaX());
    expect(t.nav.quadro(1000, new Set(['q']), SEM_MODIFICADORES, 3)).toBe(false);
    t.andar(10, new Set(['e']));
    expect(t.camera().position.z).toBe(ALTURA_OLHOS_M);
    expect(t.camera().position.x).toBe(0);
    expect(t.camera().position.y).toBe(0);
  });
});

/** Entrada mínima da câmera para provar o gesto da barra de espaço. */
function tecla(key: string): EventoTecla {
  return {
    key,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    stopImmediatePropagation: () => undefined,
  };
}

describe('Espaço alterna voo e caminhada', () => {
  function acoes() {
    let camera = cameraOlhandoParaX(0, 0, 8);
    const modos: string[] = [];
    const base: AcoesEntradaCamera = {
      camera: () => camera,
      modo: () => 'livre',
      cameraInicial: () => cameraOlhandoParaX(),
      caixa: () => null,
      aoCamera: (nova) => {
        camera = nova;
      },
      aoModo: (modo) => modos.push(modo),
      aoPausar: () => undefined,
      aoGaleria: () => undefined,
      aoCapturar: () => undefined,
      aoAjuda: () => undefined,
      aoEscapar: () => undefined,
    };
    return { base, camera: () => camera, modos };
  }

  it('espaço entra na caminhada (olhos em 1,60 m) e volta ao modo de voo anterior', () => {
    const a = acoes();
    const entrada = new EntradaCamera(a.base);
    entrada.definirFoco(true);
    entrada.aoKeyDown(tecla(' '));
    expect(a.modos).toEqual(['caminhada']);
    expect(entrada.modo()).toBe('caminhada');
    expect(a.camera().position.z).toBe(ALTURA_OLHOS_M);
    entrada.aoKeyDown(tecla(' '));
    expect(a.modos).toEqual(['caminhada', 'livre']);
    expect(entrada.modo()).toBe('livre');
  });

  it('na caminhada Q/E não sobem e a roda não anda', () => {
    const a = acoes();
    const entrada = new EntradaCamera(a.base);
    entrada.definirFoco(true);
    entrada.aoKeyDown(tecla(' '));
    const antes = { ...a.camera().position };
    entrada.aoKeyDown(tecla('e'));
    entrada.aoQuadro(1000);
    entrada.aoKeyUp(tecla('e'));
    entrada.aoRoda({ deltaY: -100 });
    expect(a.camera().position).toEqual(antes);
    expect(a.camera().position.z).toBe(ALTURA_OLHOS_M);
  });

  it('casca restaurada em "caminhada": o primeiro quadro põe os olhos no piso', () => {
    const a = acoes();
    const entrada = new EntradaCamera(a.base, 'caminhada');
    entrada.definirFoco(true);
    expect(entrada.modo()).toBe('caminhada');
    entrada.aoQuadro(16);
    expect(a.camera().position.z).toBe(ALTURA_OLHOS_M);
  });
});
