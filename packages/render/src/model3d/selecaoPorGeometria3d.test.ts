import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Id } from '@hestia/model';
import { idsNaCaixaDaTela } from './selecaoPorCaixa3d.ts';

function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  c.position.set(0, 0, 10);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld(true);
  return c;
}

/** Uma parede fina em diagonal no plano da tela: a envolvente dela é um quadrado grande, quase todo vazio. */
function diagonal(id: Id): THREE.Scene {
  const geo = new THREE.BoxGeometry(5, 0.1, 0.1);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.rotation.z = Math.PI / 4;
  mesh.userData = { kind: 'wall', ranges: [{ id, start: 0, count: geo.index!.count }] };
  const s = new THREE.Scene();
  s.add(mesh);
  return s;
}

/** Canto superior esquerdo da envolvente, longe da diagonal (que vai do canto inferior esquerdo ao superior direito). */
const CANTO_VAZIO = { x0: -0.35, y0: 0.2, x1: -0.2, y1: 0.35 };
const SOBRE_A_PECA = { x0: -0.05, y0: -0.05, x1: 0.05, y1: 0.05 };

describe('caixa pela geometria real', () => {
  it('soltar a caixa dentro da envolvente, sem tocar a peça, não seleciona', () => {
    expect(idsNaCaixaDaTela(diagonal('a'), camera(), CANTO_VAZIO, 'cruzamento')).toEqual([]);
  });

  it('tocar a peça seleciona no cruzamento e não na janela', () => {
    expect(idsNaCaixaDaTela(diagonal('a'), camera(), SOBRE_A_PECA, 'cruzamento')).toEqual(['a']);
    expect(idsNaCaixaDaTela(diagonal('a'), camera(), SOBRE_A_PECA, 'janela')).toEqual([]);
  });

  it('peça atravessando o plano da câmera: só o trecho visível conta', () => {
    // Barra ao lado da câmera, de trás dela até longe: na tela ocupa só a metade direita.
    const geo = new THREE.BoxGeometry(0.1, 0.1, 40);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    mesh.position.set(1, 0, 0);
    mesh.userData = { kind: 'wall', ranges: [{ id: 'b', start: 0, count: geo.index!.count }] };
    const s = new THREE.Scene();
    s.add(mesh);
    expect(idsNaCaixaDaTela(s, camera(), { x0: -1, y0: -1, x1: -0.5, y1: 1 }, 'cruzamento')).toEqual([]);
    expect(idsNaCaixaDaTela(s, camera(), { x0: 0.2, y0: -0.2, x1: 0.4, y1: 0.2 }, 'cruzamento')).toEqual(['b']);
  });
});
