import * as THREE from 'three';
import { cosSenDirecao, grausDirecaoLaje, isSlab, levelElevation, slabRiseAt, type Id, type Project } from '@hestia/model';

/** Comprimento da seta da direção da armadura no 3D (m): um quarto da diagonal da laje, entre 0,5 m e 3 m. */
export function comprimentoSetaDirecaoLaje(boundary: readonly { x: number; y: number }[]): number {
  if (boundary.length === 0) return 0.5;
  const xs = boundary.map((q) => q.x);
  const ys = boundary.map((q) => q.y);
  return Math.min(3, Math.max(0.5, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 4));
}

/** Centro da laje (centroide do contorno; média dos vértices se a área for zero). */
export function centroDaLaje(boundary: readonly { x: number; y: number }[]): { x: number; y: number } {
  if (boundary.length === 0) return { x: 0, y: 0 };
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < boundary.length; i++) {
    const p = boundary[i]!;
    const q = boundary[(i + 1) % boundary.length]!;
    const k = p.x * q.y - q.x * p.y;
    a += k;
    cx += (p.x + q.x) * k;
    cy += (p.y + q.y) * k;
  }
  if (Math.abs(a) < 1e-12) {
    return {
      x: boundary.reduce((s, v) => s + v.x, 0) / boundary.length,
      y: boundary.reduce((s, v) => s + v.y, 0) / boundary.length,
    };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

interface Seta {
  id: Id;
  x: number;
  y: number;
  z: number;
  graus: number;
  comprimento: number;
}

/**
 * Setas de direção da armadura das lajes selecionadas na vista 3D. Ficam numa camada própria fora do modelo e do
 * picking; só a geometria da seta é refeita quando a seleção, a direção ou a posição das lajes mudam (nada do projeto é
 * recalculado).
 */
export class SetasDirecaoLaje3d {
  readonly camada = new THREE.Group();
  private malha: THREE.LineSegments | null = null;
  private material: THREE.LineBasicMaterial | null = null;
  private chave = '';
  private cor = '';
  private itens: Seta[] = [];

  constructor(raiz: THREE.Object3D) {
    this.camada.name = 'setas-direcao-laje';
    this.camada.userData = { setaDirecaoLaje: true, semPick: true, naoCapturar: true };
    raiz.add(this.camada);
  }

  /** Quantidade de setas desenhadas (diagnóstico e testes). */
  quantidade(): number {
    return this.itens.length;
  }

  /** Itens da última atualização, com o id da laje e o ângulo resolvido. */
  itensAtuais(): readonly Readonly<Seta>[] {
    return this.itens;
  }

  /** Atualiza as setas da seleção; a cor vem do tema e `ocultos` exclui lajes ocultas na vista. */
  atualizar(project: Project | null, selection: readonly Id[], cor: string, ocultos?: ReadonlySet<Id>): void {
    const itens: Seta[] = [];
    if (project) {
      for (const id of selection) {
        if (ocultos?.has(id)) continue;
        const el = project.elements[id];
        if (!isSlab(el)) continue;
        const centro = centroDaLaje(el.boundary);
        const z = levelElevation(project, el.levelId) + el.heightOffset + slabRiseAt(el.slope, centro) + 0.02;
        itens.push({
          id,
          x: centro.x,
          y: centro.y,
          z,
          graus: grausDirecaoLaje(project, el),
          comprimento: comprimentoSetaDirecaoLaje(el.boundary),
        });
      }
    }
    const chave = `${cor}|${itens.map((s) => `${s.id}:${s.x.toFixed(5)},${s.y.toFixed(5)},${s.z.toFixed(5)},${s.graus.toFixed(4)},${s.comprimento.toFixed(4)}`).join(';')}`; // units-ok: chave interna de cache
    if (chave === this.chave) return;
    this.chave = chave;
    this.itens = itens;
    if (itens.length === 0) {
      this.removerMalha();
      return;
    }
    const pos: number[] = [];
    for (const s of itens) {
      const { cos, sen } = cosSenDirecao(s.graus);
      const u = { x: cos, y: sen };
      const meia = s.comprimento / 2;
      const ponta = { x: s.x + u.x * meia, y: s.y + u.y * meia };
      const inicio = { x: s.x - u.x * meia, y: s.y - u.y * meia };
      const back = { x: -u.x, y: -u.y };
      const pontaPx = Math.max(0.08, s.comprimento * 0.18);
      const wing = (a: number): { x: number; y: number } => ({
        x: ponta.x + pontaPx * (back.x * Math.cos(a) - back.y * Math.sin(a)),
        y: ponta.y + pontaPx * (back.x * Math.sin(a) + back.y * Math.cos(a)),
      });
      const w1 = wing(Math.PI / 6);
      const w2 = wing(-Math.PI / 6);
      pos.push(inicio.x, inicio.y, s.z, ponta.x, ponta.y, s.z);
      pos.push(w1.x, w1.y, s.z, ponta.x, ponta.y, s.z);
      pos.push(w2.x, w2.y, s.z, ponta.x, ponta.y, s.z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (!this.malha) {
      this.material = new THREE.LineBasicMaterial({ color: cor, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
      this.malha = new THREE.LineSegments(geo, this.material);
      this.malha.name = 'seta-direcao-laje';
      this.malha.renderOrder = 1000;
      this.malha.frustumCulled = false;
      this.malha.raycast = () => undefined;
      this.malha.userData = { setaDirecaoLaje: true, semPick: true, naoCapturar: true };
      this.camada.add(this.malha);
    } else {
      this.malha.geometry.dispose();
      this.malha.geometry = geo;
      if (this.material && this.cor !== cor) this.material.color.set(cor);
    }
    this.cor = cor;
  }

  private removerMalha(): void {
    if (!this.malha) return;
    this.camada.remove(this.malha);
    this.malha.geometry.dispose();
    this.malha = null;
  }

  /** Tira a seta atual (o projeto foi trocado ou a cena vai ser descartada). */
  limpar(): void {
    this.chave = '';
    this.itens = [];
    this.removerMalha();
  }

  dispose(): void {
    this.limpar();
    this.material?.dispose();
    this.material = null;
    this.camada.removeFromParent();
  }
}

