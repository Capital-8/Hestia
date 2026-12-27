/**
 * Detalhe das plantas na vista 3D de trabalho pelo tamanho na tela. Cada espécie tem a malha de perto e, se alguma
 * planta fica pequena, a de longe: as duas com capacidade para todas as instâncias, preenchidas de novo (sem criar
 * objetos) quando o conjunto das que estão perto muda. Sem câmera (exportação, testes) tudo fica na de perto.
 */
import * as THREE from 'three';
import type { Id } from '@hestia/model';
import type { CameraLod } from './componentSolidsLod.ts';
import { pixelsDoTamanho } from './lodComponentes3d.ts';

/** Árvores e palmeiras usam a malha de perto a partir deste tamanho na tela (px). */
export const PIXELS_DE_PERTO_ARVORE = 80;
/** Abaixo desta altura/copa (m) é forração, arbusto ou vaso: a troca só vale quando a planta já é um ponto na tela. */
const PORTE_ARVORE_M = 2;
/** Forração, arbusto e vaso só trocam abaixo deste tamanho (px): acima disso a falta de folhas aparece. */
export const PIXELS_DE_PERTO_FORRACAO = 16;

export class DetalheDaEspecie {
  private longe: THREE.InstancedMesh | null = null;
  private readonly deLonge: Uint8Array;

  constructor(
    private readonly perto: THREE.InstancedMesh,
    private readonly criarLonge: () => THREE.InstancedMesh,
    /** Uma matriz, um dono, um centro (xyz) e um tamanho (m) por planta. */
    private readonly matrizes: Float32Array,
    private readonly donos: readonly Id[],
    private readonly centros: Float32Array,
    private readonly tamanhos: Float32Array,
  ) {
    this.deLonge = new Uint8Array(donos.length);
  }

  /** `true` quando alguma planta trocou de malha. */
  ajustar(camera: CameraLod | null): boolean {
    let mudou = false;
    let nLonge = 0;
    for (let i = 0; i < this.donos.length; i++) {
      let longe = 0;
      if (camera) {
        const d = Math.hypot(camera.x - this.centros[i * 3]!, camera.y - this.centros[i * 3 + 1]!, camera.z - this.centros[i * 3 + 2]!);
        longe = pixelsDoTamanho(this.tamanhos[i]!, Math.max(0.05, d), camera.fovGraus, camera.alturaTelaPx) < (this.tamanhos[i]! < PORTE_ARVORE_M ? PIXELS_DE_PERTO_FORRACAO : PIXELS_DE_PERTO_ARVORE) ? 1 : 0;
      }
      nLonge += longe;
      if (longe !== this.deLonge[i]) {
        this.deLonge[i] = longe;
        mudou = true;
      }
    }
    if (!mudou) return false;
    if (nLonge > 0) this.longe ??= this.criarLonge();
    this.preencher(this.perto, 0);
    if (this.longe) this.preencher(this.longe, 1);
    return true;
  }

  private preencher(mesh: THREE.InstancedMesh, longe: number): void {
    const destino = mesh.instanceMatrix.array as Float32Array;
    const donos = mesh.userData.instanciaIds as Id[];
    let n = 0;
    for (let i = 0; i < this.donos.length; i++) {
      if (this.deLonge[i] !== longe) continue;
      for (let k = 0; k < 16; k++) destino[n * 16 + k] = this.matrizes[i * 16 + k]!;
      donos[n] = this.donos[i]!;
      n++;
    }
    donos.length = n;
    mesh.count = n;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere = null;
    mesh.boundingBox = null;
  }
}
