import { describe, expect, it } from 'vitest';
import { desenharPlacaPlanta, dadosPlacaDoComponente, familiaDaBiblioteca, makeWall, type Component } from '@hestia/model';
import { componentAt, componentIdsInBox } from './pick.ts';
import { makeEnv } from './testEnv.ts';

/* O clique e a janela pegam o SÍMBOLO desenhado da placa (pequeno, ao lado da parede), não só o corpo de poucos mm na parede. */

const MPP = 0.01;

const placa = (id: string, x: number, y: number, rotation = Math.PI): Omit<Component, 'order'> => ({
  id, kind: 'component', familyId: 'fam_inc_placa_saida', typeId: 'p300', levelId: 'lv_0', x, y, z: 0, rotation, mirrored: false, mark: '', values: { hInst: 1800 },
});

function cena(n = 1) {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!) });
  ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 400, y: 2 } }) });
  for (let i = 0; i < n; i++) ctx.store.exec({ type: 'addComponent', component: placa(`p${i}`, 1 + (i % 100) * 3, 2.1 + Math.floor(i / 100) * 5) });
  return ctx;
}

describe('seleção da placa de sinalização pelo símbolo da planta', () => {
  it('clicar no meio do símbolo desenhado seleciona a placa; fora dele, não', () => {
    const ctx = cena();
    const p = ctx.store.project;
    const c = p.elements.p0 as Component;
    const d = desenharPlacaPlanta(c, dadosPlacaDoComponente(p, c)!, { escala: 100, numero: 1, simplificada: true });
    const cx = d.caixa.reduce((s, q) => s + q[0], 0) / 4;
    const cy = d.caixa.reduce((s, q) => s + q[1], 0) / 4;
    expect(Math.hypot(cx - c.x, cy - c.y)).toBeGreaterThan(0.05); // o símbolo está longe do corpo de 3 mm
    expect(componentAt(p, 'lv_0', { x: cx, y: cy }, MPP)).toBe('p0');
    expect(componentAt(p, 'lv_0', { x: cx, y: cy + 2 }, MPP)).toBeNull();
  });

  it('a janela que contém o símbolo inteiro seleciona a placa', () => {
    const ctx = cena();
    expect(componentIdsInBox(ctx.store.project, 'lv_0', { x: -1, y: 1 }, { x: 6, y: 4 })).toEqual(['p0']);
    expect(componentIdsInBox(ctx.store.project, 'lv_0', { x: 0.9, y: 2 }, { x: 1.2, y: 2.2 })).toEqual([]);
  });

  it('projeto grande (500 placas): 500 cliques e janelas dentro do teto de tempo, sem varrer todas as placas', () => {
    const ctx = cena(500);
    const p = ctx.store.project;
    componentAt(p, 'lv_0', { x: 1, y: 2.3 }, MPP); // monta o índice e os caches
    const t0 = performance.now();
    for (let i = 0; i < 500; i++) componentAt(p, 'lv_0', { x: 1 + (i % 100) * 3, y: 2.3 + Math.floor(i / 100) * 5 }, MPP);
    for (let i = 0; i < 100; i++) componentIdsInBox(p, 'lv_0', { x: 0 + i * 3, y: 1.5 }, { x: 3 + i * 3, y: 3.5 });
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
