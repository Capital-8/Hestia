/**
 * Antes de fotografar o 3D: o que se quer ver existe e cabe na imagem? Uma foto vazia faz a IA achar que terminou (ou
 * que errou a câmera) quando a peça principal nem foi criada.
 */

import { ActionError } from '@hestia/action-api';
import type { Project } from '@hestia/model';
import { extensaoDoModelo } from '@hestia/render';
import * as THREE from 'three';
import { solidosDe, uniao } from './criador/geometria.ts';

export function conferirEnquadramento(p: Project, camera: THREE.Camera | null): void {
  const caixas: THREE.Box3[] = [];
  const vazios: string[] = [];
  let outros = 0;
  for (const el of Object.values(p.elements)) {
    const familia = el.kind === 'component' ? p.componentFamilies?.[el.familyId] : undefined;
    if (el.kind !== 'component' || !familia) {
      outros += 1;
      continue;
    }
    const caixa = uniao(solidosDe(familia).solidos);
    if (!caixa) {
      vazios.push(`"${familia.nome}" (${familia.id})`);
      continue;
    }
    // Folga de giro: o raio em planta vale para qualquer rotação.
    const raio = Math.hypot(Math.max(Math.abs(caixa.min[0]), Math.abs(caixa.max[0])), Math.max(Math.abs(caixa.min[1]), Math.abs(caixa.max[1]))) / 1000;
    caixas.push(new THREE.Box3(new THREE.Vector3(el.x - raio, el.y - raio, -5), new THREE.Vector3(el.x + raio, el.y + raio, 60)));
  }
  const plano = outros > 0 ? extensaoDoModelo(p) : null;
  if (plano) caixas.push(new THREE.Box3(new THREE.Vector3(plano.minX - 1, plano.minY - 1, -5), new THREE.Vector3(plano.maxX + 1, plano.maxY + 1, 60)));
  if (caixas.length === 0) {
    if (vazios.length && outros === 0) {
      throw new ActionError('not_found', `nada para fotografar: o móvel ${vazios.join(', ')} não tem nenhum corpo (a criação falhou ou nada foi gravado). Confira o erro da última ação e crie o corpo antes da foto.`);
    }
    return;
  }
  if (!camera) return;
  camera.updateMatrixWorld();
  const visao = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  if (caixas.some((c) => visao.intersectsBox(c))) return;
  const tudo = caixas.reduce((a, b) => a.union(b), new THREE.Box3());
  // units-ok: mensagem de erro para a IA, em metros como o parâmetro da câmera
  const n = (v: number): string => v.toFixed(2);
  throw new ActionError('invalid_params', `o modelo não aparece neste enquadramento: ele ocupa x ${n(tudo.min.x)} a ${n(tudo.max.x)} m e y ${n(tudo.min.y)} a ${n(tudo.max.y)} m. Aponte "camera.target" para lá.`);
}
