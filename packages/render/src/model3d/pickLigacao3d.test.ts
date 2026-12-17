import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import { applyCommand as aplicar, createEmptyProject, familiaDaBiblioteca } from '@hestia/model';
import { pickLigacao3d } from './pickLigacao3d.ts';

describe('M21 — pickLigacao3d no 3D', () => {
  it('seleciona ligação dentro da tolerância em pixels e respeita ocultar/bloquear', () => {
    const p = createEmptyProject('m21-3d');
    const lv = p.levels[0]!.id;
    const fTubo = familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!;
    aplicar(p, { type: 'upsertFamily', family: structuredClone(fTubo) });
    const tubo = trechoDeTubo([0, 0, 1], [2, 0, 1], fTubo, 100, { id: 'tubo_3d', levelId: lv })!;
    aplicar(p, { type: 'addComponent', component: tubo });

    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.position.set(1, -5, 2);
    camera.lookAt(1, 0, 1);
    camera.updateMatrixWorld();

    const ndcAlvo = new THREE.Vector3(0, 0, 1).project(camera);
    const hit = pickLigacao3d(p, camera, { x: ndcAlvo.x, y: ndcAlvo.y }, { viewportWidth: 1280, viewportHeight: 720, tolerancePx: 12 });
    expect(hit?.componentId).toBe('tubo_3d');
    expect(hit?.ligacaoId).toBe('a');

    const longe = pickLigacao3d(p, camera, { x: ndcAlvo.x + 0.4, y: ndcAlvo.y }, { viewportWidth: 1280, viewportHeight: 720, tolerancePx: 12 });
    expect(longe).toBeNull();

    const bloq = pickLigacao3d(p, camera, { x: ndcAlvo.x, y: ndcAlvo.y }, { viewportWidth: 1280, viewportHeight: 720, bloqueados: new Set(['tubo_3d']) });
    expect(bloq).toBeNull();
  });
});
