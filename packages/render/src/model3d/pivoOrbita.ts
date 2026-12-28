import * as THREE from 'three';
import type { Id } from '@hestia/model';
import type { OrbitCamera } from './orbit.ts';
import { firstSurfaceDistance, type LeitorDeIdsGpu } from './pick3d.ts';

interface CenaDaOrbita {
  readonly scene: THREE.Object3D;
  readonly orbit: OrbitCamera;
  selectionBounds(ids: readonly Id[]): THREE.Box3 | null;
}

/** O ponto aparece na tela (na frente da câmera e dentro da área de desenho)? */
function naTela(p: THREE.Vector3, camera: THREE.Camera): boolean {
  if (p.clone().applyMatrix4(camera.matrixWorldInverse).z >= 0) return false;
  const q = p.clone().project(camera);
  return Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1;
}

/** Ponto da primeira superfície do modelo sob o cursor, ou null (linhas e o chão não contam). */
function superficieSob(raiz: THREE.Object3D, camera: THREE.Camera, ndc: { x: number; y: number }, gpu?: LeitorDeIdsGpu | null): THREE.Vector3 | null {
  const naGpu = gpu?.ler(ndc, camera);
  if (naGpu) return new THREE.Vector3(naGpu.point.x, naGpu.point.y, naGpu.point.z);
  const raio = new THREE.Raycaster();
  raio.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const d = firstSurfaceDistance(raiz, raio.ray.origin, raio.ray.direction);
  return d === null ? null : raio.ray.at(d, new THREE.Vector3());
}

/**
 * Ponto em torno do qual o arrasto gira: o centro da seleção, se aparece na tela; senão a superfície sob o cursor; senão
 * a do centro da tela; senão o último pivô ainda visível. Null = o alvo da câmera (nada do modelo à vista).
 */
export function pivoDaOrbita(cena: CenaDaOrbita, selecao: readonly Id[], ndc: { x: number; y: number }, gpu?: LeitorDeIdsGpu | null): THREE.Vector3 | null {
  const camera = cena.orbit.camera;
  const caixa = selecao.length > 0 ? cena.selectionBounds(selecao) : null;
  if (caixa && !caixa.isEmpty()) {
    const centro = caixa.getCenter(new THREE.Vector3());
    if (naTela(centro, camera)) return centro;
  }
  const achado = superficieSob(cena.scene, camera, ndc, gpu) ?? superficieSob(cena.scene, camera, { x: 0, y: 0 });
  if (achado) return achado;
  const ultimo = cena.orbit.pivo;
  return ultimo && naTela(ultimo, camera) ? ultimo : null;
}

/**
 * Ponto do modelo que a roda do mouse segura sob o cursor. Ele não sai do lugar na tela durante o zoom, então a mesma
 * busca vale para o giro inteiro da roda: só procura de novo quando o cursor ou a câmera mudam por outro motivo.
 */
export class AncoraDoZoom {
  private chave = '';
  private ponto: THREE.Vector3 | null = null;

  private static chaveDe(o: OrbitCamera, ndc: { x: number; y: number }): string {
    return [ndc.x, ndc.y, ...o.target.toArray(), o.distance, o.azimuth, o.elevation, o.ortho].join();
  }

  /** Um passo da roda. Sem modelo sob o cursor, aproxima ou afasta pelo centro da tela. */
  passo(cena: CenaDaOrbita, ndc: { x: number; y: number }, delta: number, gpu?: LeitorDeIdsGpu | null): void {
    const o = cena.orbit;
    if (this.chave !== AncoraDoZoom.chaveDe(o, ndc)) this.ponto = superficieSob(cena.scene, o.camera, ndc, gpu);
    let atravessou = false;
    if (this.ponto) atravessou = o.zoomNoPonto(delta, this.ponto);
    else o.zoom(delta);
    // Depois de atravessar, o ponto ficou para trás: o próximo passo procura o que está à frente.
    this.chave = atravessou ? '' : AncoraDoZoom.chaveDe(o, ndc);
  }
}
