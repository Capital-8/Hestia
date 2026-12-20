import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Familia } from '@hestia/model';
import { alcaVerticalTubo3dSob, sincronizarLigacoes3d } from './ligacao3dSelecao.ts';

const FAMILIA = 'fam_pvc_esgoto_tubo_corte';

function projetoComTubo() {
  const store = new ProjectStore(createEmptyProject('alca-vertical'));
  const fam = structuredClone(familiaDaBiblioteca(FAMILIA) as Familia);
  store.exec({ type: 'upsertFamily', family: fam });
  const c = trechoDeTubo([0, 0, 0], [2, 0, 0], fam, 100, { id: 'tubo1', levelId: 'lv_0' })!;
  store.exec({ type: 'addComponent', component: c });
  return store;
}

describe('seta vertical Z na ponta livre do tubo selecionado (3D)', () => {
  it('aparece e é pega em pixels na ponta livre, e some sem a seleção do trecho', () => {
    const store = projetoComTubo();
    const p = store.project;
    const largura = 800;
    const altura = 600;
    const cam = new THREE.PerspectiveCamera(40, largura / altura, 0.1, 100);
    cam.position.set(2, -5, 1.5);
    cam.up.set(0, 0, 1);
    cam.lookAt(2, 0, 0.2);
    cam.updateMatrixWorld(true);
    const rect = { width: largura, height: altura };
    const centro = { x: largura / 2, y: altura / 2 };
    const hit = alcaVerticalTubo3dSob(p, cam, rect, centro, { selection: ['tubo1'] });
    expect(hit).not.toBeNull();
    expect(hit!.componentId).toBe('tubo1');
    expect(alcaVerticalTubo3dSob(p, cam, rect, centro, { selection: [] })).toBeNull();

    const cena = new THREE.Scene();
    sincronizarLigacoes3d(cena, p, ['tubo1'], null, null);
    const nomes: string[] = [];
    cena.traverse((o) => nomes.push(o.name));
    expect(nomes.some((n) => n.startsWith('alca vertical tubo1:'))).toBe(true);
  });
});
