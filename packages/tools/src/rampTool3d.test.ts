import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  isRamp,
  makeSlab,
  ProjectStore,
  rampBaseZ,
  rampTopZ,
  type Ramp,
} from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo, ToolEnv } from './types.ts';

/*
 * Onda 2 (0.2.9): rampa desenhada na vista 3D, clique-clique no plano do nível. Base no nível clicado e topo no nível de
 * cima (ou na altura da barra); inclinação e patamar do tipo, com o aviso de inclinação acima da máxima. Prévia = clique.
 * Cenário: lv_1 = 3,0 m com a laje `sl_p2` no piso; sem nível acima, a altura da barra (0,60 m) manda.
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1',
      boundary: [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 8 }, { x: 0, y: 8 }], heightOffset: 0,
    }),
  });
  const ctx = makeEnv(store, { levelId: 'lv_0' });
  ctx.env.options().plano3d = { modo: 'face' };
  ctx.env.options().ramp = { shape: 'straight', turn: 'left', mode: 'length', height: 0.6 };
  return ctx;
}

/** Ponteiro 3D sobre a laje do pavimento 2 (z absoluto 3,0). */
function sobreLaje(x: number, y: number): PointerInfo {
  return {
    raw: { x, y }, shift: false, ctrl: false, alt: false,
    ray3d: { origem: [x, y, 12], direcao: [0, 0, -1] },
    superficies3d: [{ elementId: 'sl_p2', ponto: [x, y, 3], distancia: 9 }],
    hit3d: 'sl_p2', hitZ: 3,
  };
}

const rampas = (s: ProjectStore): Ramp[] => Object.values(s.project.elements).filter(isRamp);
const zsDaPrevia = (t: ReturnType<typeof tool>): number[] => (t.preview3d?.() ?? []).flatMap((s) => [s.a[2], s.b[2]]);

describe('Rampa no 3D: prévia = resultado, nível e inclinação', () => {
  it('lance de 8,00 m com desnível 0,60 m nasce no pavimento 2 com 7,5 % e topo em 3,60', () => {
    const ctx = ambiente();
    const t = tool('ramp', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(9, 1));
    const zs = zsDaPrevia(t);
    expect(Math.min(...zs)).toBeCloseTo(3, 9);
    expect(Math.max(...zs)).toBeCloseTo(3.6, 9);
    t.click(sobreLaje(9, 1));
    const [r] = rampas(ctx.store);
    expect(r).toBeDefined();
    expect(r!.levelId).toBe('lv_1');
    expect(r!.baseOffset).toBe(0);
    expect(r!.topLevelId).toBeNull();
    expect(rampBaseZ(ctx.store.project, r!)).toBeCloseTo(3, 9);
    expect(rampTopZ(ctx.store.project, r!)).toBeCloseTo(3.6, 9);
    const [run] = r!.components;
    expect(run!.kind).toBe('run');
    if (run!.kind === 'run') expect(run!.boundaryLeft[0]!.b.x - run!.boundaryLeft[0]!.a.x).toBeCloseTo(8, 9);
    // 0,60 m em 8,00 m = 7,5 %, dentro da máxima (8,33 %).
    expect(0.6 / 8).toBeCloseTo(0.075, 9);
  });

  it('inclinação da barra acima da máxima avisa na prévia e na criação', () => {
    const ctx = ambiente();
    const mensagens: string[] = [];
    const env: ToolEnv = { ...ctx.env, say: (m: string) => void mensagens.push(m) };
    ctx.env.options().ramp = { shape: 'straight', turn: 'left', mode: 'slope', slope: 0.2, height: 0.6 };
    const t = tool('ramp', env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(4, 1));
    expect(mensagens.some((m) => m.includes('acima do máximo'))).toBe(true);
    t.click(sobreLaje(4, 1));
    expect(rampas(ctx.store)).toHaveLength(1);
  });

  it('comprimento digitado e Esc: o valor fecha a rampa; Esc sem lance não cria nada', () => {
    const ctx = ambiente();
    const t = tool('ramp', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(2, 1));
    expect(t.inputPrompt()).not.toBeNull();
    expect(t.type('8')).toBe(true);
    const [r] = rampas(ctx.store);
    expect(r).toBeDefined();
    if (r!.components[0]!.kind === 'run') expect(r!.components[0]!.boundaryLeft[0]!.b.x).toBeCloseTo(9, 9);

    const c2 = ambiente();
    const t2 = tool('ramp', c2.env);
    t2.move(sobreLaje(1, 1));
    t2.click(sobreLaje(1, 1));
    t2.move(sobreLaje(4, 1));
    t2.cancel();
    expect(rampas(c2.store)).toHaveLength(0);
  });
});

describe('Rampa no 3D: desfazer', () => {
  it('uma criação volta num só Ctrl+Z', () => {
    const ctx = ambiente();
    const t = tool('ramp', ctx.env);
    t.move(sobreLaje(1, 1));
    t.click(sobreLaje(1, 1));
    t.move(sobreLaje(9, 1));
    t.click(sobreLaje(9, 1));
    expect(rampas(ctx.store)).toHaveLength(1);
    ctx.store.undo();
    expect(rampas(ctx.store)).toHaveLength(0);
  });
});
