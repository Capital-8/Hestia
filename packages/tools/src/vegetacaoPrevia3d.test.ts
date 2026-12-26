import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  isEspalhamento,
  isPlanta,
  isTrepadeira,
  makeFloor,
  makeWall,
  ProjectStore,
  type Planta,
} from '@hestia/model';
import { plantasAssentadas } from '@hestia/engine';
import { makeEnv, P, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';
import { temFantasma3d, type ToolComFantasma } from './vegetacaoPrevia3d.ts';

const quadrado = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];

function cena() {
  const store = new ProjectStore(createEmptyProject('Prévia'));
  store.exec({ type: 'addFloor', floor: makeFloor({ id: 'f1', typeId: 'ft_ceram', levelId: 'lv_0', boundary: quadrado, heightOffset: 0.15 }) });
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: -2 }, b: { x: 6, y: -2 } }) });
  return { store, ctx: makeEnv(store) };
}

/** Ponteiro da vista 3D com a superfície `id` sob o cursor. */
function p3d(id: string | null, x: number, y: number, z: number): PointerInfo {
  return P(x, y, {
    hit3d: id,
    ray3d: { origem: [x, y, 20], direcao: [0, 0, -1] },
    superficies3d: id ? [{ elementId: id, ponto: [x, y, z], distancia: 20 - z }] : [],
  });
}

const ferramenta = (id: 'planta' | 'pincel' | 'trepadeira', env: Parameters<typeof tool>[1]): ToolComFantasma => {
  const t = tool(id, env);
  if (!temFantasma3d(t)) throw new Error('sem fantasma');
  return t;
};
const unica = <T>(store: ProjectStore, ehEla: (e: unknown) => e is T): T => Object.values(store.project.elements).find(ehEla as never) as T;

describe('prévia 3D da planta', () => {
  it('o clique grava exatamente o que o fantasma mostrou (posição, cota, hospedeiro, altura, copa e giro)', () => {
    const { store, ctx } = cena();
    ctx.options.plantaEspecieId = 'oiti';
    ctx.options.plantaAltura = 6;
    ctx.options.plantaCopa = 4;
    const t = ferramenta('planta', ctx.env);
    t.move(p3d('f1', 3.217, 4.481, 0.15));
    const f = t.fantasma3d();
    if (f?.tipo !== 'planta') throw new Error('sem fantasma de planta');
    expect(f.especieId).toBe('oiti');
    expect(f.z).toBeCloseTo(0.15, 6);
    expect(t.preview3d!().length).toBeGreaterThan(20);
    t.click(p3d('f1', 3.217, 4.481, 0.15));
    const pl = unica<Planta>(store, isPlanta as never);
    expect({ x: pl.at.x, y: pl.at.y, especieId: pl.especieId, altura: pl.altura, copa: pl.copa, giro: pl.giro }).toEqual({
      x: f.x, y: f.y, especieId: f.especieId, altura: f.altura, copa: f.copa, giro: f.giro,
    });
    expect(pl.hospedeiro).toBe('laje');
    expect(pl.hospedeiroId).toBe('f1');
    expect(plantasAssentadas(store.project)[0]!.z).toBeCloseTo(f.z, 6);
    // Depois do clique a prévia só volta quando o mouse andar.
    expect(t.fantasma3d()).toBeNull();
  });

  it('mudar espécie ou medida atualiza a prévia sem mover o mouse', () => {
    const { ctx } = cena();
    ctx.options.plantaVariar = false;
    const t = ferramenta('planta', ctx.env);
    t.move(p3d('f1', 2, 2, 0.15));
    const antes = t.preview3d!()[0]!.a;
    ctx.options.plantaEspecieId = 'clusia';
    ctx.options.plantaCopa = 5;
    ctx.options.plantaAltura = 3;
    const f = t.fantasma3d();
    expect(f).toMatchObject({ especieId: 'clusia', copa: 5, altura: 3 });
    expect(t.preview3d!()[0]!.a).not.toEqual(antes);
    expect(t.preview3d!()[0]!.a[0]).toBeCloseTo(2 + 2.5, 6);
  });

  it('sem apoio (vazio ou parede) não há prévia nem planta; sair e reiniciar escondem', () => {
    const { store, ctx } = cena();
    const t = ferramenta('planta', ctx.env);
    for (const p of [p3d(null, 3, 3, 0), p3d('w1', 3, -2, 1)]) {
      t.move(p);
      expect(t.fantasma3d()).toBeNull();
      expect(t.preview3d!()).toEqual([]);
      expect(t.blocked!()).toBe(true);
      t.click(p);
    }
    expect(Object.values(store.project.elements).some(isPlanta)).toBe(false);
    t.move(p3d('f1', 2, 2, 0.15));
    t.esconderPrevia3d();
    expect(t.fantasma3d()).toBeNull();
    t.move(p3d('f1', 2, 2, 0.15));
    t.start();
    expect(t.fantasma3d()).toBeNull();
  });

  it('na planta 2D o círculo tem a copa que o clique grava', () => {
    const { store, ctx } = cena();
    const t = ferramenta('planta', ctx.env);
    t.move(P(20, 20));
    const anel = t.preview().find((i) => i.kind === 'polygon');
    if (anel?.kind !== 'polygon') throw new Error('sem círculo');
    t.click(P(20, 20));
    const pl = unica<Planta>(store, isPlanta as never);
    expect(anel.ring[0]!.x - 20).toBeCloseTo(pl.copa / 2, 6);
    expect(t.fantasma3d()).toBeNull();
  });
});

