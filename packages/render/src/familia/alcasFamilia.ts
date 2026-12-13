import * as THREE from 'three';
import type { EixoAlca } from './alcasPeca.ts';

/*
 * Alças dos parâmetros do gerador (0.2.9): uma seta por parâmetro, na posição e no eixo dados pelo modelo. O
 * visualizador só desenha e devolve o id sob o ponteiro; o arrasto e a gravação do valor ficam no app.
 */

export interface AlcaFamiliaVisual {
  id: string;
  /** Posição no sistema da família, em metros. */
  posicao: readonly [number, number, number];
  eixo: EixoAlca;
  /** Sentido positivo da seta (padrão +). */
  sentido?: 1 | -1;
}

const COR = 0x8b5cf6;
const COR_HOVER = 0xffb224;
const RENDER_ORDER = 51;
const FRACAO_TELA = 0.075;

interface Alca {
  id: string;
  grupo: THREE.Group;
  visual: THREE.Mesh[];
  proxy: THREE.Mesh;
}

export class AlcasFamilia {
  private readonly grupo = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly geoSeta: THREE.BufferGeometry;
  private readonly geoProxy = new THREE.CylinderGeometry(0.45, 0.45, 1.6, 8);
  private readonly matProxy = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false });
  private readonly material: THREE.MeshBasicMaterial;
  private readonly materialHover: THREE.MeshBasicMaterial;
  private alcas: Alca[] = [];
  private alvo: readonly AlcaFamiliaVisual[] | null = null;
  private emHover: string | null = null;
  private destruido = false;

  constructor(
    raiz: THREE.Object3D,
    private readonly camera: THREE.Camera,
    private readonly canvas: HTMLCanvasElement,
    private readonly agendar: () => void,
  ) {
    const haste = new THREE.CylinderGeometry(0.07, 0.07, 0.55, 8).rotateX(Math.PI / 2).translate(0, 0, 0.275);
    const ponta = new THREE.ConeGeometry(0.22, 0.45, 12).rotateX(Math.PI / 2).translate(0, 0, 0.775);
    this.geoSeta = mesclar(haste, ponta);
    this.material = new THREE.MeshBasicMaterial({ color: COR, depthTest: false, depthWrite: false, toneMapped: false });
    this.materialHover = new THREE.MeshBasicMaterial({ color: COR_HOVER, depthTest: false, depthWrite: false, toneMapped: false });
    this.grupo.visible = false;
    this.grupo.userData = { semPick: true };
    raiz.add(this.grupo);
  }

  /** Mostra as alças dadas (posições em metros); lista vazia ou `null` esconde. */
  definirAlvo(alvo: readonly AlcaFamiliaVisual[] | null): void {
    if (this.destruido) return;
    const ids = alvo === null ? '' : alvo.map((a) => a.id).join('|');
    const antes = this.alvo === null ? '' : this.alvo.map((a) => a.id).join('|');
    this.alvo = alvo;
    if (ids !== antes) this.reconstruir(alvo ?? []);
    this.atualizar();
    this.grupo.visible = alvo !== null && alvo.length > 0;
    this.agendar();
  }

  private reconstruir(alvo: readonly AlcaFamiliaVisual[]): void {
    for (const a of this.alcas) this.grupo.remove(a.grupo);
    this.alcas = alvo.map((a) => {
      const grupo = new THREE.Group();
      const visual = [new THREE.Mesh(this.geoSeta, this.material)];
      for (const v of visual) v.renderOrder = RENDER_ORDER;
      for (const v of visual) grupo.add(v);
      const proxy = new THREE.Mesh(this.geoProxy, this.matProxy);
      proxy.rotation.x = Math.PI / 2;
      proxy.position.z = 0.8;
      grupo.add(proxy);
      this.grupo.add(grupo);
      return { id: a.id, grupo, visual, proxy };
    });
  }

  /** Reposiciona e reescala as setas (tamanho constante na tela). */
  atualizar(): void {
    if (this.alvo === null || this.destruido) return;
    const cam = this.camera.position;
    this.alvo.forEach((alca, i) => {
      const a = this.alcas[i];
      if (a === undefined) return;
      const [x, y, z] = alca.posicao;
      const dist = Math.max(0.05, Math.hypot(cam.x - x, cam.y - y, cam.z - z));
      const escala = dist * FRACAO_TELA;
      const dir = new THREE.Vector3(0, 0, 0);
      dir.setComponent(alca.eixo, alca.sentido === -1 ? -1 : 1);
      a.grupo.position.set(x, y, z).addScaledVector(dir, escala * 0.1);
      a.grupo.scale.setScalar(escala);
      a.grupo.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    });
  }

  private ndc(clientX: number, clientY: number): THREE.Vector2 | null {
    const r = this.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  }

  /** Id da alça sob o ponteiro (ou null). Não altera nada. */
  pick(clientX: number, clientY: number): string | null {
    if (this.alvo === null || this.destruido) return null;
    const ndc = this.ndc(clientX, clientY);
    if (ndc === null) return null;
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    let melhor: { id: string; d: number } | null = null;
    for (const a of this.alcas) {
      a.grupo.updateMatrixWorld(true);
      const hit = this.raycaster.intersectObjects([a.proxy, ...a.visual], false)[0];
      if (hit !== undefined && (melhor === null || hit.distance < melhor.d)) melhor = { id: a.id, d: hit.distance };
    }
    return melhor?.id ?? null;
  }

  /** Realça a alça sob o ponteiro (ou tira o realce). */
  hover(clientX: number, clientY: number): string | null {
    const id = this.pick(clientX, clientY);
    this.definirRealce(id);
    return id;
  }

  /** Realça a alça `id` (ou nenhuma). */
  definirRealce(id: string | null): void {
    if (id === this.emHover) return;
    this.emHover = id;
    for (const a of this.alcas) for (const v of a.visual) v.material = a.id === id ? this.materialHover : this.material;
    this.agendar();
  }

  destruir(): void {
    if (this.destruido) return;
    this.destruido = true;
    this.grupo.removeFromParent();
    this.geoSeta.dispose();
    this.geoProxy.dispose();
    this.matProxy.dispose();
    this.material.dispose();
    this.materialHover.dispose();
    this.alcas = [];
  }
}

function mesclar(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const g of [a, b]) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    const ix = g.getIndex();
    if (ix !== null) for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + base);
    base += p.count;
    g.dispose();
  }
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  r.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  r.setIndex(idx);
  return r;
}
