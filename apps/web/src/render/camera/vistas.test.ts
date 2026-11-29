/**
 * Testes das vistas salvas (`vistas.ts`): 24 slots, reordenação, duplicação e projetos antigos
 * sem `thumb` ou `order` (`G-video`).
 */

import { describe, expect, it } from 'vitest';
import type { RenderSavedView } from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import {
  SLOTS_ATALHO,
  SLOTS_VISTA,
  duplicarVista,
  removerVista,
  reordenarVistas,
  salvarVista,
  slotLivre,
  vistasDoProjeto,
} from './vistas.ts';

const cam = (x: number): SceneCamera => ({
  projection: 'perspective',
  position: { x, y: -5, z: 2 },
  target: { x: 0, y: 0, z: 1 },
  up: { x: 0, y: 0, z: 1 },
  fovY: 0.8,
  orthoHeight: 12,
  near: 0.1,
  far: 500,
});

describe('vistas — 24 slots, miniaturas, reordenar e duplicar', () => {
  it('suporta 24 slots e mantém Ctrl+1..9 nos 9 primeiros', () => {
    expect(SLOTS_VISTA).toHaveLength(24);
    expect(SLOTS_ATALHO).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

    let lista: RenderSavedView[] = [];
    for (let s = 1; s <= 24; s += 1) {
      const prox = slotLivre(lista);
      expect(prox).toBe(s);
      lista = salvarVista(lista, s, cam(s));
    }
    expect(slotLivre(lista)).toBeNull();
    expect(lista).toHaveLength(24);
  });

  it('reordena cenas mantendo slots e gravando order consecutivo', () => {
    let lista = salvarVista(undefined, 1, cam(1), { name: 'Entrada' });
    lista = salvarVista(lista, 2, cam(2), { name: 'Sala' });
    lista = salvarVista(lista, 3, cam(3), { name: 'Cozinha' });

    const movida = reordenarVistas(lista, 3, 1);
    expect(movida.map((v) => v.slot)).toEqual([3, 1, 2]);
    expect(movida.map((v) => v.order)).toEqual([0, 1, 2]);
    expect(vistasDoProjeto(movida).map((v) => v.name)).toEqual(['Cozinha', 'Entrada', 'Sala']);
  });

  it('duplica cena para próximo slot livre logo após a origem preservando miniatura', () => {
    let lista = salvarVista(undefined, 1, cam(1), {
      name: 'Fachada',
      thumb: 'data:image/webp;base64,UklGRg==',
    });
    lista = salvarVista(lista, 2, cam(4), { name: 'Fundos' });

    const dup = duplicarVista(lista, 1, (n) => `Cena ${n}`, '(cópia)');
    expect(dup.map((v) => v.slot)).toEqual([1, 3, 2]);
    expect(dup[1]?.name).toBe('Fachada (cópia)');
    expect(dup[1]?.thumb).toBe('data:image/webp;base64,UklGRg==');

    const semCopia = removerVista(dup, 3);
    expect(semCopia.map((v) => v.slot)).toEqual([1, 2]);
  });

  it('abre projetos antigos sem thumb/order ordenando por slot e preserva miniatura ao regravar', () => {
    const legadas: RenderSavedView[] = [
      { slot: 5, name: 'Varanda', camera: cam(5) },
      { slot: 2, name: 'Estar', camera: cam(2) },
    ];
    const normalizadas = vistasDoProjeto(legadas);
    expect(normalizadas.map((v) => v.slot)).toEqual([2, 5]);
    expect(normalizadas[0]?.thumb).toBeUndefined();
    expect(normalizadas[0]?.order).toBeUndefined();

    const comThumb = salvarVista(normalizadas, 2, cam(2.5), { thumb: 'data:image/jpeg;base64,/9j/' });
    const regravada = salvarVista(comThumb, 2, cam(2.8));
    expect(regravada.find((v) => v.slot === 2)?.thumb).toBe('data:image/jpeg;base64,/9j/');
  });
});
