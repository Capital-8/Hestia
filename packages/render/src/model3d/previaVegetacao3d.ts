import * as THREE from 'three';
import { obterEspecieVegetacao } from '../vegetacao/catalogo.ts';
import { gerarMalhaVegetacao } from '../vegetacao/gerador.ts';
import { geometriaThree, materialDoSlotVegetacao, SLOTS } from './vegetacao3d.ts';
import type { TexturasProvedor3D } from './texturas3d.ts';

/** O que a prévia desenha: a própria planta ou a faixa de parede da trepadeira. */
export type FantasmaVegetacao3d =
  | { tipo: 'planta'; especieId: string; x: number; y: number; z: number; altura: number; copa: number; giro: number }
  | { tipo: 'faixa'; pontos: ReadonlyArray<readonly [number, number, number]> };

const OPACIDADE = 0.5;
const COR_FAIXA = 0x16a34a;

interface MalhaDaEspecie {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial[]>;
  alturaM: number;
  copaM: number;
}

/**
 * Prévia 3D translúcida da vegetação sob o cursor. A malha de cada espécie é montada uma vez e guardada; o movimento
 * do mouse só troca posição, giro e escala. Fica fora do raio de seleção e das capturas.
 */
export class PreviaVegetacao3d {
  readonly grupo = new THREE.Group();
  texturas: TexturasProvedor3D | null = null;
  private readonly especies = new Map<string, MalhaDaEspecie>();
  private faixa: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  private chaveFaixa = '';
  /** Quantas malhas de espécie foram montadas (diagnóstico e testes). */
  montagens = 0;

  constructor() {
    this.grupo.name = 'previa-vegetacao';
    this.grupo.userData = { ghost: true, semPick: true, naoCapturar: true, naoRender: true };
    this.grupo.visible = false;
  }

  atualizar(f: FantasmaVegetacao3d | null): void {
    this.grupo.visible = f !== null;
    for (const c of this.grupo.children) c.visible = false;
    if (!f) return;
    if (f.tipo === 'faixa') this.mostrarFaixa(f.pontos);
    else this.mostrarPlanta(f);
  }

  private mostrarPlanta(f: Extract<FantasmaVegetacao3d, { tipo: 'planta' }>): void {
    const m = this.malhaDa(f.especieId);
    this.completarTexturas(m.mesh.material);
    m.mesh.visible = true;
    m.mesh.position.set(f.x, f.y, f.z);
    m.mesh.rotation.set(0, 0, f.giro);
    m.mesh.scale.set(f.copa / m.copaM, f.copa / m.copaM, f.altura / m.alturaM);
  }

  private malhaDa(especieId: string): MalhaDaEspecie {
    let m = this.especies.get(especieId);
    if (m) return m;
    const sp = obterEspecieVegetacao(especieId);
    const malha = gerarMalhaVegetacao({ especieId: sp.id, variacao: 0, idade: 'adulta' });
    const mats = SLOTS.map((s) => {
      const mat = materialDoSlotVegetacao(sp, s, this.texturas);
      mat.transparent = true;
      mat.opacity = OPACIDADE;
      // O recorte da folha compara o alfa já multiplicado pela opacidade.
      mat.alphaTest *= OPACIDADE;
      return mat;
    });
    const mesh = new THREE.Mesh(geometriaThree(malha.lod1), mats);
    mesh.userData = { ghost: true, semPick: true };
    this.grupo.add(mesh);
    m = { mesh, alturaM: malha.alturaM, copaM: malha.diametroCopaM };
    this.especies.set(especieId, m);
    this.montagens += 1;
    return m;
  }

  /** O mapa que ainda carregava quando a malha foi montada entra no lugar da cor média. */
  private completarTexturas(mats: readonly THREE.MeshLambertMaterial[]): void {
    for (const mat of mats) {
      const uri = mat.userData.textura as string | undefined;
      if (!uri || mat.map) continue;
      const map = this.texturas?.obter(uri)?.cor;
      if (!map) continue;
      mat.map = map;
      mat.color.set('#ffffff');
      mat.needsUpdate = true;
    }
  }

  private mostrarFaixa(pontos: ReadonlyArray<readonly [number, number, number]>): void {
    if (!this.faixa) {
      const mat = new THREE.MeshBasicMaterial({ color: COR_FAIXA, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
      this.faixa = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      this.faixa.userData = { ghost: true, semPick: true };
      this.grupo.add(this.faixa);
    }
    this.faixa.visible = true;
    const chave = pontos.map((q) => q.join(',')).join(';'); // units-ok: chave interna de cache
    if (chave === this.chaveFaixa) return;
    this.chaveFaixa = chave;
    const indices: number[] = [];
    for (let i = 0; i + 3 < pontos.length; i += 2) indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
    this.faixa.geometry.dispose();
    this.faixa.geometry = new THREE.BufferGeometry();
    this.faixa.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pontos.flat(), 3));
    this.faixa.geometry.setIndex(indices);
  }

  destruir(): void {
    for (const { mesh } of this.especies.values()) {
      mesh.geometry.dispose();
      for (const m of mesh.material) m.dispose();
    }
    this.especies.clear();
    this.faixa?.geometry.dispose();
    this.faixa?.material.dispose();
    this.faixa = null;
    this.chaveFaixa = '';
    this.grupo.clear();
    this.grupo.removeFromParent();
  }
}
