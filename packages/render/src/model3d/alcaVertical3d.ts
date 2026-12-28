import * as THREE from 'three';
import type { Id } from '@hestia/model';

/*
 * Alça vertical no 3D: uma linha azul de ponta aberta no eixo Z sobre cada ponta livre de um trecho de tubo/eletroduto selecionado.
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
      // Linha fina de ponta aberta e um anel vazado na saída.
      const c = COMPRIMENTO_ALCA_VERTICAL_3D;
      const a = c * 0.14;
      const material = (): THREE.LineBasicMaterial => new THREE.LineBasicMaterial({ color: COR_ALCA_VERTICAL, depthTest: false, depthWrite: false, toneMapped: false });
      const linhas = (pts: number[]): THREE.BufferGeometry => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const seta = new THREE.LineSegments(linhas([0, 0, 0, 0, 0, c, 0, 0, c, a, 0, c - a, 0, 0, c, -a, 0, c - a, 0, 0, c, 0, a, c - a, 0, 0, c, 0, -a, c - a]), material());
      seta.name = 'seta z';
      const anel: number[] = [];
      for (let k = 0; k < 16; k++) for (const t of [k, k + 1]) anel.push(RAIO_ALCA_VERTICAL_3D * Math.cos((t * Math.PI) / 8), RAIO_ALCA_VERTICAL_3D * Math.sin((t * Math.PI) / 8), 0);
      const base = new THREE.LineSegments(linhas(anel), material());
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
