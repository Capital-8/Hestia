/**
 * Roteamento da entrada no modo livre (W28-C1): padrão novo, gestos nos botões certos, céu com
 * prioridade e teclado sempre ativo sem trocar de modo.
 */

import { describe, expect, it } from 'vitest';
import type { SceneCamera } from '@hestia/plugin-api';
import { EntradaCamera, type AcoesEntradaCamera, type EventoTecla } from './input.ts';
import type { FaseCeu, TipoCeu } from './atalhosCeu.ts';

const CAMERA: SceneCamera = {
  projection: 'perspective',
  position: { x: 0, y: -5, z: 2 },
  target: { x: 0, y: 0, z: 2 },
  up: { x: 0, y: 0, z: 1 },
  fovY: 0.8,
  orthoHeight: 0,
  near: 0.1,
  far: 1000,
};

function tecla(key: string, extra: Partial<EventoTecla> = {}): EventoTecla {
  return {
    key,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    stopImmediatePropagation: () => undefined,
    ...extra,
  };
}

function acoes() {
  let camera = CAMERA;
  const cameras: SceneCamera[] = [];
  const chamadas: string[] = [];
  const base: AcoesEntradaCamera = {
    camera: () => camera,
    modo: () => 'livre',
    cameraInicial: () => CAMERA,
    caixa: () => null,
    aoCamera: (nova) => {
      camera = nova;
      cameras.push(nova);
    },
    aoModo: (modo) => chamadas.push(`modo:${modo}`),
    aoPausar: () => chamadas.push('pausar'),
    aoGaleria: () => chamadas.push('galeria'),
    aoCapturar: () => chamadas.push('capturar'),
    aoAjuda: () => chamadas.push('ajuda'),
    aoEscapar: () => chamadas.push('escapar'),
  };
  return { base, cameras, chamadas, camera: () => camera };
}

const azimute = (camera: SceneCamera): number =>
  Math.atan2(camera.target.y - camera.position.y, camera.target.x - camera.position.x);

describe('modo livre', () => {
  it('é o padrão; o modo antigo continua acessível pela API, não pelos números', () => {
    const a = acoes();
    const entrada = new EntradaCamera(a.base);
    expect(entrada.modo()).toBe('livre');
    entrada.definirFoco(true);
    entrada.aoKeyDown(tecla('2'));
    expect(a.chamadas).not.toContain('modo:fly');
    entrada.definirModo('fly');
    expect(a.chamadas).toContain('modo:fly');
    entrada.definirModo('orbit');
    expect(a.chamadas).toContain('modo:orbit');
  });

  it('esquerdo olha 100 px = 0,3 rad no lugar', () => {
    const a = acoes();
    const entrada = new EntradaCamera(a.base);
    entrada.definirFoco(true);
    entrada.aoPonteiroDown({ button: 0, clientX: 960, clientY: 540 });
    entrada.aoPonteiroMove({ button: 0, clientX: 1060, clientY: 540 });
    entrada.aoPonteiroUp();
    entrada.aoQuadro(16);
    expect(a.camera().position).toEqual(CAMERA.position);
    expect(azimute(a.camera())).toBeCloseTo(Math.PI / 2 - 0.3, 10);
  });

  it('Shift+direito com céu configurado não orbita (prioridade do atalho)', () => {
    const a = acoes();
    const registros: Array<[FaseCeu, TipoCeu, number]> = [];
    a.base.aoCeu = (fase, tipo, px) => registros.push([fase, tipo, px]);
    const entrada = new EntradaCamera(a.base);
    entrada.definirFoco(true);
    entrada.aoPonteiroDown({ button: 2, clientX: 960, clientY: 540, shiftKey: true });
    entrada.aoPonteiroMove({ button: 2, clientX: 1160, clientY: 540, shiftKey: true });
    entrada.aoPonteiroUp();
    expect(a.cameras).toHaveLength(0);
    expect(registros).toEqual([
      ['inicio', 'hora', 0],
      ['arrasto', 'hora', 200],
      ['fim', 'hora', 200],
    ]);
  });

  it('W anda e Ctrl deixa 4× mais lento, sem trocar de modo', () => {
    const a = acoes();
    const entrada = new EntradaCamera(a.base);
    entrada.definirFoco(true);
    entrada.aoKeyDown(tecla('w'));
    entrada.aoQuadro(1000);
    expect(a.camera().position.y).toBeCloseTo(-2, 8);
    entrada.aoKeyUp(tecla('w'));

    const lento = acoes();
    const e = new EntradaCamera(lento.base);
    e.definirFoco(true);
    e.aoKeyDown(tecla('Control', { ctrlKey: true }));
    e.aoKeyDown(tecla('w', { ctrlKey: true }));
    e.aoQuadro(1000);
    expect(lento.camera().position.y).toBeCloseTo(-4.25, 8);
  });

  it('a roda anda na direção do mouse (sem cena: 10 m, 1,2 m por −100)', () => {
    const a = acoes();
    const entrada = new EntradaCamera(a.base);
    entrada.definirFoco(true);
    entrada.aoRoda({ deltaY: -100, clientX: 960, clientY: 540 });
    expect(a.camera().position.y).toBeCloseTo(-3.8, 10);
  });

  it('o rAF para quando a inércia termina', () => {
    const a = acoes();
    const entrada = new EntradaCamera(a.base);
    entrada.definirFoco(true);
    entrada.aoKeyDown(tecla('w'));
    expect(entrada.aoQuadro(16)).toBe(true);
    entrada.aoKeyUp(tecla('w'));
    for (let i = 0; i < 300; i += 1) entrada.aoQuadro(16);
    expect(entrada.aoQuadro(16)).toBe(false);
  });
});
