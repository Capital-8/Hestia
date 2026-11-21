/**
 * Casca da view Render na sessão da aba (A3/F1.13): painel, navegação e câmera voltam ao reabrir/F5.
 * Armazenamento é `sessionStorage`; o teste injeta um dublê em `globalThis`.
 */

import { afterEach, describe, expect, it } from 'vitest';
import type { RenderCamera } from '@hestia/plugin-api';
import { cameraValidaSalva, guardarCascaRender, lerCascaRender, limparCascaRender, type CascaRenderSalva } from './renderViewSessao.ts';

class StorageFalso {
  private dados = new Map<string, string>();
  getItem(chave: string): string | null {
    return this.dados.get(chave) ?? null;
  }
  setItem(chave: string, valor: string): void {
    this.dados.set(chave, valor);
  }
  removeItem(chave: string): void {
    this.dados.delete(chave);
  }
}

const CAMERA: RenderCamera = {
  projection: 'perspective',
  target: { x: 1, y: 2, z: 0 },
  position: { x: 10, y: -4, z: 6 },
  up: { x: 0, y: 0, z: 1 },
  fovY: Math.PI / 3,
  orthoHeight: 0,
  near: 0.1,
  far: 1_000,
};

const casca = (): CascaRenderSalva => ({
  navMode: 'fly',
  panel: { advanced: true, openSections: ['quality', 'output', 'camera'], width: 360 },
  panelSession: { preview: 'high', previewScale: 75, temporalAA: false, maxFps: 30 },
  camera: CAMERA,
});

afterEach(() => {
  limparCascaRender();
});

describe('casca Render na sessão da aba', () => {
  it('guarda e devolve painel, navegação e câmera (A3)', () => {
    (globalThis as { sessionStorage?: Storage }).sessionStorage = new StorageFalso() as unknown as Storage;
    guardarCascaRender(casca());
    expect(lerCascaRender()).toEqual(casca());
  });

  it('valor estragado não restaura nada (sessão corrompida não trava a abertura)', () => {
    const storage = new StorageFalso();
    (globalThis as { sessionStorage?: Storage }).sessionStorage = storage as unknown as Storage;
    storage.setItem('hestia.render.casca', '{"navMode":"fly","panel":{"advanced":true,"openSections":[],"width":0}}');
    expect(lerCascaRender()).toBeNull();
    storage.setItem('hestia.render.casca', 'não é json');
    expect(lerCascaRender()).toBeNull();
  });

  it('câmera só volta com todos os campos finitos e planos válidos', () => {
    expect(cameraValidaSalva(CAMERA)).toEqual(CAMERA);
    expect(cameraValidaSalva({ ...CAMERA, target: { x: Number.NaN, y: 0, z: 0 } })).toBeNull();
    expect(cameraValidaSalva({ ...CAMERA, far: 0.05 })).toBeNull();
    expect(cameraValidaSalva(null)).toBeNull();
  });

  it('limpar remove a entrada (voltar à tela de projetos)', () => {
    const storage = new StorageFalso();
    (globalThis as { sessionStorage?: Storage }).sessionStorage = storage as unknown as Storage;
    guardarCascaRender(casca());
    limparCascaRender();
    expect(storage.getItem('hestia.render.casca')).toBeNull();
  });
});