describe('prévia 3D do pincel', () => {
  it('mostra o raio sobre o apoio, a borracha em vermelho e o traçado da região', () => {
    const { ctx } = cena();
    ctx.options.pincelRaio = 1.5;
    const t = ferramenta('pincel', ctx.env);
    t.move(p3d('f1', 5, 5, 0.15));
    const anel = t.preview3d!();
    expect(anel).toHaveLength(40);
    expect(anel[0]!.a).toEqual([6.5, 5, expect.closeTo(0.17, 6)]);
    expect(anel.some((s) => s.invalid)).toBe(false);
    ctx.options.pincelModo = 'borracha';
    expect(t.preview3d!().every((s) => s.invalid)).toBe(true);
    ctx.options.pincelModo = 'regiao';
    t.click(p3d('f1', 1, 1, 0.15));
    t.click(p3d('f1', 4, 1, 0.15));
    t.move(p3d('f1', 4, 4, 0.15));
    expect(t.preview3d!().filter((s) => s.dashed)).toHaveLength(3);
    t.move(p3d(null, 4, 4, 0));
    // Sem alvo: fica só o trecho já clicado.
    expect(t.preview3d!()).toHaveLength(1);
  });

  it('clique sem alvo não pinta; no piso o espalhamento fica hospedado nele e as plantas aparecem', () => {
    const { store, ctx } = cena();
    const t = ferramenta('pincel', ctx.env);
    t.click(p3d(null, 5, 5, 0));
    expect(Object.values(store.project.elements).some(isEspalhamento)).toBe(false);
    t.move(p3d('f1', 5, 5, 0.15));
    t.click(p3d('f1', 5, 5, 0.15));
    const e = Object.values(store.project.elements).find(isEspalhamento)!;
    expect(e.hospedeiroId).toBe('f1');
    expect(plantasAssentadas(store.project).length).toBeGreaterThan(0);
  });
});

describe('prévia 3D da trepadeira', () => {
  it('destaca a faixa na face apontada, com a altura limitada à parede, e o clique usa a mesma face', () => {
    const { store, ctx } = cena();
    ctx.options.trepadeiraAltura = 2;
    ctx.options.trepadeiraEspessura = 0.2;
    const t = ferramenta('trepadeira', ctx.env);
    const sobreFace = p3d('w1', 3, -1.93, 1);
    t.move(sobreFace);
    const f = t.fantasma3d();
    if (f?.tipo !== 'faixa') throw new Error('sem faixa');
    expect(Math.max(...f.pontos.map((q) => q[2]))).toBeCloseTo(2, 6);
    expect(f.pontos.every((q) => q[1] > -2)).toBe(true);
    ctx.options.trepadeiraAltura = 20;
    const g = t.fantasma3d();
    if (g?.tipo !== 'faixa') throw new Error('sem faixa');
    expect(Math.max(...g.pontos.map((q) => q[2]))).toBeCloseTo(2.8, 6);
    expect(t.preview3d!().length).toBeGreaterThanOrEqual(4);
    t.click(sobreFace);
    const tr = Object.values(store.project.elements).find(isTrepadeira)!;
    expect(tr.face).toBe('a');
    expect(tr.altura).toBe(20);
    expect(t.fantasma3d()).toBeNull();
    t.move(p3d('f1', 3, 3, 0.15));
    expect(t.fantasma3d()).toBeNull();
    expect(t.preview3d!()).toEqual([]);
  });
});
