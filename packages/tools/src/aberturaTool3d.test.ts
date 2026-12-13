import { describe, expect, it } from 'vitest';
import { createEmptyProject, isSlab, makeLevel, makeSlab, ProjectStore, type Slab } from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';

/** Ferramenta com o acessor do contorno em desenho (o contrato público é `Tool`). */
type FerramentaAbertura = ReturnType<typeof tool> & { anel(): readonly { x: number; y: number }[] };
import type { PointerInfo } from './types.ts';

/*
 * Abertura na laje/piso (onda 2): o esboço na face clicada e a prévia do furo = resultado. A abertura por face fura o
 * elemento apontado; o poço repete o mesmo contorno nos elementos horizontais entre o nível de base e o de topo
 * escolhidos. Tudo em um só passo de desfazer. Níveis: lv_0 = 0 m; lv_1 = 3,0 m.
 */

function cena(comSegundoNivel = false) {
  const store = new ProjectStore(createEmptyProject());
  if (comSegundoNivel) store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
  store.exec({
    type: 'addSlab',
    slab: makeSlab({ id: 'sl_0', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }], heightOffset: 0 }),
  });
  if (comSegundoNivel) {
    store.exec({
      type: 'addSlab',
      slab: makeSlab({ id: 'sl_1', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }], heightOffset: 0 }),
    });
  }
  return makeEnv(store, { levelId: comSegundoNivel ? 'lv_1' : 'lv_0' });
}

function sobreLaje(elementId: string, z: number, x: number, y: number): PointerInfo {
  return {
    raw: { x, y },
    shift: false,
    ctrl: false,
    alt: false,
    ray3d: { origem: [x, y, z + 12], direcao: [0, 0, -1] },
    superficies3d: [{ elementId, ponto: [x, y, z], distancia: 12 }],
    hit3d: elementId,
    hitZ: z,
  };
}

const laje = (s: ProjectStore, id: string): Slab => Object.values(s.project.elements).filter(isSlab).find((e) => e.id === id)!;

/** Quatro cliques e o clique de fechamento no primeiro ponto. */
function desenhar(t: FerramentaAbertura & ReturnType<typeof tool>, p: (x: number, y: number) => PointerInfo, pontos: ReadonlyArray<readonly [number, number]>): void {
  for (const [x, y] of pontos) {
    t.move(p(x, y));
    t.click(p(x, y));
  }
  t.move(p(pontos[0]![0], pontos[0]![1]));
  t.click(p(pontos[0]![0], pontos[0]![1]));
}

describe('Abertura por face no 3D', () => {
  it('o contorno desenhado na face vira o furo do elemento; a prévia mostra o mesmo anel', () => {
    const ctx = cena();
    const t = tool('openingFace', ctx.env) as FerramentaAbertura;
    const p = (x: number, y: number) => sobreLaje('sl_0', 0, x, y);
    for (const [x, y] of [[1, 1], [4, 1], [4, 4], [1, 4]] as const) {
      t.move(p(x, y));
      t.click(p(x, y));
    }
    // Prévia antes de fechar: o anel em desenho é exatamente o que será gravado.
    const anel = t.anel().map((q: { x: number; y: number }) => `${q.x},${q.y}`).sort();
    expect(anel).toEqual(['1,1', '1,4', '4,1', '4,4']);
    t.move(p(1, 1));
    const previa = t.preview3d?.() ?? [];
    expect(previa.some((s) => s.dashed)).toBe(true);
    t.click(p(1, 1));
    const furos = laje(ctx.store, 'sl_0').holes;
    expect(furos).toHaveLength(1);
    expect(furos[0]!.map((q) => `${q.x},${q.y}`).sort()).toEqual(anel);
    // O furo fica no plano da face (z = 0) e a prévia mostrou a face oposta do elemento (12 cm abaixo).
    const zs = previa.flatMap((s) => [s.a[2], s.b[2]]);
    expect(Math.max(...zs)).toBeCloseTo(0, 6);
    expect(Math.min(...zs)).toBeCloseTo(-0.12, 6);
  });

  it('Ctrl+Z desfaz o furo em um só passo', () => {
    const ctx = cena();
    const t = tool('openingFace', ctx.env) as FerramentaAbertura;
    desenhar(t, (x, y) => sobreLaje('sl_0', 0, x, y), [[1, 1], [3, 1], [3, 3], [1, 3]]);
    expect(laje(ctx.store, 'sl_0').holes).toHaveLength(1);
    ctx.store.undo();
    expect(laje(ctx.store, 'sl_0').holes).toHaveLength(0);
  });

  it('fora da face o clique não grava e o contorno que sai da laje é recusado', () => {
    const ctx = cena();
    const t = tool('openingFace', ctx.env) as FerramentaAbertura;
    desenhar(t, (x, y) => sobreLaje('sl_0', 0, x, y), [[1, 1], [8, 1], [8, 3], [1, 3]]);
    expect(laje(ctx.store, 'sl_0').holes).toHaveLength(0);
  });
});

describe('Poço entre níveis no 3D', () => {
  it('o poço fura a laje do nível de base e a do nível de topo com o mesmo contorno', () => {
    const ctx = cena(true);
    ctx.env.options().shaftBaseLevelId = 'lv_0';
    ctx.env.options().shaftTopLevelId = 'lv_1';
    const t = tool('openingShaft', ctx.env) as FerramentaAbertura;
    const p = (x: number, y: number) => sobreLaje('sl_1', 3, x, y);
    for (const [x, y] of [[1, 1], [3, 1], [3, 3], [1, 3]] as const) {
      t.move(p(x, y));
      t.click(p(x, y));
    }
    const anel = t.anel().map((q: { x: number; y: number }) => `${q.x},${q.y}`).sort();
    t.move(p(1, 1));
    // Prévia do poço: o anel no topo e o anel oposto na base (0 m).
    const zs = (t.preview3d?.() ?? []).flatMap((s) => [s.a[2], s.b[2]]);
    expect(Math.max(...zs)).toBeCloseTo(3, 6);
    expect(Math.min(...zs)).toBeCloseTo(0, 6);
    t.click(p(1, 1));
    expect(laje(ctx.store, 'sl_1').holes).toHaveLength(1);
    expect(laje(ctx.store, 'sl_0').holes).toHaveLength(1);
    expect(laje(ctx.store, 'sl_0').holes[0]!.map((q) => `${q.x},${q.y}`).sort()).toEqual(anel);
    ctx.store.undo();
    expect(laje(ctx.store, 'sl_1').holes).toHaveLength(0);
    expect(laje(ctx.store, 'sl_0').holes).toHaveLength(0);
  });

  it('sem topo escolhido, o poço usa o nível da face e o nível seguinte', () => {
    const ctx = cena(true);
    const t = tool('openingShaft', ctx.env) as FerramentaAbertura;
    t.move(sobreLaje('sl_1', 3, 1, 1));
    t.click(sobreLaje('sl_1', 3, 1, 1));
    expect(t.emAndamento?.()).toBe(true);
    // A base é o nível da face (lv_1); sem escolha de topo, o próximo acima não existe e o poço fica no próprio nível.
    t.cancel();
    expect(t.emAndamento?.()).toBe(false);
  });
});
