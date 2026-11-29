import * as THREE from 'three';
import { GizmoComponente3D } from '../model3d/gizmoComponente3d.ts';
import type { AlcaGizmoComponente, AlvoComponente3D } from '../model3d/gizmoComponenteTipos.ts';
import { GuiasEncaixe, type CaixaVisual, type GuiaVisual } from './guiasEncaixe.ts';

export type { AlvoComponente3D, CaixaVisual, GuiaVisual };

/*
 * Gizmo de MOVER do módulo aninhado selecionado no visualizador da família (D1c). SÓ HÁ MODO MOVER: redimensionar e
 * girar o aninhado não entram aqui (o anel `girar` nem é criado: `ocultarGiro`, D1e). O pad `mover_xy` move no plano XY.
 * O gizmo é o do projeto (`GizmoComponente3D`, material com depthTest falso): criado na
 * primeira vez que recebe um alvo e depois só fica oculto. O preview move os meshes do grupo e o gizmo junto; a regra do
 * arrasto (delta e gravação) fica em apps/web, não aqui.
 */

export interface RetanguloCanvas {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Ponto do ponteiro (px CSS) no NDC da câmera, dado o retângulo do canvas (Y para cima). Canvas sem área → (0, 0). */
export function ndcDoPonteiroNoRect(clientX: number, clientY: number, rect: RetanguloCanvas): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return {
    x: ((clientX - rect.left) / rect.width) * 2 - 1,
    y: -((clientY - rect.top) / rect.height) * 2 + 1,
  };
}

export class GizmoAninhado {
  private gizmo: GizmoComponente3D | null = null;
  private alvo: AlvoComponente3D | null = null;
  private readonly deslocamento = new THREE.Vector3();
  private destruido = false;
  private readonly raiz: THREE.Object3D;
  private readonly camera: THREE.Camera;
  private readonly canvas: HTMLCanvasElement;
  private readonly agendar: () => void;
  private readonly guias: GuiasEncaixe;

  constructor(raiz: THREE.Object3D, camera: THREE.Camera, canvas: HTMLCanvasElement, agendar: () => void) {
    this.raiz = raiz;
    this.camera = camera;
    this.canvas = canvas;
    this.agendar = agendar;
    this.guias = new GuiasEncaixe(raiz);
  }

  /** Mostra o gizmo sobre `alvo` (cria na primeira vez); `null` oculta-o (sem pick). */
  definirAlvo(alvo: AlvoComponente3D | null): void {
    if (this.destruido) return;
    if (alvo !== null && this.gizmo === null) {
      this.gizmo = new GizmoComponente3D({ ocultarGiro: true });
      this.raiz.add(this.gizmo.group);
    }
    this.alvo = alvo;
    this.atualizar();
    this.agendar();
  }

  /** Remonta o gizmo para o alvo atual (escala pela distância da câmera); chamado também ao orbitar. */
  atualizar(): void {
    if (this.gizmo === null) return;
    const p = this.camera.position;
    this.gizmo.atualizar(this.alvo, { x: p.x, y: p.y, z: p.z }, 'mover');
    this.gizmo.group.position.add(this.deslocamento);
  }

  /** Id da alça de mover sob o ponteiro (ou null). Não altera nada. */
  pick(clientX: number, clientY: number): AlcaGizmoComponente | null {
    if (this.gizmo === null) return null;
    return this.gizmo.pick(this.camera, this.ndc(clientX, clientY))?.alca ?? null;
  }

  /** Realça a alça sob o ponteiro (ou tira o realce); agenda o desenho se mudou. */
  hover(clientX: number, clientY: number): void {
    if (this.gizmo !== null && this.gizmo.definirHover(this.pick(clientX, clientY))) this.agendar();
  }

  ndc(clientX: number, clientY: number): { x: number; y: number } {
    return ndcDoPonteiroNoRect(clientX, clientY, this.canvas.getBoundingClientRect());
  }

  /** Preview: soma `dM` (m) à posição dos meshes de `indices` (via `meshDe`) e ao gizmo. Não grava nada. */
  transladar(indices: readonly number[], dM: [number, number, number], meshDe: (indice: number) => THREE.Object3D | undefined): void {
    if (this.destruido) return;
    const d = new THREE.Vector3(dM[0], dM[1], dM[2]);
    for (const indice of indices) meshDe(indice)?.position.add(d);
    this.deslocamento.add(d);
    this.gizmo?.group.position.add(d);
    this.agendar();
  }

  /** Guias do encaixe do arrasto (m) sobre a caixa; `caixa` null ou lista vazia escondem. Não grava nada. */
  definirGuiasEncaixe(guias: readonly GuiaVisual[], caixa: CaixaVisual | null): void {
    if (this.destruido) return;
    this.guias.definirGuias(guias, caixa);
    this.agendar();
  }

  /** Zera o deslocamento de preview e volta o gizmo ao alvo. */
  limparDeslocamento(): void {
    this.deslocamento.set(0, 0, 0);
    this.atualizar();
  }

  destruir(): void {
    if (this.destruido) return;
    this.destruido = true;
    if (this.gizmo !== null) this.raiz.remove(this.gizmo.group);
    this.gizmo?.destruir();
    this.gizmo = null;
    this.guias.destruir();
  }
}
