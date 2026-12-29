/** Captura 3D fora da aba 3D (ex.: aba da prancha ativa): a cena de reserva existe e a captura não morre em "vista 3D montada". */
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { createEmptyProject, makeWall, type Project } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { registrarCena3D, registrarPreparoCena3D } from '../editor/vista3dAoVivo.ts';
import { criarCenaDeReserva } from './cenaDeReserva.ts';
import { capture } from './registry.ts';

function projetoComParede(): Project {
  const base = createEmptyProject('pt');
  const tipo = base.defaults.wallTypeId;
  const wall = { ...makeWall({ id: 'w_1', typeId: tipo, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
  return { ...base, elements: { w_1: wall } };
}

describe('captura 3D com cena de reserva (D6)', () => {
  it('cria a cena 3D completa do projeto quando nenhuma vista 3D está montada', () => {
    const { modelo, viva } = criarCenaDeReserva(projetoComParede());
    let malhas = 0;
    (viva.scene as THREE.Object3D).traverse((o) => {
      if ((o as THREE.Mesh).isMesh) malhas += 1;
    });
    expect(malhas).toBeGreaterThan(0);
    expect(viva.camera).toBeDefined();
    modelo.dispose();
  });

  it('capture kind=3d com planta/prancha ativa não falha em "vista 3D montada" (vai até o canvas ausente no Node)', async () => {
    registrarCena3D(null);
    registrarPreparoCena3D(null);
    editor.load(projetoComParede(), 'teste.hestia.json');
    await expect(capture.capture({ kind: '3d', width: 64, height: 64 })).rejects.toMatchObject({
      code: 'internal',
      message: expect.stringMatching(/canvas/i),
    });
    let erro: Error | null = null;
    try {
      await capture.capture({ kind: '3d', width: 64, height: 64 });
    } catch (e) {
      erro = e as Error;
    }
    expect(erro?.message).not.toMatch(/vista 3D montada/i);
  });
});
