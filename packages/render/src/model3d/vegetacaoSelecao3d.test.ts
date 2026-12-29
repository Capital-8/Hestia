import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createEmptyProject, makeEspalhamento, makePlanta, makeTrepadeira, makeWall, type Id, type Project } from '@hestia/model';
import { Vegetacao3d } from './vegetacao3d.ts';
import { pickElement } from './pick3d.ts';
import { idsNaCaixaDaTela, type RetanguloNdc } from './selecaoPorCaixa3d.ts';
import { RealcesDaCena } from './realceDaCena3d.ts';

function projeto(): Project {
  const p = createEmptyProject();
  const levelId = p.levels[0]!.id;
  const planta = (id: string, x: number) => makePlanta({ id, levelId, especieId: 'clusia', at: { x, y: 0 }, altura: 2, copa: 1.5, giro: 0, semente: 1 });
  p.elements.p1 = { ...planta('p1', 0), order: 1 };
  p.elements.p2 = { ...planta('p2', 6), order: 2 };
  return p;
}

/** Cena com a vegetação e a câmera de frente para a primeira planta. */
function cena() {
  const scene = new THREE.Scene();
  const veg = new Vegetacao3d();
  veg.atualizar(projeto(), new Set(), true);
  scene.add(veg.grupo);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  camera.up.set(0, 0, 1);
  camera.position.set(0, -10, 1);
  camera.lookAt(0, 0, 1);
  camera.updateMatrixWorld(true);
  return { scene, camera };
}

const TUDO: RetanguloNdc = { x0: -1, y0: -1, x1: 1, y1: 1 };

describe('seleção da vegetação na 3D', () => {
  it('o clique na copa escolhe a planta certa; no vazio, nada', () => {
    const { scene, camera } = cena();
    let achado: string | null = null;
    // Varre a copa: as folhas são cartões com vãos, então procura o primeiro pixel cheio perto do centro.
    for (let y = -0.1; y <= 0.15 && !achado; y += 0.01) achado = pickElement(scene, camera, { x: 0.002, y })?.id ?? null;
    expect(achado).toBe('p1');
    expect(pickElement(scene, camera, { x: -0.9, y: 0.9 })).toBeNull();
  });

  it('a caixa pega a vegetação (janela: inteira dentro)', () => {
    const { scene, camera } = cena();
    expect(idsNaCaixaDaTela(scene, camera, TUDO, 'janela')).toEqual(['p1']);
    expect(idsNaCaixaDaTela(scene, camera, { x0: -0.02, y0: -0.3, x1: 0.02, y1: 0.3 }, 'janela')).toEqual([]);
    expect(idsNaCaixaDaTela(scene, camera, { x0: -0.02, y0: -0.3, x1: 0.02, y1: 0.3 }, 'cruzamento')).toEqual(['p1']);
  });

  it('a seleção acende o realce só na planta escolhida e sai com a seleção', () => {
    const { scene } = cena();
    const realces = new RealcesDaCena(scene);
    scene.add(realces.camada);
    const estilo = { color: '#2266ff', fill: 0.35, edges: 1 };
    realces.definir('sel', ['p2' as Id], estilo);
    const acesas = () => realces.camada.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[];
    expect(acesas().map((m) => m.count)).toEqual([1]);
    realces.definir('sel', [], estilo);
    expect(acesas()).toEqual([]);
  });

  it('espalhamento e trepadeira: a caixa devolve o dono, uma vez só', () => {
    const p = createEmptyProject();
    const levelId = p.levels[0]!.id;
    p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId, a: { x: -2, y: 3 }, b: { x: 2, y: 3 } }), order: 1 };
    p.elements.t1 = { ...makeTrepadeira({ id: 't1', levelId, hostId: 'w1', especieId: 'clusia', face: 'b' }), order: 2 };
    p.elements.e1 = { ...makeEspalhamento({ id: 'e1', levelId, forma: 'regiao', tracado: [{ x: -2, y: -1 }, { x: 2, y: -1 }, { x: 2, y: 1 }, { x: -2, y: 1 }], mistura: [{ especieId: 'clusia', peso: 1, altura: 1, copa: 0.8 }], densidade: 1, distanciaMinima: 0.4, semente: 2 }), order: 3 };
    const scene = new THREE.Scene();
    const veg = new Vegetacao3d();
    veg.atualizar(p, new Set(), true);
    scene.add(veg.grupo);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    camera.position.set(0, 0, 20);
    camera.lookAt(0, 0, 0);
    expect(idsNaCaixaDaTela(scene, camera, TUDO, 'janela').sort()).toEqual(['e1', 't1']);
  });
});
