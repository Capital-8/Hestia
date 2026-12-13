import * as THREE from 'three';

/**
 * Destaque de material no visualizador de móveis: mesma aparência do 3D normal e do motor de render (verde
 * translúcido pulsando por ~1 s e depois contorno verde). Malhas-irmãs compartilham a geometria da peça; ligar e
 * desligar não refaz peças nem materiais.
 */

const COR = 0x2edc57;
const PULSO_MS = 1000;

export class DestaqueMaterialPecas {
  private readonly grupo = new THREE.Group();
  private readonly preenchimento = new THREE.MeshBasicMaterial({
    color: COR,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });
  private readonly contorno = new THREE.LineBasicMaterial({ color: COR, transparent: true, opacity: 0.95, depthWrite: false });
  private raf = 0;
  private filhos: THREE.Object3D[] = [];

  constructor(private readonly raiz: THREE.Object3D, private readonly redesenhar: () => void) {
    this.grupo.userData.semPick = true;
    raiz.add(this.grupo);
  }

  /** Liga o destaque nas malhas dadas; lista vazia desliga. */
  definir(malhas: readonly THREE.Mesh[]): void {
    cancelAnimationFrame(this.raf);
    for (const f of this.filhos) {
      this.grupo.remove(f);
      if ((f as THREE.LineSegments).isLineSegments) (f as THREE.LineSegments).geometry.dispose();
    }
    this.filhos = [];
    this.preenchimento.opacity = 0;
    if (malhas.length === 0) {
      this.redesenhar();
      return;
    }
    this.raiz.updateMatrixWorld(true);
    for (const m of malhas) {
      const fill = new THREE.Mesh(m.geometry, this.preenchimento);
      fill.matrixAutoUpdate = false;
      fill.matrix.copy(m.matrixWorld);
      fill.renderOrder = 998;
      fill.raycast = () => undefined;
      const linhas = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 35), this.contorno);
      linhas.matrixAutoUpdate = false;
      linhas.matrix.copy(m.matrixWorld);
      linhas.renderOrder = 999;
      linhas.raycast = () => undefined;
      this.grupo.add(fill, linhas);
      this.filhos.push(fill, linhas);
    }
    const inicio = performance.now();
    const passo = (): void => {
      const ms = performance.now() - inicio;
      const t = Math.min(1, ms / PULSO_MS);
      this.preenchimento.opacity = ms >= PULSO_MS ? 0.2 : 0.2 + 0.4 * (0.5 - 0.5 * Math.cos(Math.PI * 4 * t)) * (1 - t * t * 0.5);
      this.redesenhar();
      if (ms < PULSO_MS) this.raf = requestAnimationFrame(passo);
    };
    this.raf = requestAnimationFrame(passo);
  }

  destruir(): void {
    this.definir([]);
    this.raiz.remove(this.grupo);
    this.preenchimento.dispose();
    this.contorno.dispose();
  }
}
