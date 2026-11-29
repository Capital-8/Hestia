import * as THREE from 'three';

/*
 * Alças de arrasto da peça selecionada (estilo empurrar/puxar). Uma seta em cada face da caixa da peça: arrastar a seta
 * estica ou encolhe a peça naquela direção. Peça de divisão (prateleira ou divisória) troca as setas da espessura por uma
 * seta dupla "mover". As setas são desenhadas por cima da cena (sem teste de profundidade) e têm tamanho aproximado
 * constante na tela. O visualizador só mostra e devolve o id da alça sob o ponteiro; a regra do arrasto fica no app.
 */

export type EixoAlca = 0 | 1 | 2;
export type FaceAlca = 'min' | 'max';
/** `"<eixo>:<face>"` (ex.: `0:max`) ou `mover`. */
export type IdAlcaPeca = `${EixoAlca}:${FaceAlca}` | 'mover';

export interface AlvoAlcasPeca {
  /** Caixa da peça (metros). */
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  /** Eixo da espessura de uma prateleira ou divisória: ganha a seta de mover no lugar das setas das duas faces dele. */
  moverEixo?: EixoAlca | null;
}

/** Id da alça de uma face. */
export function idDaAlca(eixo: EixoAlca, face: FaceAlca): IdAlcaPeca {
  return `${eixo}:${face}`;
}

/** Eixo e face de um id de alça; `mover` e ids inválidos devolvem `null`. */
export function lerIdDaAlca(id: string): { eixo: EixoAlca; face: FaceAlca } | null {
  const m = /^([012]):(min|max)$/.exec(id);
  return m === null ? null : { eixo: Number(m[1]) as EixoAlca, face: m[2] as FaceAlca };
}

/** Posição (m) do centro da face, ou do centro da peça para `mover`. */
export function centroDaAlca(alvo: AlvoAlcasPeca, id: IdAlcaPeca): [number, number, number] {
  const c: [number, number, number] = [(alvo.min[0] + alvo.max[0]) / 2, (alvo.min[1] + alvo.max[1]) / 2, (alvo.min[2] + alvo.max[2]) / 2];
  const l = lerIdDaAlca(id);
  if (l !== null) c[l.eixo] = l.face === 'max' ? alvo.max[l.eixo] : alvo.min[l.eixo];
  return c;
}

/** Alças que existem para o alvo, na ordem X-, X+, Y-, Y+, Z-, Z+ (+ `mover`). */
export function alcasDoAlvo(alvo: AlvoAlcasPeca): IdAlcaPeca[] {
  const ids: IdAlcaPeca[] = [];
  for (const eixo of [0, 1, 2] as const) {
    if (alvo.moverEixo === eixo) continue;
    ids.push(idDaAlca(eixo, 'min'), idDaAlca(eixo, 'max'));
  }
  if (alvo.moverEixo !== undefined && alvo.moverEixo !== null) ids.push('mover');
  return ids;
}

const CORES_EIXO = [0xe5484d, 0x30a46c, 0x3e63dd] as const;
const COR_HOVER = 0xffb224;
const COR_MOVER = 0xf76b15;
const RENDER_ORDER = 50;
/** Tamanho da seta como fração da distância da câmera. */
const FRACAO_TELA = 0.07;

interface Alca {
  id: IdAlcaPeca;
  grupo: THREE.Group;
  visual: THREE.Mesh[];
  proxy: THREE.Mesh;
  cor: number;
}

