import * as THREE from 'three';
import type { Id } from '@hestia/model';

/*
 * Alça vertical no 3D: uma seta azul no eixo Z sobre cada ponta livre de um trecho de tubo/eletroduto selecionado.
 * Arrastar a seta estende a ponta na vertical pelo motor do Tubo. A camada só desenha (sem picking, `semPick`).
 */

/** Comprimento visual da seta vertical (m). */
export const COMPRIMENTO_ALCA_VERTICAL_3D = 0.4;
/** Raio visual da base da seta (m). */
export const RAIO_ALCA_VERTICAL_3D = 0.045;
const COR_ALCA_VERTICAL = 0x3b82f6;
const RENDER_ORDER_ALCA_VERTICAL = 43;

export interface PontoAlcaVertical3d {
  componentId: Id;
  ligacaoId: string;
  ponto: readonly [number, number, number];
}

interface VisualAlcaVertical {
  componentId: Id;
  ligacaoId: string;
  grupo: THREE.Group;
}

function descartarObjeto(o: THREE.Object3D): void {
  const malha = o as THREE.Mesh;
  if (malha.geometry) malha.geometry.dispose();
  const mat = (malha as unknown as { material?: THREE.Material | THREE.Material[] }).material;
  if (Array.isArray(mat)) {
    for (const m of mat) m.dispose();
  } else if (mat) {
    mat.dispose();
  }
}

export class AlcasVerticais3d {
  readonly grupo = new THREE.Group();
  private visuais: VisualAlcaVertical[] = [];
  private assinatura = '';

  constructor(raiz: THREE.Object3D) {
    this.grupo.userData = { ghost: true, semPick: true };
    this.grupo.renderOrder = RENDER_ORDER_ALCA_VERTICAL;
    raiz.add(this.grupo);
  }

  /** Recria as setas nas pontas livres; `hover` destaca a alça sob o cursor. */
  atualizar(pontas: readonly PontoAlcaVertical3d[], hover: { componentId: Id; ligacaoId: string } | null = null): void {
    const chave = `${pontas.map((p) => `${p.componentId}:${p.ligacaoId}@${p.ponto.map((v) => v.toFixed(4)).join(',')}`).join('|')}#${hover ? `${hover.componentId}:${hover.ligacaoId}` : ''}`; // units-ok: chave interna de cache
    if (chave === this.assinatura) return;
    this.assinatura = chave;
    this.limpar();
    for (const p of pontas) {
      const grupo = new THREE.Group();
      grupo.name = `alca vertical ${p.componentId}:${p.ligacaoId}`;
      grupo.position.set(p.ponto[0], p.ponto[1], p.ponto[2]);
      const seta = new THREE.ArrowHelper(
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 0, 0),
        COMPRIMENTO_ALCA_VERTICAL_3D,
        COR_ALCA_VERTICAL,
        COMPRIMENTO_ALCA_VERTICAL_3D * 0.32,
        COMPRIMENTO_ALCA_VERTICAL_3D * 0.16,
      );
      seta.name = 'seta z';
      const base = new THREE.Mesh(
        new THREE.SphereGeometry(RAIO_ALCA_VERTICAL_3D, 10, 8),
        new THREE.MeshBasicMaterial({ color: COR_ALCA_VERTICAL, depthTest: false, depthWrite: false, toneMapped: false }),
      );
      base.name = 'base';
      grupo.add(base, seta);
      grupo.traverse((o) => {
        o.userData = { ...o.userData, ghost: true, semPick: true };
        o.renderOrder = RENDER_ORDER_ALCA_VERTICAL;
      });
      const sobCursor = hover !== null && hover.componentId === p.componentId && hover.ligacaoId === p.ligacaoId;
      grupo.scale.setScalar(sobCursor ? 1.35 : 1);
      this.grupo.add(grupo);
      this.visuais.push({ componentId: p.componentId, ligacaoId: p.ligacaoId, grupo });
    }
  }

  quantidade(): number {
    return this.visuais.length;
  }

  limpar(): void {
    for (const v of this.visuais) {
      v.grupo.traverse(descartarObjeto);
      this.grupo.remove(v.grupo);
    }
    this.visuais = [];
  }

  destruir(): void {
    this.limpar();
    this.grupo.removeFromParent();
  }
}
