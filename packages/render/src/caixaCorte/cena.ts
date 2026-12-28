import * as THREE from 'three';
import { planosDaCaixaCorte, type CaixaCorte, type PlanoDaCaixa, type Project } from '@hestia/model';
import { habilitarRecorteLocal } from '../section/clip.ts';
import { facesCortadas, malhasCortaveis, type GrupoCortado, type OpcoesDeCorpos } from './corpos.ts';
import { definirRecorteDoPick } from './pick.ts';

/**
 * A caixa de corte aplicada a uma cena 3D: os materiais recebem os planos (nada é reconstruído ao arrastar) e as faces
 * cortadas entram num grupo à parte. Chame `sincronizar` a cada quadro; sem mudança, só percorre a cena.
 */

/** Folga (m) para as faces cortadas e as arestas sobre o próprio plano não sumirem no recorte. */
const FOLGA = 0.001;
/** Acima disto (ms) as faces cortadas só são refeitas ao soltar a alça. */
const AO_VIVO_MS = 24;

export interface OpcoesDoQuadroCortado extends OpcoesDeCorpos {
  /** Faces cortadas preenchidas (falso em arame: só o contorno). */
  preencher?: boolean;
  /** Alça sendo arrastada: a face dela (0..5) fica sem preenchimento até soltar, se o cálculo for pesado. */
  arrastando?: number | null;
}

/** Objetos que não são o modelo e não são cortados (gizmo, ajudas da tela). */
const foraDoCorte = (o: THREE.Object3D): boolean => o.userData.gizmoComponente === true || o.userData.foraDoCorte === true || o.userData.levels === true;

/** Grade e chão de fundo: só são cortados quando a caixa desce abaixo deles (senão passam na frente da terra cortada). */
const eChao = (o: THREE.Object3D): boolean => o.type === 'GridHelper' || (o as THREE.Mesh).geometry?.type === 'PlaneGeometry';
/** Cota (m) da grade: a base da caixa abaixo dela corta o chão. */
const COTA_DA_GRADE = -0.02;

export class CaixaNaCena {
  private readonly planos = Array.from({ length: 6 }, () => new THREE.Plane());
  private readonly materiais = new Set<THREE.Material>();
  private readonly faces = new THREE.Group();
  private renderer: { localClippingEnabled: boolean } | null = null;
  private antes = false;
  private chaveFaces = '';
  private cortaChao = false;
  private grupos: GrupoCortado[] = [];
  /** Duração (ms) do último cálculo das faces cortadas. */
  ultimoCalculoMs = 0;

  constructor(private readonly cena: THREE.Scene) {
    this.faces.userData = { capDoCorte: true };
  }

  get ativa(): boolean {
    return this.renderer !== null;
  }

  get facesCortadas(): readonly GrupoCortado[] {
    return this.grupos;
  }

  /** Aplica (ou atualiza) a caixa neste quadro. Devolve verdadeiro quando os planos mudaram (refazer sombra). */
  sincronizar(renderer: { localClippingEnabled: boolean }, p: Project, caixa: CaixaCorte, o: OpcoesDoQuadroCortado = {}): boolean {
    if (this.renderer !== renderer) {
      this.renderer = renderer;
      this.antes = habilitarRecorteLocal(renderer);
    }
    const planos = planosDaCaixaCorte(caixa, FOLGA);
    const mudou = this.moverPlanos(planos);
    if (this.faces.parent !== this.cena) this.cena.add(this.faces);
    this.cortaChao = caixa.centro.z - caixa.tam.z / 2 < COTA_DA_GRADE;
    const sinais = this.aplicarNosMateriais();
    this.atualizarFaces(p, caixa, sinais, o);
    definirRecorteDoPick(this.cena, planosDaCaixaCorte(caixa));
    return mudou;
  }

  private moverPlanos(planos: readonly PlanoDaCaixa[]): boolean {
    let mudou = false;
    for (let i = 0; i < 6; i++) {
      const q = planos[i]!;
      const alvo = this.planos[i]!;
      if (alvo.constant !== q.c || alvo.normal.x !== q.nx || alvo.normal.y !== q.ny || alvo.normal.z !== q.nz) {
        alvo.normal.set(q.nx, q.ny, q.nz);
        alvo.constant = q.c;
        mudou = true;
      }
    }
    return mudou;
  }

