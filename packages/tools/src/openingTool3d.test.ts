import { describe, expect, it } from 'vitest';
import { frameOfWall, openingGeometry } from '@hestia/engine';
import {
  createEmptyProject,
  isWall,
  makeLevel,
  makeWall,
  openingsOfWall,
  ProjectStore,
  wallBaseElevation,
  type Opening,
  type Wall,
} from '@hestia/model';
import { cotasDoPlano, pontoPorCota } from './cotasTemporarias3d.ts';
import { ponteiroSobrePonto3d, resolverPlanoTrabalho } from './planoTrabalho3d.ts';
import { makeEnv, tool, walls } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Onda 2 (0.2.9): Porta e Janela inseridas direto na vista 3D pela base comum (plano de trabalho, cálculo único, serviço
 * de snap e cotas temporárias). A parede padrão `wt_alv14` tem 0,184 m de espessura: as faces ficam em ±0,092 m do eixo.
 */

const MEIA_ESPESSURA = 0.092;

function ambiente(): ReturnType<typeof makeEnv> {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  const ctx = makeEnv(store);
  ctx.env.options().plano3d = { modo: 'face' };
  return ctx;
}

/** Ponteiro 3D apontando a face da parede `paredeId` (a parede do exemplo fica no eixo y = `yEixo`). */
function naFace(x: number, z: number, lado: 1 | -1 = 1, yEixo = 0, paredeId = 'w1'): PointerInfo {
  const y = yEixo + lado * MEIA_ESPESSURA;
  const direcao: [number, number, number] = [0, -lado, 0];
  return {
    raw: { x, y },
    shift: false,
    ctrl: false,
    alt: false,
    ray3d: { origem: [x, yEixo + lado * 3, z], direcao },
    superficies3d: [{ elementId: paredeId, ponto: [x, y, z], distancia: 3 - MEIA_ESPESSURA }],
    hit3d: paredeId,
    hitZ: z,
  };
}

const aberturas = (ctx: ReturnType<typeof makeEnv>, paredeId = 'w1'): Opening[] => openingsOfWall(ctx.store.project, paredeId);
const soRetas = (t: ReturnType<typeof tool>) => (t.preview3d?.() ?? []).filter((s) => !s.point);

describe('Porta e janela no 3D: prévia = resultado', () => {
  it('porta 80 x 210 no meio do vão: a prévia do vão é a porta gravada, no piso e no eixo da parede', () => {
    const ctx = ambiente();
    const t = tool('door', ctx.env);
    const p = naFace(2.03, 1.2);
    t.move(p);
    const previa = soRetas(t);
    expect(previa.length).toBeGreaterThan(0);
    const xs = previa.flatMap((s) => [s.a[0], s.b[0]]);
    const zs = previa.flatMap((s) => [s.a[2], s.b[2]]);
    // Porta de 0,80 centrada em 2,00 (captura do meio do vão): 1,60 a 2,40, do piso (0) ao topo (2,10).
    expect(Math.min(...xs)).toBeCloseTo(1.6, 6);
    expect(Math.max(...xs)).toBeCloseTo(2.4, 6);
    expect(Math.min(...zs)).toBeCloseTo(0, 6);
    expect(Math.max(...zs)).toBeCloseTo(2.1, 6);
    // O marcador central da prévia é exatamente o centro que o clique grava.
    const centro = (t.preview3d?.() ?? []).find((s) => s.point && s.label === undefined)!;
    t.click(p);
    const [o] = aberturas(ctx);
    expect(o).toBeDefined();
    expect(o!.hostId).toBe('w1');
    expect(o!.kind).toBe('door');
    expect(o!.offset).toBeCloseTo(2, 6);
    const g = openingGeometry(ctx.store.project, o!, frameOfWall(ctx.store.project, 'w1')!);
    expect(centro.point![0]).toBeCloseTo(g.center.x, 6);
    expect(centro.point![1]).toBeCloseTo(g.center.y, 6);
    expect(centro.point![2]).toBeCloseTo(wallBaseElevation(ctx.store.project, walls(ctx.store)[0]!) + 2.1 / 2, 6);
  });

  it('janela respeita peitoril e altura do tipo e o peitoril da barra (sillOverride)', () => {
    const ctx = ambiente();
    const t = tool('window', ctx.env);
    const p = naFace(2, 1.6);
    t.move(p);
    const zs = soRetas(t).flatMap((s) => [s.a[2], s.b[2]]);
    expect(Math.min(...zs)).toBeCloseTo(1.1, 6);
    expect(Math.max(...zs)).toBeCloseTo(2.3, 6);
    t.click(p);
    expect(aberturas(ctx)[0]!.kind).toBe('window');

    // A barra troca o peitoril: a prévia e a janela gravada descem para 0,90.
    const outra = ambiente();
    outra.env.options().openingSillOverride = 0.9;
    const t2 = tool('window', outra.env);
    const p2 = naFace(2, 1.6);
    t2.move(p2);
    const zs2 = soRetas(t2).flatMap((s) => [s.a[2], s.b[2]]);
    expect(Math.min(...zs2)).toBeCloseTo(0.9, 6);
    expect(Math.max(...zs2)).toBeCloseTo(2.1, 6);
    t2.click(p2);
    expect(aberturas(outra)[0]!.sillOverride).toBe(0.9);
    expect(aberturas(outra)[0]!.offset).toBeCloseTo(2, 6);
  });

  it('a âncora da barra (dobradiça) desloca o centro no 3D como na planta', () => {
    const ctx = ambiente();
    ctx.env.options().openingAnchor = 'hinge';
    const t = tool('door', ctx.env);
    t.click(naFace(2, 1.2));
    // cursor em 2,00 com a dobradiça à esquerda: centro a +W/2 (0,40) do cursor.
    expect(aberturas(ctx)[0]!.offset).toBeCloseTo(2.4, 6);
  });
});

