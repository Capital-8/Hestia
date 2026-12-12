import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyCommand, createEmptyProject, familiaDaBiblioteca, type Component } from '@hestia/model';
import { ligacoesAbertas } from '@hestia/tools';
import { TOLERANCIA_ALCA_3D_PX, alcaLigacao3dSob } from './ligacao3dSelecao.ts';

function projetoComVaso() {
  const p = createEmptyProject('alca-3d');
  const lv = p.levels[0]!.id;
  const fam = familiaDaBiblioteca('fam_vaso_sanitario')!;
  applyCommand(p, { type: 'upsertFamily', family: structuredClone(fam) });
  const tipo = fam.tipos.find((t) => t.id === fam.tipoPadrao) ?? fam.tipos[0];
  const vaso: Component = {
    id: 'vaso1',
    kind: 'component',
    familyId: fam.id,
    typeId: tipo?.id ?? null,
    levelId: lv,
    order: 0,
    x: 1,
    y: 2,
    z: 0,
    rotation: 0,
    mirrored: false,
    values: { ...(tipo?.valores ?? {}) },
    mark: 'vaso1',
  };
  applyCommand(p, { type: 'addComponent', component: vaso });
  const porta = ligacoesAbertas(p).find((l) => l.componentId === 'vaso1' && l.lig.dominio === 'esgoto')!;
  return { p, porta };
}

describe('alça "+" das portas livres no 3D', () => {
  it('acha a porta livre pela tolerância em pixels, com generosidade, e só para a peça selecionada', () => {
    const { p, porta } = projetoComVaso();
    const [x, y, z] = porta.lig.posicaoMundo;
    const camera = new THREE.PerspectiveCamera(45, 16 / 10, 0.1, 100);
    camera.position.set(x, y - 4, z + 1.2);
    camera.lookAt(x, y, z);
    camera.updateMatrixWorld();
    const rect = { width: 1000, height: 700 };
    const centro = { x: rect.width / 2, y: rect.height / 2 };

    const noCentro = alcaLigacao3dSob(p, camera, rect, centro, { selection: ['vaso1'] });
    expect(noCentro?.componentId).toBe('vaso1');
    expect(noCentro?.ligacaoId).toBe(porta.lig.id);

    const deslocado = alcaLigacao3dSob(p, camera, rect, { x: centro.x + 15, y: centro.y }, { selection: ['vaso1'] });
    expect(deslocado?.ligacaoId).toBe(porta.lig.id);

    const longe = alcaLigacao3dSob(p, camera, rect, { x: centro.x + TOLERANCIA_ALCA_3D_PX + 8, y: centro.y }, { selection: ['vaso1'] });
    expect(longe).toBeNull();

    // Sem seleção única não há alça desenhada: o mesmo ponto não vale como alça.
    expect(alcaLigacao3dSob(p, camera, rect, centro, { selection: [] })).toBeNull();
    expect(alcaLigacao3dSob(p, camera, rect, centro, { selection: ['vaso1', 'outro'] })).toBeNull();
  });

  it('sem filtro de seleção aceita qualquer porta livre (é o clique das ferramentas Tubo/Eletroduto/Ligar)', () => {
    const { p, porta } = projetoComVaso();
    const [x, y, z] = porta.lig.posicaoMundo;
    const camera = new THREE.PerspectiveCamera(45, 16 / 10, 0.1, 100);
    camera.position.set(x, y - 4, z + 1.2);
    camera.lookAt(x, y, z);
    camera.updateMatrixWorld();
    const rect = { width: 1000, height: 700 };
    const hit = alcaLigacao3dSob(p, camera, rect, { x: rect.width / 2, y: rect.height / 2 });
    expect(hit?.componentId).toBe('vaso1');
    expect(hit?.ligacaoId).toBe(porta.lig.id);
  });
});
