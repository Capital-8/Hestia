import * as THREE from 'three';
import { screenToWorld, worldToScreen, type ModelScene } from '@hestia/render';
import { editor } from '../../editor/controller.ts';
import { ndcDoPonto, pontoNoPlanoHorizontal } from '../viewport/planoHorizontal.ts';

export interface Pt {
  x: number;
  y: number;
}

/** Ida e volta entre o modelo (m) e os pixels do quadro da vista, na planta e na 3D. */
export interface Projetor {
  em3d: boolean;
  /** Posição da câmera na 3D (quais cantos estão escondidos). */
  olho: { x: number; y: number; z: number } | null;
  tela(p: { x: number; y: number }, z: number): Pt | null;
  /** Ponto do modelo sob o pixel, no plano horizontal da cota `z`. */
  chao(s: Pt, z: number): Pt | null;
}

export function criarProjetor(view: string, host: HTMLElement, model: ModelScene): Projetor | null {
  if (view === '3d') {
    const camera = model.orbit.camera;
    const largura = host.clientWidth;
    const altura = host.clientHeight;
    const v = new THREE.Vector3();
    return {
      em3d: true,
      olho: camera.position,
      tela: (p, z) => {
        v.set(p.x, p.y, z).project(camera);
        return v.z > 1 || v.z < -1 ? null : { x: ((v.x + 1) / 2) * largura, y: ((1 - v.y) / 2) * altura };
      },
      chao: (s, z) => pontoNoPlanoHorizontal(camera, ndcDoPonto(s, { width: largura, height: altura }), z),
    };
  }
  const vp = editor.viewport();
  if (!vp) return null;
  return { em3d: false, olho: null, tela: (p) => worldToScreen(vp, p), chao: (s) => screenToWorld(vp, s) };
}
