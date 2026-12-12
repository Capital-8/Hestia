import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyCommand, createEmptyProject, familiaDaBiblioteca } from '@hestia/model';
import { trechoDeTubo } from '@hestia/engine';
import { pickLigacao3d } from './pickLigacao3d.ts';

describe('pickLigacao3d com filtro de portas livres', () => {
  it('só considera as ligações aceitas pelo filtro e devolve null quando nenhuma passa', () => {
    const p = createEmptyProject('pick-alca');
    const lv = p.levels[0]!.id;
    const fam = familiaDaBiblioteca('fam_krona_esgoto_tubo_corte')!;
    applyCommand(p, { type: 'upsertFamily', family: structuredClone(fam) });
    const tubo = trechoDeTubo([0, 0, 1], [2, 0, 1], fam, 100, { id: 'tubo1', levelId: lv })!;
    applyCommand(p, { type: 'addComponent', component: tubo });

    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.position.set(1, -5, 2);
    camera.lookAt(1, 0, 1);
    camera.updateMatrixWorld();
    const ndcA = new THREE.Vector3(0, 0, 1).project(camera);
    const ndcB = new THREE.Vector3(2, 0, 1).project(camera);
    const opts = { viewportWidth: 1280, viewportHeight: 720, tolerancePx: 20 };

    const aceitaA = pickLigacao3d(p, camera, { x: ndcA.x, y: ndcA.y }, { ...opts, aceitar: (_c, l) => l === 'a' });
    expect(aceitaA?.ligacaoId).toBe('a');
    // O filtro exclui a porta que está sob o cursor: a outra ponta está longe e não entra.
    expect(pickLigacao3d(p, camera, { x: ndcA.x, y: ndcA.y }, { ...opts, aceitar: (_c, l) => l === 'b' })).toBeNull();
    const aceitaB = pickLigacao3d(p, camera, { x: ndcB.x, y: ndcB.y }, { ...opts, aceitar: (_c, l) => l === 'b' });
    expect(aceitaB?.ligacaoId).toBe('b');
    expect(pickLigacao3d(p, camera, { x: ndcB.x, y: ndcB.y }, { ...opts, aceitar: () => false })).toBeNull();
    // Limitar a outro componente não devolve a porta deste.
    expect(pickLigacao3d(p, camera, { x: ndcA.x, y: ndcA.y }, { ...opts, componentId: 'outro' })).toBeNull();
  });
});