describe('Porta e janela no 3D: hospedagem na parede apontada', () => {
  it('a esquadria nasce na parede do raio e no nível dela, mesmo com outro pavimento ativo', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w0', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
    const ctx = makeEnv(store, { levelId: 'lv_0' });
    const t = tool('door', ctx.env);
    t.click(naFace(2, 4.2, 1, 2, 'w2'));
    expect(aberturas(ctx, 'w0')).toHaveLength(0);
    const [o] = aberturas(ctx, 'w2');
    expect(o).toBeDefined();
    expect(o!.hostId).toBe('w2');
    expect(o!.offset).toBeCloseTo(2, 6);
    // O nível e a cota vêm da hospedeira (parede do pavimento 2), nunca do nível ativo.
    const w2 = Object.values(ctx.store.project.elements).filter(isWall).find((w) => w.id === 'w2')!;
    expect(wallBaseElevation(ctx.store.project, w2)).toBeCloseTo(3, 9);
    const g = openingGeometry(ctx.store.project, o!, frameOfWall(ctx.store.project, 'w2')!);
    expect(g.center.y).toBeCloseTo(2, 6);
  });
});

describe('Porta no 3D: lado da face e Espaço', () => {
  const portaNaFace = (lado: 1 | -1): Opening => {
    const ctx = ambiente();
    const t = tool('door', ctx.env);
    const p = naFace(2, 1.2, lado);
    t.click(p);
    return aberturas(ctx)[0]!;
  };

  it('o lado da face apontada define o sentido de abertura, como o lado do cursor na planta', () => {
    expect(portaNaFace(1).flipFacing).toBe(false);
    expect(portaNaFace(-1).flipFacing).toBe(true);
  });

  it('Espaço inverte a dobradiça no 3D e a prévia reflete antes do clique', () => {
    const ctx = ambiente();
    const t = tool('door', ctx.env);
    const p = naFace(2, 1.2);
    t.move(p);
    t.space!();
    expect(t.preview3d?.().length ?? 0).toBeGreaterThan(0);
    t.click(p);
    const [o] = aberturas(ctx);
    expect(o!.flipHand).toBe(true);
    expect(o!.flipFacing).toBe(false);
  });
});

