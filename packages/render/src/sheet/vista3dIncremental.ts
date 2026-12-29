import * as THREE from 'three';
import {
  criarCenaPartesVista3dWasm,
  definirParteVista3dWasm,
  destruirCenaPartesVista3dWasm,
  linhasOcultasPartesVista3dWasm,
  removerParteVista3dWasm,
  statsVista3dPartesWasm,
  vista3dPartesWasmDisponivel,
  type StatsVista3dPartesWasm,
} from '@hestia/geom';
import { type ResolvedLevel } from '@hestia/engine';
import { type Id, type Project, type SheetViewport } from '@hestia/model';
import { parametrosDaCameraVista3d } from './vista3dCamera.ts';
import { CHAVE_PARTE_GLOBAL, ConstrutorVetoresPorParte } from './vista3dNiveis.ts';

/**
 * Motor incremental de linhas ocultas da vista 3D vetorial por pavimento + parte global.
 * Reaproveita o BVH e os segmentos de arestas intactas no Wasm após edições locais. O que mudou é medido no próprio Wasm,
 * pelos triângulos de cada parte redefinida: nada depende de quem chama descrever a edição.
 */

const ID_GLOBAL = 0x7fffffff;

export class MotorPartesVista3d {
  private construtor = new ConstrutorVetoresPorParte();
  private handle = 0;
  private idsPorChave = new Map<string, number>();
  private proxId = 1;
  private box = new THREE.Box3();
  private boxEnquadramento = new THREE.Box3();

  private idDaChave(chave: string): number {
    if (chave === CHAVE_PARTE_GLOBAL) return ID_GLOBAL;
    let id = this.idsPorChave.get(chave);
    if (id === undefined) {
      id = this.proxId++;
      this.idsPorChave.set(chave, id);
    }
    return id;
  }

  /**
   * Redefine no Wasm as partes que mudaram. Devolve falso se o módulo não aceitar. Em qualquer falha o motor é zerado
   * (o próximo pedido recalcula tudo): nunca fica com parte dada como atualizada sem ter sido.
   */
  atualizarProjeto(p: Project, resolvidos?: ReadonlyMap<Id, ResolvedLevel>): boolean {
    if (!vista3dPartesWasmDisponivel()) return false;
    if (this.handle === 0) {
      this.handle = criarCenaPartesVista3dWasm();
      if (this.handle === 0) return false;
    }
    let completo = false;
    try {
      completo = this.definirPartes(p, resolvidos);
    } finally {
      if (!completo) this.limpar();
    }
    return completo;
  }

  private definirPartes(p: Project, resolvidos?: ReadonlyMap<Id, ResolvedLevel>): boolean {
    const conj = this.construtor.atualizar(p, false, resolvidos);
    for (const chaveRem of conj.removidas) {
      const id = this.idsPorChave.get(chaveRem);
      if (id !== undefined) removerParteVista3dWasm(this.handle, id);
      this.idsPorChave.delete(chaveRem);
    }
    for (const chave of conj.sujas) {
      const v = conj.partes.get(chave);
      if (!v) continue;
      if (!definirParteVista3dWasm(this.handle, this.idDaChave(chave), v.trianglePositions, v.triangleIndices, v.edges)) return false;
    }
    this.box.copy(conj.box);
    this.boxEnquadramento.copy(conj.boxEnquadramento);
    return true;
  }

  linhasOcultas(p: Project, vp: SheetViewport): Float32Array | null {
    if (this.handle === 0 || this.box.isEmpty()) return new Float32Array(0);
    const params = parametrosDaCameraVista3d(p, vp, this.box, this.boxEnquadramento);
    return linhasOcultasPartesVista3dWasm(this.handle, params);
  }

  stats(): StatsVista3dPartesWasm | null {
    return this.handle === 0 ? null : statsVista3dPartesWasm(this.handle);
  }

  limpar(): void {
    const handle = this.handle;
    this.handle = 0;
    if (handle !== 0) {
      try {
        destruirCenaPartesVista3dWasm(handle);
      } catch {
        /* módulo interrompido por uma falha: não há mais o que liberar */
      }
    }
    this.construtor.limpar();
    this.idsPorChave.clear();
    this.proxId = 1;
    this.box.makeEmpty();
    this.boxEnquadramento.makeEmpty();
  }
}
