import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { buildComponentSolids } from './componentSolids.ts';
import { TOLERANCIA_MEP_PX, pickElement } from './pick3d.ts';
import type { ElementRange } from './solids.ts';

/*
 * D10: peças pequenas (spots) selecionáveis no 3D a 9, 6 e 4 m de câmera; o corpo ganha tolerância mínima em pixels
 * (8 px) que cresce em metros com a distância, e entre peças próximas vence a mais próxima do raio, não a primeira.
 */

const LARGURA = 800;
const ALTURA = 600;
const OPCOES = { viewportWidth: LARGURA, viewportHeight: ALTURA };

const SPOT = 'fam_luz_spot_embutir';

function projetoComSpots(n: number, passoX = 0.6): Project {
  const base = createEmptyProject('spots-d10');
  const fam = structuredClone(familiaDaBiblioteca(SPOT)!) as Familia;
  const levelId = base.levels[0]!.id;
  const elements: Record<string, Component> = {};
  for (let i = 0; i < n; i++) {
    const id = `spot${i}`;
    elements[id] = {
      id,
      kind: 'component',
      familyId: fam.id,
      typeId: fam.tipoPadrao ?? null,
      levelId,
      order: i + 1,
      x: i * passoX,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: id,
    };
  }
  return { ...base, componentFamilies: { [fam.id]: fam }, elements };
}

function cenaDosComponentes(p: Project, levelId: string): THREE.Scene {
  const scene = new THREE.Scene();
  for (const lote of buildComponentSolids(p, levelId)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(lote.positions), 3));
    if (lote.normals) g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from(lote.normals), 3));
    g.setIndex(Array.from(lote.indices));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.userData = { kind: lote.category, ranges: lote.ids };
    scene.add(m);
  }
  return scene;
}

/** Câmera em frente ao centro do corpo do spot (a 9, 6 ou 4 m), olhando para ele. */
function cameraParaSpot(p: Project, id: string, distancia: number): THREE.PerspectiveCamera {
  const c = p.elements[id] as Component;
  // Corpo do spot (90 × 90 × 85 mm, origem no canto): centro local em (45, 45, 45) mm.
  const cx = c.x + 0.045;
  const cy = c.y + 0.045;
  const cz = c.z + 0.045;
  const cam = new THREE.PerspectiveCamera(40, LARGURA / ALTURA, 0.1, 500);
  cam.position.set(cx, cy - distancia, cz);
  cam.up.set(0, 0, 1);
  cam.lookAt(cx, cy, cz);
  cam.updateMatrixWorld(true);
  return cam;
}

describe('pickElement: spots pequenos selecionáveis a 9 m, 6 m e 4 m', () => {
  it('15 spots: clicar no centro de cada um seleciona o próprio spot nas três distâncias', () => {
    const p = projetoComSpots(15);
    const cena = cenaDosComponentes(p, p.levels[0]!.id);
    for (const distancia of [9, 6, 4]) {
      for (let i = 0; i < 15; i++) {
        const id = `spot${i}`;
        const cam = cameraParaSpot(p, id, distancia);
        const hit = pickElement(cena, cam, { x: 0, y: 0 }, OPCOES);
        expect(hit?.id, `${id} a ${distancia} m`).toBe(id);
      }
    }
  });

  it('a tolerância mínima é 8 px e cresce em metros com a distância (mesmo raio em pixels)', () => {
    expect(TOLERANCIA_MEP_PX).toBe(8);
    const cena = new THREE.Scene();
    cena.add(malhaDeCaixas([{ id: 'P', size: [0.001, 0.001, 0.001], pos: [0, 0, 0] }]));
    const cam = cameraFrente9m();
    expect(pickElement(cena, cam, { x: (7 * 2) / LARGURA, y: 0 }, OPCOES)?.id).toBe('P');
    expect(pickElement(cena, cam, { x: (12 * 2) / LARGURA, y: 0 }, OPCOES)).toBeNull();
  });
});

/** Malha única com caixas e faixas por elemento (como os lotes das peças MEP). */
function malhaDeCaixas(itens: Array<{ id: string; size: [number, number, number]; pos: [number, number, number] }>): THREE.Mesh {
  const posicoes: number[] = [];
  const indices: number[] = [];
  const ranges: ElementRange[] = [];
  for (const item of itens) {
    const g = new THREE.BoxGeometry(...item.size);
    const p = g.getAttribute('position');
    const idx = g.getIndex()!;
    const base = posicoes.length / 3;
    for (let i = 0; i < p.count; i++) {
      posicoes.push(p.getX(i) + item.pos[0], p.getY(i) + item.pos[1], p.getZ(i) + item.pos[2]);
    }
    const start = indices.length;
    for (let i = 0; i < idx.count; i++) indices.push(idx.getX(i) + base);
    ranges.push({ id: item.id, start, count: indices.length - start });
    g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(posicoes, 3));
  g.setIndex(indices);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  m.userData = { kind: 'electricalFixture', ranges };
  return m;
}

function cameraFrente9m(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(40, LARGURA / ALTURA, 0.1, 500);
  cam.position.set(0, -9, 0);
  cam.up.set(0, 0, 1);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld(true);
  return cam;
}

describe('pickElement: peças próximas — vence a mais próxima do raio, não a primeira', () => {
  it('caixa A na frente mas fora do eixo; caixa B no eixo mais atrás: escolhe B', () => {
    const cena = new THREE.Scene();
    cena.add(malhaDeCaixas([
      { id: 'A', size: [0.05, 0.05, 0.05], pos: [-0.06, 0, 0] },
      { id: 'B', size: [0.05, 0.05, 0.05], pos: [0, 1, 0] },
    ]));
    expect(pickElement(cena, cameraFrente9m(), { x: 0, y: 0 }, OPCOES)?.id).toBe('B');
  });

  it('o mesmo vale com as duas peças em malhas separadas', () => {
    const cena = new THREE.Scene();
    cena.add(malhaDeCaixas([{ id: 'A', size: [0.05, 0.05, 0.05], pos: [-0.06, 0, 0] }]));
    cena.add(malhaDeCaixas([{ id: 'B', size: [0.05, 0.05, 0.05], pos: [0, 1, 0] }]));
    expect(pickElement(cena, cameraFrente9m(), { x: 0, y: 0 }, OPCOES)?.id).toBe('B');
  });
});
