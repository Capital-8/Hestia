import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';

const espiao = vi.hoisted(() => ({ malhas: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => {
      espiao.malhas++;
      return m.malhaDoComponente(...a);
    },
  };
});

import { buildComponentSolids } from './componentSolids.ts';
import { pickElement } from './pick3d.ts';

/*
 * Fluidez do pick 3D com 500 spots: selecionar não recalcula malha nenhuma; mover ou inserir um refaz só a peça dele;
 * o pick reaproveita os BVHs entre chamadas e fica dentro de um teto folgado.
 */

const SPOT = 'fam_luz_spot_embutir';
const LARGURA = 800;
const ALTURA = 600;
const OPCOES = { viewportWidth: LARGURA, viewportHeight: ALTURA };

function projetoComSpots(n: number): Project {
  const base = createEmptyProject('spots-fluidez');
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
      x: i * 0.6,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: id,
    };
  }
  return { ...base, componentFamilies: { [fam.id]: fam }, elements };
}

function cenaDosLotes(p: Project): THREE.Scene {
  const scene = new THREE.Scene();
  for (const lote of buildComponentSolids(p, p.levels[0]!.id)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(lote.positions), 3));
    g.setIndex(Array.from(lote.indices));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.userData = { kind: lote.category, ranges: lote.ids };
    scene.add(m);
  }
  return scene;
}

function cameraParaSpot(p: Project, id: string, distancia: number): THREE.PerspectiveCamera {
  const c = p.elements[id] as Component;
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

describe('fluidez do pick 3D com 500 peças', () => {
  it('50 cliques (9/6/4 m) não recalculam malhas e ficam no teto de tempo; mover/inserir refaz só uma peça', () => {
    // Aquecimento dos caches de família/malha local antes de contar.
    buildComponentSolids(projetoComSpots(4), 'lv_0');
    const store = new ProjectStore(projetoComSpots(500));
    const cena = cenaDosLotes(store.project);
    espiao.malhas = 0;

    const cameras: Array<{ id: string; cam: THREE.PerspectiveCamera }> = [];
    for (let k = 0; k < 50; k++) {
      const id = `spot${(k * 7) % 500}`;
      cameras.push({ id, cam: cameraParaSpot(store.project, id, [9, 6, 4][k % 3]!) });
    }
    // Um pick de aquecimento monta os blocos que o primeiro raio toca.
    expect(pickElement(cena, cameras[0]!.cam, { x: 0, y: 0 }, OPCOES)?.id).toBe(cameras[0]!.id);

    espiao.malhas = 0;
    const t0 = performance.now();
    let acertos = 0;
    for (const { id, cam } of cameras) {
      if (pickElement(cena, cam, { x: 0, y: 0 }, OPCOES)?.id === id) acertos++;
    }
    const msPick = performance.now() - t0;
    expect(acertos).toBe(50);
    expect(espiao.malhas).toBe(0);
    expect(msPick).toBeLessThan(5000);

    espiao.malhas = 0;
    const t1 = performance.now();
    store.exec({ type: 'updateComponent', id: 'spot0', patch: { x: 1.5, y: 1.5 } });
    buildComponentSolids(store.project, 'lv_0');
    const msMov = performance.now() - t1;
    expect(espiao.malhas).toBe(1);
    expect(msMov).toBeLessThan(5000);

    espiao.malhas = 0;
    const t2 = performance.now();
    store.exec({
      type: 'addComponent',
      component: {
        id: 'spotNova',
        kind: 'component',
        familyId: SPOT,
        typeId: 'padrao',
        levelId: 'lv_0',
        x: 20,
        y: 20,
        z: 0,
        rotation: 0,
        mirrored: false,
        mark: 'spotNova',
      },
    });
    buildComponentSolids(store.project, 'lv_0');
    const msIns = performance.now() - t2;
    expect(espiao.malhas).toBe(1);
    expect(msIns).toBeLessThan(5000);
  }, 60_000);
});