describe('Porta no 3D: cotas temporárias digitadas', () => {
  it('digitar a distância ao início da parede coloca o centro no valor exato', () => {
    const ctx = ambiente();
    const p = naFace(2, 1.2);
    const plano = resolverPlanoTrabalho(ctx.store.project, { modo: 'face' }, 'lv_0', p);
    const cota = cotasDoPlano(ctx.store.project, plano, [2, MEIA_ESPESSURA, 1.2]).find((c) => c.direcao === 'u-')!;
    expect(cota).toBeDefined();
    expect(cota.valor).toBeCloseTo(2, 6);
    expect(cota.tipo).toBe('quina');
    const t = tool('door', ctx.env);
    const sintetico = ponteiroSobrePonto3d(plano, pontoPorCota(cota, 1));
    t.move(sintetico);
    t.click(sintetico);
    const [o] = aberturas(ctx);
    expect(o!.offset).toBeCloseTo(1, 6);
    // A cota digitada vale no ponto gravado (a distância ao início da parede é 1,00 m).
    const depois = cotasDoPlano(ctx.store.project, plano, [1, MEIA_ESPESSURA, 1.2]).find((c) => c.direcao === 'u-')!;
    expect(depois.valor).toBeCloseTo(1, 6);
  });

  it('digitar a distância à esquadria vizinha posiciona a nova porta pela borda da existente', () => {
    const ctx = ambiente();
    tool('door', ctx.env).click(naFace(2, 1.2));
    const p = naFace(3.4, 1.2);
    const plano = resolverPlanoTrabalho(ctx.store.project, { modo: 'face' }, 'lv_0', p);
    const cota = cotasDoPlano(ctx.store.project, plano, [3.4, MEIA_ESPESSURA, 1.2]).find((c) => c.direcao === 'u-')!;
    expect(cota.tipo).toBe('abertura');
    expect(cota.valor).toBeCloseTo(1, 6); // borda da porta existente em 2,40
    const t = tool('door', ctx.env);
    const sintetico = ponteiroSobrePonto3d(plano, pontoPorCota(cota, 0.5));
    t.move(sintetico);
    t.click(sintetico);
    const segunda = aberturas(ctx).find((o) => Math.abs(o.offset - 2) > 0.5)!;
    expect(segunda.offset).toBeCloseTo(2.9, 6); // ponto a 0,50 m da borda (2,40)
  });
});

describe('Porta no 3D: sobreposição, limites da parede e parede curva e inclinada', () => {
  it('ponto ocupado: prévia inválida (vermelha) e o clique não grava', () => {
    const ctx = ambiente();
    tool('door', ctx.env).click(naFace(2, 1.2));
    expect(aberturas(ctx)).toHaveLength(1);
    const t = tool('door', ctx.env);
    t.move(naFace(2.03, 1.2));
    const previa = t.preview3d?.() ?? [];
    expect(previa.length).toBeGreaterThan(0);
    expect(previa.some((s) => s.invalid)).toBe(true);
    t.click(naFace(2.03, 1.2));
    expect(aberturas(ctx)).toHaveLength(1);
  });

  it('não sai da parede: o centro fica preso à folga de 1 cm da ponta', () => {
    const ctx = ambiente();
    const t = tool('door', ctx.env);
    t.click(naFace(0.05, 1.2));
    expect(aberturas(ctx)[0]!.offset).toBeCloseTo(0.41, 6);
  });

  it('parede curva e inclinada aceita a porta no 3D (prévia presente, cursor livre e a porta é gravada)', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, sag: 0.4, tilt: 10 }) });
    const ctx = makeEnv(store);
    const t = tool('door', ctx.env);
    const p = naFace(2, 1.2);
    t.move(p);
    expect((t.preview3d?.() ?? []).length).toBeGreaterThan(0);
    expect(t.blocked?.()).toBeFalsy();
    t.click(p);
    expect(aberturas(ctx)).toHaveLength(1);
    expect(aberturas(ctx)[0]!.hostId).toBe('w1');
  });

  it('fora de parede: sem prévia e com mensagem de status', () => {
    const ctx = ambiente();
    const mensagens: string[] = [];
    ctx.env.say = (msg: string) => { mensagens.push(msg); };
    const t = tool('door', ctx.env);
    const vazio: PointerInfo = { raw: { x: 2, y: 3 }, shift: false, ctrl: false, alt: false, ray3d: { origem: [2, 3, 6], direcao: [0, 0, -1] } };
    t.move(vazio);
    expect(t.preview3d?.() ?? []).toEqual([]);
    expect(mensagens.at(-1) ?? '').toContain('parede');
    t.click(vazio);
    expect(aberturas(ctx)).toHaveLength(0);
  });
});

describe('Porta no 3D: desfazer', () => {
  it('inserir no 3D volta num só passo de desfazer (a esquadria e a etiqueta juntas)', () => {
    const ctx = ambiente();
    const parede: Wall = walls(ctx.store)[0]!;
    const t = tool('door', ctx.env);
    t.click(naFace(2.2, 1.2));
    expect(aberturas(ctx)).toHaveLength(1);
    ctx.store.undo();
    expect(aberturas(ctx)).toHaveLength(0);
    expect(walls(ctx.store)).toHaveLength(1);
    expect(walls(ctx.store)[0]!.id).toBe(parede.id);
  });
});
