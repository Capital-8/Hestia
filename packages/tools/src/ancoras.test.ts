import { describe, expect, it } from 'vitest';
import { DEFAULT_JOIN, isWall } from '@hestia/model';
import { ancoraMaisProxima, ancorasDoElemento, ancorasDoNivel } from './ancoras.ts';
import { ancoraDoPonteiro } from './ancoragemGesto.ts';
import { MoveTool, RotateTool } from './transformTools.ts';
import { SelectTool } from './selectTool.ts';
import { makeEnv } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

const P = (x: number, y: number, extra: Partial<PointerInfo> = {}): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false, ...extra });

function cena() {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'addWall', wall: { id: 'w1', kind: 'wall', levelId: 'lv_0', typeId: 'wt_alv14', a: { x: 0, y: 5 }, b: { x: 4, y: 5 }, sag: 0, joinStart: { ...DEFAULT_JOIN }, joinEnd: { ...DEFAULT_JOIN }, baseOffset: 0, height: 2.8, topLevelId: null, topOffset: 0, locationLine: 'wallCenter', flipped: false, mark: '' } as never });
  return ctx;
}
const parede = (ctx: ReturnType<typeof cena>) => {
  const w = ctx.store.project.elements['w1'];
  if (!isWall(w)) throw new Error('sem parede');
  return w;
};

/** Como a vista: captura a âncora sob o ponto e entrega o clique à ferramenta. */
const apontar = (t: MoveTool, env: ReturnType<typeof makeEnv>['env'], p: PointerInfo, destino: boolean, copia = false): void => {
  t.definirAncoraSob(ancoraDoPonteiro(env, p.raw, destino, copia));
  t.click(p);
};

describe('pontos de ancoragem', () => {
  it('a parede oferece pontas, meio e cantos das faces; o resultado é guardado por elemento', () => {
    const ctx = cena();
    const a = ancorasDoElemento(ctx.store.project, 'w1');
    expect(a.some((q) => q.tipo === 'canto' && q.x === 0 && q.y === 5)).toBe(true);
    expect(a.some((q) => q.tipo === 'meio' && q.x === 2 && q.y === 5)).toBe(true);
    expect(ancorasDoElemento(ctx.store.project, 'w1')).toBe(a);
    expect(ancorasDoNivel(ctx.store.project, 'lv_0')).toHaveLength(a.length);
  });

  it('a mais próxima só vale dentro do alcance', () => {
    const lista = ancorasDoElemento(cena().store.project, 'w1');
    expect(ancoraMaisProxima(lista, { x: 0.02, y: 5.01 }, 0.1)).not.toBeNull();
    expect(ancoraMaisProxima(lista, { x: 1, y: 3 }, 0.1)).toBeNull();
  });

  it('Mover: clicar perto de um ponto usa o ponto como base e o gesto é um passo de desfazer', () => {
    const ctx = cena();
    ctx.env.setSelection(['w1']);
    const t = new MoveTool(ctx.env, false);
    t.start();
    apontar(t, ctx.env, P(0.03, 5.02), false);
    const base = t.gesto().base!;
    expect(base.x).toBeCloseTo(0, 6);
    apontar(t, ctx.env, P(1, 2), true);
    expect(parede(ctx).a.x - parede(ctx).b.x).toBeCloseTo(-4, 6);
    expect(parede(ctx).a.y).toBeCloseTo(2 + (5 - base.y), 6);
    ctx.store.undo();
    expect(parede(ctx).a).toEqual({ x: 0, y: 5 });
  });

  it('a âncora apontada pela vista vale exatamente, mesmo longe do cursor', () => {
    const ctx = cena();
    ctx.env.setSelection(['w1']);
    const t = new MoveTool(ctx.env, false);
    t.start();
    t.definirAncoraSob({ id: 'w1', tipo: 'canto', x: 4, y: 5, z: 2.8 });
    t.click(P(9, 9));
    t.definirAncoraSob({ id: 'x', tipo: 'canto', x: 4, y: 1, z: 0 });
    t.click(P(-3, -3));
    expect(parede(ctx).b).toEqual({ x: 4, y: 1 });
  });

  it('Copiar na 3D segue o raio no plano da cota do ponto base', () => {
    const ctx = cena();
    ctx.env.setSelection(['w1']);
    const t = new MoveTool(ctx.env, true);
    t.start();
    t.definirAncoraSob({ id: 'w1', tipo: 'canto', x: 0, y: 5, z: 2.8 });
    t.click(P(0, 0));
    t.definirAncoraSob(null);
    t.move(P(0, 0, { ray3d: { origem: [0, 1, 10], direcao: [0, 0, -1] } }));
    expect(t.gesto().destino).toMatchObject({ z: 2.8 });
    expect(t.gesto().destino!.y).toBeCloseTo(1, 6);
  });

  it('Girar pela vista gira em torno do centro num passo', () => {
    const ctx = cena();
    ctx.env.setSelection(['w1']);
    new RotateTool(ctx.env).girarEm({ x: 2, y: 5 }, Math.PI / 2);
    expect(parede(ctx).a.x).toBeCloseTo(2, 6);
    ctx.store.undo();
    expect(parede(ctx).a).toEqual({ x: 0, y: 5 });
  });

  it('arrasto direto: a distância digitada fixa o comprimento do deslocamento', () => {
    const ctx = cena();
    ctx.env.setSelection(['w1']);
    const t = new SelectTool(ctx.env);
    t.down(P(1.2, 5));
    t.drag(P(1.2, 4.3));
    expect(t.inputPrompt()).not.toBeNull();
    expect(t.type('1,5')).toBe(true);
    expect(parede(ctx).a.y).toBeCloseTo(3.5, 6);
    t.up(P(1.2, 4.3));
    expect(parede(ctx).a.y).toBeCloseTo(3.5, 6);
  });
});


describe('cena grande', () => {
  it('as âncoras de 2000 paredes são calculadas uma vez e a consulta do cursor é barata', () => {
    const ctx = cena();
    for (let i = 0; i < 2000; i++) {
      ctx.store.exec({ type: 'addWall', wall: { ...parede(ctx), id: `g${i}`, a: { x: (i % 50) * 6, y: 10 + Math.floor(i / 50) * 4 }, b: { x: (i % 50) * 6 + 4, y: 10 + Math.floor(i / 50) * 4 } } });
    }
    const p = ctx.store.project;
    const lista = ancorasDoNivel(p, 'lv_0');
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) ancoraMaisProxima(ancorasDoNivel(p, 'lv_0'), { x: i, y: i }, 0.1);
    expect((performance.now() - t0) / 100).toBeLessThan(8);
    expect(ancorasDoNivel(p, 'lv_0')).toBe(lista);
  });
});
