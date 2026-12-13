import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeLevel, ProjectStore } from '@hestia/model';
import { ServicoSnap3D } from './servicoSnap3d.ts';
import { makeEnv, tool } from './testEnv.ts';
import { opcoesTubo } from './tuboTool.ts';
import type { PointerInfo } from './types.ts';

/*
 * Serviço de snaps/inferência 3D (0.2.9): o mesmo do traçado MEP, disponível a qualquer ferramenta. Pavimento 2 = lv_1 em 3,0 m;
 * um tubo de (1,2) a (4,2) no piso do pavimento (z absoluto 3,0).
 */

const baixo = [0, 0, -1] as const;
const ptr = (x: number, y: number, z: number, extra: Partial<PointerInfo> = {}): PointerInfo => ({
  raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, z + 6], direcao: baixo }, ...extra,
});

function cena() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3.0 }) });
  const ctx = makeEnv(store, { levelId: 'lv_1' });
  ctx.env.options().componentFamilyId = 'fam_krona_soldavel_tubo_corte';
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  const t = tool('tubo', ctx.env);
  const a = ptr(1, 2, 3.0);
  t.move(a);
  t.click(a);
  const b = ptr(4, 2, 3.0, { ctrl: true });
  t.move(b);
  t.click(b);
  t.cancel();
  return ctx;
}

describe('ServicoSnap3D', () => {
  let snap: ServicoSnap3D;
  beforeEach(() => { snap = new ServicoSnap3D(); });

  it('porta livre vence: tipo "porta", ponto na posição ABSOLUTA e nível do plano', () => {
    const ctx = cena();
    const r = snap.resolver(ctx.env, ptr(4.02, 2.0, 3.0), { tolM: 0.15 });
    expect(r.tipo).toBe('porta');
    expect(r.ponto[2]).toBeCloseTo(3.0, 5);
    expect(r.levelId).toBe('lv_1');
    expect(r.z).toBeCloseTo(0, 5);
  });

  it('sem snaps de porta, a inferência acha a extremidade do tubo em z absoluto e dá a dica', () => {
    const ctx = cena();
    const r = snap.resolver(ctx.env, ptr(4.03, 2.02, 3.0), { semSnaps: true, tolM: 0.15, lang: 'pt' });
    expect(r.tipo).toBe('extremidade');
    expect(r.ponto[0]).toBeCloseTo(4, 5);
    expect(r.ponto[2]).toBeCloseTo(3.0, 5);
    expect(r.rotulo.length).toBeGreaterThan(0);
    expect(r.guias.some((g) => g.label === r.rotulo)).toBe(true);
  });

  it('eixo X com cor: cursor quase alinhado ao X a partir do início gera guia de eixo e trava o ponto', () => {
    const ctx = cena();
    const inicio = [6, 6, 3.0] as const;
    const r = snap.resolver(ctx.env, ptr(9, 6.04, 3.0), { inicio, semSnaps: true, tolM: 0.15, lang: 'pt' });
    expect(r.eixo).toBe('x');
    expect(r.tipo).toBe('eixo');
    expect(r.ponto[1]).toBeCloseTo(6, 5);
    const g = r.guias.find((q) => q.eixo === 'x');
    expect(g).toBeDefined();
    expect(g!.a).toEqual(inicio);
  });

  it('setas escolhem o eixo e Shift trava o último eixo inferido', () => {
    const ctx = cena();
    const inicio = [6, 6, 3.0] as const;
    expect(snap.tecla('ArrowUp')).toBe('z');
    const z = snap.resolver(ctx.env, ptr(7, 7, 3.0), { inicio, semSnaps: true, lang: 'pt' });
    expect(z.eixo).toBe('z');
    expect(z.ponto[0]).toBeCloseTo(6, 5);
    expect(z.ponto[1]).toBeCloseTo(6, 5);
    snap.reiniciar();
    snap.resolver(ctx.env, ptr(9, 6.02, 3.0), { inicio, semSnaps: true, lang: 'pt' });
    expect(snap.ultimoEixo).toBe('x');
    const preso = snap.resolver(ctx.env, ptr(9, 8, 3.0, { shift: true }), { inicio, semSnaps: true, lang: 'pt' });
    expect(preso.eixo).toBe('x');
    expect(preso.ponto[1]).toBeCloseTo(6, 5);
  });

  it('tecla que não é seta não mexe no eixo', () => {
    expect(snap.tecla('a')).toBeNull();
    expect(snap.eixoForcado).toBeNull();
  });
});

describe('ServicoSnap3D: distância digitada com Tab', () => {
  it('Tab percorre comprimento, ângulo e altura; o texto vira o ponto absoluto', () => {
    const ctx = cena();
    const snap = new ServicoSnap3D();
    const inicio = [1, 1, 3.0] as const;
    const cursor = [4, 1, 3.0] as const;
    expect(snap.prompt('pt')).toMatch(/omprimento/);
    const comp = snap.digitar(ctx.env, '2', inicio, cursor);
    expect(comp).toMatchObject({ xyz: [expect.closeTo(3, 6), expect.closeTo(1, 6), expect.closeTo(3, 6)] });
    snap.tab('pt');
    expect(snap.campo).toBe('angulo');
    const ang = snap.digitar(ctx.env, '90', inicio, cursor) as { xyz: number[] };
    expect(ang.xyz[0]).toBeCloseTo(1, 6);
    expect(ang.xyz[1]).toBeCloseTo(4, 6);
    snap.tab('pt');
    expect(snap.campo).toBe('altura');
    const alt = snap.digitar(ctx.env, '5', inicio, cursor) as { xyz: number[] };
    expect(alt.xyz[2]).toBeCloseTo(5, 6);
    // coordenada relativa vale em qualquer campo
    expect(snap.digitar(ctx.env, '1;2;0.5', inicio, cursor)).toMatchObject({ xyz: [2, 3, 3.5] });
    snap.reiniciar();
    expect(snap.campo).toBe('comprimento');
  });
});

describe('ServicoSnap3D: ponto único não herda a face de uma passagem anterior', () => {
  it('apontar uma parede e depois o piso não prende o ponto no plano da parede', () => {
    const ctx = cena();
    const snap = new ServicoSnap3D();
    const naParede: PointerInfo = { ...ptr(4, 0, 4.0), superficies3d: [{ elementId: 'parede_x', ponto: [4, -0.09, 4.0], distancia: 5 }] };
    snap.resolver(ctx.env, naParede, { semSnaps: true });
    expect(snap.face).toBeNull();
    const livre = snap.resolver(ctx.env, ptr(5.5, 5.5, 3.0), { semSnaps: true });
    expect(livre.ponto[0]).toBeCloseTo(5.5, 6);
    expect(livre.ponto[1]).toBeCloseTo(5.5, 6);
  });
});