  /** Materiais novos da cena (edição, nível montado) recebem os planos. Devolve a assinatura da geometria visível. */
  private aplicarNosMateriais(): string {
    let soma = 0;
    let n = 0;
    const visitar = (obj: THREE.Object3D, visivel: boolean): void => {
      if (foraDoCorte(obj)) return;
      if (eChao(obj) && !this.cortaChao) {
        this.soltar(obj);
        return;
      }
      const ve = visivel && (obj.visible || obj.userData.caixasPick === true);
      const m = obj as THREE.Mesh;
      if (m.material) {
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          if (mat.clippingPlanes === this.planos) continue;
          mat.clippingPlanes = this.planos;
          mat.clipShadows = true;
          mat.needsUpdate = true;
          this.materiais.add(mat);
        }
      }
      if (ve && m.isMesh && m.userData.ranges) {
        n++;
        soma = (Math.imul(soma, 31) + m.geometry.id * 7 + m.id + Number(m.geometry.userData.versao ?? 0)) | 0;
      }
      for (const filho of obj.children) if (filho !== this.faces) visitar(filho, ve);
    };
    visitar(this.cena, true);
    for (const f of this.faces.children) (f as THREE.Mesh).visible = true;
    return `${n}:${soma}`;
  }

  /** Tira os planos do objeto (chão que voltou a ficar inteiro). */
  private soltar(obj: THREE.Object3D): void {
    const m = (obj as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      if (!this.materiais.delete(mat)) continue;
      mat.clippingPlanes = null;
      mat.clipShadows = false;
      mat.needsUpdate = true;
    }
  }

  private atualizarFaces(p: Project, caixa: CaixaCorte, sinais: string, o: OpcoesDoQuadroCortado): void {
    const arrastando = o.arrastando ?? null;
    const pesado = this.ultimoCalculoMs > AO_VIVO_MS;
    if (arrastando === null || !pesado) {
      const chave = `${sinais}|${JSON.stringify([caixa.centro, caixa.tam, caixa.giro])}|${o.preencher !== false}|${o.papel ?? ''}|${o.dark === true}`;
      if (chave !== this.chaveFaces) {
        this.chaveFaces = chave;
        const t0 = performance.now();
        this.grupos = facesCortadas(this.cena, p, caixa, o);
        this.montar(o.preencher !== false);
        this.ultimoCalculoMs = performance.now() - t0;
        this.aplicarNosMateriais();
      }
      return;
    }
    // Arrasto em projeto pesado: esconde o que ficou velho na face arrastada; o resto só é recortado.
    for (const f of this.faces.children) (f as THREE.Mesh).visible = f.userData.face !== arrastando;
  }

  private montar(preencher: boolean): void {
    this.limparFaces();
    for (const g of this.grupos) {
      if (preencher && g.tri.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(g.tri, 3));
        // Índice sequencial: o clique (BVH) trabalha com geometria indexada.
        geo.setIndex([...Array(g.tri.length / 3).keys()]);
        const mat = new THREE.MeshBasicMaterial({ color: g.cor, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData = { capDoCorte: true, face: g.face, kind: g.kind, ranges: g.faixas };
        this.faces.add(mesh);
      }
      this.linhas(g.hachura, g.corHachura, g.face, 0.7);
      this.linhas(g.contorno, '#2f2d2a', g.face, 1);
    }
  }

  private linhas(pts: number[], cor: string, face: number, opacidade: number): void {
    if (!pts.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: cor, transparent: opacidade < 1, opacity: opacidade }));
    l.userData = { capDoCorte: true, face };
    l.renderOrder = 1;
    this.faces.add(l);
  }

  private limparFaces(): void {
    for (const f of [...this.faces.children]) {
      const m = f as THREE.Mesh;
      m.geometry.dispose();
      const mat = m.material as THREE.Material;
      this.materiais.delete(mat);
      mat.dispose();
      this.faces.remove(f);
    }
  }

  /** Tira a caixa: materiais sem planos, faces removidas, renderizador como estava. */
  remover(): boolean {
    if (!this.renderer) return false;
    for (const mat of this.materiais) {
      mat.clippingPlanes = null;
      mat.clipShadows = false;
      mat.needsUpdate = true;
    }
    this.materiais.clear();
    this.limparFaces();
    this.faces.removeFromParent();
    this.renderer.localClippingEnabled = this.antes;
    this.renderer = null;
    this.chaveFaces = '';
    this.grupos = [];
    definirRecorteDoPick(this.cena, null);
    return true;
  }
}

/** Caixa que envolve o modelo visível (sem o terreno, quando há construção), com folga. */
export function limitesDoModelo(raiz: THREE.Object3D): THREE.Box3 {
  raiz.updateMatrixWorld(true);
  const obra = new THREE.Box3();
  const tudo = new THREE.Box3();
  const b = new THREE.Box3();
  for (const m of malhasCortaveis(raiz)) {
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    b.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
    if (b.isEmpty()) continue;
    tudo.union(b);
    if (m.userData.kind !== 'site' && m.userData.kind !== 'lot') obra.union(b);
  }
  return obra.isEmpty() ? tudo : obra;
}

/** Vértices (mundo) dos elementos `ids`, para "Ajustar à seleção". */
export function pontosDosElementos(raiz: THREE.Object3D, ids: ReadonlySet<string>): { x: number; y: number; z: number }[] {
  raiz.updateMatrixWorld(true);
  const out: THREE.Vector3[] = [];
  for (const m of malhasCortaveis(raiz)) {
    const pos = m.geometry.getAttribute('position');
    const index = m.geometry.index;
    for (const r of m.userData.ranges as { id: string; start: number; count: number }[]) {
      if (!ids.has(r.id)) continue;
      for (let i = r.start; i < r.start + r.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m.matrixWorld));
    }
  }
  return out;
}