export class AlcasPeca {
  private readonly grupo = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly geoSeta: THREE.BufferGeometry;
  private readonly geoProxy = new THREE.CylinderGeometry(0.45, 0.45, 1.6, 8);
  private readonly matProxy = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false });
  private readonly materiais = new Map<number, THREE.MeshBasicMaterial>();
  private alcas: Alca[] = [];
  private alvo: AlvoAlcasPeca | null = null;
  private emHover: IdAlcaPeca | null = null;
  private destruido = false;

  constructor(
    raiz: THREE.Object3D,
    private readonly camera: THREE.Camera,
    private readonly canvas: HTMLCanvasElement,
    private readonly agendar: () => void,
  ) {
    // Seta unitária ao longo de +Z: haste (0 a 0,55) e ponta cônica (0,55 a 1).
    const haste = new THREE.CylinderGeometry(0.07, 0.07, 0.55, 8).rotateX(Math.PI / 2).translate(0, 0, 0.275);
    const ponta = new THREE.ConeGeometry(0.22, 0.45, 12).rotateX(Math.PI / 2).translate(0, 0, 0.775);
    this.geoSeta = mesclar(haste, ponta);
    this.grupo.visible = false;
    this.grupo.userData = { semPick: true };
    raiz.add(this.grupo);
  }

  private material(cor: number): THREE.MeshBasicMaterial {
    let m = this.materiais.get(cor);
    if (m === undefined) {
      m = new THREE.MeshBasicMaterial({ color: cor, depthTest: false, depthWrite: false, toneMapped: false });
      this.materiais.set(cor, m);
    }
    return m;
  }

  /** Mostra as alças da peça (caixa em metros); `null` esconde. Pode ser chamado de novo a cada passo do arrasto. */
  definirAlvo(alvo: AlvoAlcasPeca | null): void {
    if (this.destruido) return;
    const idsAntes = this.alcas.map((a) => a.id).join('|');
    this.alvo = alvo;
    const ids = alvo === null ? [] : alcasDoAlvo(alvo);
    if (ids.join('|') !== idsAntes) this.reconstruir(ids);
    this.atualizar();
    this.grupo.visible = alvo !== null;
    this.agendar();
  }

  private reconstruir(ids: IdAlcaPeca[]): void {
    for (const a of this.alcas) this.grupo.remove(a.grupo);
    this.alcas = ids.map((id) => {
      const l = lerIdDaAlca(id);
      const cor = l === null ? COR_MOVER : CORES_EIXO[l.eixo];
      const grupo = new THREE.Group();
      const visual = [new THREE.Mesh(this.geoSeta, this.material(cor))];
      // Seta de mover: segunda ponta no sentido oposto (seta dupla).
      if (l === null) {
        const volta = new THREE.Mesh(this.geoSeta, this.material(cor));
        volta.rotation.x = Math.PI;
        visual.push(volta);
      }
      for (const v of visual) {
        v.renderOrder = RENDER_ORDER;
        grupo.add(v);
      }
      const proxy = new THREE.Mesh(this.geoProxy, this.matProxy);
      proxy.rotation.x = Math.PI / 2;
      proxy.position.z = 0.8;
      grupo.add(proxy);
      this.grupo.add(grupo);
      return { id, grupo, visual, proxy, cor };
    });
  }

  /** Reposiciona e reescala as setas (tamanho constante na tela); chamado também ao orbitar. */
  atualizar(): void {
    if (this.alvo === null || this.destruido) return;
    const cam = this.camera.position;
    for (const a of this.alcas) {
      const c = centroDaAlca(this.alvo, a.id);
      const l = lerIdDaAlca(a.id);
      const dist = Math.max(0.05, Math.hypot(cam.x - c[0], cam.y - c[1], cam.z - c[2]));
      const escala = dist * FRACAO_TELA;
      a.grupo.position.set(c[0], c[1], c[2]);
      a.grupo.scale.setScalar(escala);
      const dir = new THREE.Vector3(0, 0, 1);
      if (l !== null) {
        const v = [0, 0, 0];
        v[l.eixo] = l.face === 'max' ? 1 : -1;
        dir.set(v[0]!, v[1]!, v[2]!);
      } else {
        const v = [0, 0, 0];
        v[this.alvo.moverEixo ?? 2] = 1;
        dir.set(v[0]!, v[1]!, v[2]!);
        // A seta dupla fica centrada: recua meio comprimento para a haste atravessar o centro da peça.
      }
      a.grupo.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      // Seta de face parte da face (um respiro); a de mover é dupla e parte do centro.
      if (l !== null) a.grupo.position.addScaledVector(dir, escala * 0.1);
    }
  }

  private ndc(clientX: number, clientY: number): THREE.Vector2 | null {
    const r = this.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  }

  /** Id da alça sob o ponteiro (ou null). Não altera nada. */
  pick(clientX: number, clientY: number): IdAlcaPeca | null {
    if (this.alvo === null || this.destruido) return null;
    const ndc = this.ndc(clientX, clientY);
    if (ndc === null) return null;
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    let melhor: { id: IdAlcaPeca; d: number } | null = null;
    for (const a of this.alcas) {
      a.grupo.updateMatrixWorld(true);
      const alvos = [a.proxy, ...a.visual];
      const hit = this.raycaster.intersectObjects(alvos, false)[0];
      if (hit !== undefined && (melhor === null || hit.distance < melhor.d)) melhor = { id: a.id, d: hit.distance };
    }
    return melhor?.id ?? null;
  }

  /** Realça a alça sob o ponteiro (ou tira o realce). */
  hover(clientX: number, clientY: number): IdAlcaPeca | null {
    const id = this.pick(clientX, clientY);
    this.definirRealce(id);
    return id;
  }

  /** Realça a alça `id` (ou nenhuma). */
  definirRealce(id: IdAlcaPeca | null): void {
    if (id === this.emHover) return;
    this.emHover = id;
    for (const a of this.alcas) {
      const cor = a.id === id ? COR_HOVER : a.cor;
      for (const v of a.visual) v.material = this.material(cor);
    }
    this.agendar();
  }

  destruir(): void {
    if (this.destruido) return;
    this.destruido = true;
    this.grupo.removeFromParent();
    this.geoSeta.dispose();
    this.geoProxy.dispose();
    this.matProxy.dispose();
    for (const m of this.materiais.values()) m.dispose();
    this.materiais.clear();
    this.alcas = [];
  }
}

/** Junta duas geometrias indexadas simples numa só (sem depender de utilitários extras do three). */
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
