import { describe, expect, it } from 'vitest';
import { createEmptyProject, makePool, makeWall, type Pool, type Project } from '@hestia/model';
import { commitPool } from './perimeterCommitPool.ts';

/*
 * Contorno livre da piscina (item 2): o modo de perímetro grava `shape: 'free'` com o polígono desenhado, os furos e os
 * elementos internos do tipo. Ao editar, mantém id, nível e tipo. Mensagens literais em PT.
 */

const TRIANGULO = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 3 },
];

const FURO = [
  { x: 1, y: 1 },
  { x: 2, y: 1 },
  { x: 2, y: 2 },
];

const projeto = (): Project => createEmptyProject('Teste');

const piscina = (over: Partial<Pool> = {}): Pool => ({
  ...makePool({ id: 'piscina_x', levelId: 'lv_0', typeId: 'pool_vinil', shape: 'rect', params: { center: { x: 0, y: 0 }, width: 4, length: 8 } }),
  order: 0,
  ...over,
});

describe('criar piscina por contorno livre', () => {
  it('grava o polígono, o tipo pedido e os elementos internos do tipo', () => {
    const r = commitPool(projeto(), undefined, TRIANGULO, [], { levelId: 'lv_0', typeId: 'pool_prainha' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.message).toBe('Piscina criada. Ctrl+Z desfaz.');
    expect(r.commands).toHaveLength(1);
    const cmd = r.commands[0]!;
    expect(cmd.type).toBe('addPool');
    if (cmd.type !== 'addPool') return;
    expect(cmd.pool.shape).toBe('free');
    expect(cmd.pool.boundary).toEqual(TRIANGULO);
    expect(cmd.pool.holes).toBeUndefined();
    expect(cmd.pool.levelId).toBe('lv_0');
    expect(cmd.pool.typeId).toBe('pool_prainha');
    expect(cmd.pool.internals).toEqual([{ id: 'beach_1', kind: 'beach', width: 3, length: 1.2, depth: 0.3 }]);
  });

  it('grava os furos quando o contorno tem ilhas', () => {
    const r = commitPool(projeto(), undefined, TRIANGULO, [FURO], { levelId: 'lv_0' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const cmd = r.commands[0]!;
    if (cmd.type !== 'addPool') return;
    expect(cmd.pool.holes).toEqual([FURO]);
  });

  it('sem tipo pedido usa o primeiro tipo do projeto', () => {
    const r = commitPool(projeto(), undefined, TRIANGULO, [], { levelId: 'lv_0' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const cmd = r.commands[0]!;
    expect(cmd.type === 'addPool' ? cmd.pool.typeId : null).toBe('pool_alvenaria');
  });

  it('sem nível e com nível inexistente não cria nada', () => {
    expect(commitPool(projeto(), undefined, TRIANGULO, [], {})).toEqual({ ok: false, message: 'Nível não informado.' });
    expect(commitPool(projeto(), undefined, TRIANGULO, [], { levelId: 'lv_x' })).toEqual({ ok: false, message: 'O nível não existe no projeto.' });
  });
});

describe('editar piscina por contorno livre', () => {
  it('troca só o contorno e os furos, mantendo id, nível e tipo', () => {
    const p = projeto();
    p.elements.piscina_x = piscina();
    const r = commitPool(p, 'piscina_x', TRIANGULO, [FURO], {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.id).toBe('piscina_x');
    expect(r.message).toBe('Perímetro da piscina atualizado. Ctrl+Z desfaz.');
    expect(r.commands).toEqual([{ type: 'updatePool', id: 'piscina_x', patch: { shape: 'free', boundary: TRIANGULO, holes: [FURO] } }]);
  });

  it('sem furos grava `holes: undefined`', () => {
    const p = projeto();
    p.elements.piscina_x = piscina();
    const r = commitPool(p, 'piscina_x', TRIANGULO, [], {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.commands).toEqual([{ type: 'updatePool', id: 'piscina_x', patch: { shape: 'free', boundary: TRIANGULO, holes: undefined } }]);
  });

  it('id que não é piscina devolve o motivo e não gera comando', () => {
    const p = projeto();
    p.elements.parede = { ...makeWall({ id: 'parede', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 0 };
    expect(commitPool(p, 'parede', TRIANGULO, [], {})).toEqual({ ok: false, message: 'Elemento em edição não encontrado.' });
  });
});
