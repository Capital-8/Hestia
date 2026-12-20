import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  FAMILIA_ARMARIO,
  familiaDaBiblioteca,
  isComponent,
  levelElevation,
  makeLevel,
  makeSlab,
  makeWall,
  ProjectStore,
  type Component,
} from '@hestia/model';
import { calcularPonto3d, paredeSobPonteiro3d } from './calculadorPosicao3d.ts';
import { buildFurnitureAsset, isFurniture, type Furniture } from '@hestia/model';
import { setFurnitureToPlace } from './furnitureTool.ts';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Calculador único de posição no 3D (0.2.9): a prévia e o clique usam o mesmo resultado; o elemento nasce no nível do plano.
 * Pavimentos: lv_1 = 3,0 m (laje de piso em 3,0) e lv_2 = 5,8 m.
 */

function ambiente(levelId = 'lv_0') {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3.0 }) });
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pav. 3', elevation: 5.8 }) });
  store.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], heightOffset: 0 }) });
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w_p2', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, height: 2.8 }) });
  const ctx = makeEnv(store, { levelId });
  return ctx;
}

const baixo = [0, 0, -1] as const;
const ptr = (x: number, y: number, extra: Partial<PointerInfo> = {}): PointerInfo => ({
  raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, 12], direcao: baixo }, ...extra,
});
const sobreLaje = (x: number, y: number): PointerInfo => ptr(x, y, { superficies3d: [{ elementId: 'sl_p2', ponto: [x, y, 3.0], distancia: 9 }], hit3d: 'sl_p2', hitZ: 3.0 });
const comps = (ctx: ReturnType<typeof ambiente>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

describe('calcularPonto3d: plano de trabalho + regra de nível', () => {
  it('modo nível (padrão) com o térreo ativo ignora a laje do pavimento 2 e fica no plano do térreo', () => {
    const ctx = ambiente('lv_0');
    const r = calcularPonto3d(ctx.env, sobreLaje(4, 4));
    expect(r.origem).toBe('plano');
    expect(r.levelId).toBe('lv_0');
    expect(r.ponto[2]).toBeCloseTo(0, 9);
    expect(r.z).toBeCloseTo(0, 9);
  });

  it('modo face: o ponto na laje do pavimento 2 grava no pavimento 2 com z relativo 0 (antes: nível 0 com z = 3)', () => {
    const ctx = ambiente('lv_0');
    const r = calcularPonto3d(ctx.env, sobreLaje(4, 4), { plano: { modo: 'face' } });
    expect(r.origem).toBe('superficie');
    expect(r.levelId).toBe('lv_1');
    expect(r.ponto[2]).toBeCloseTo(3.0, 9);
    expect(r.z).toBeCloseTo(0, 9);
    expect(r.plano.modo).toBe('face');
  });

  it('modo outro nível: plano no pavimento 3, nível e z relativos a ele', () => {
    const ctx = ambiente('lv_0');
    const r = calcularPonto3d(ctx.env, ptr(2, 2), { plano: { modo: 'outroNivel', nivelId: 'lv_2' } });
    expect(r.levelId).toBe('lv_2');
    expect(r.ponto[2]).toBeCloseTo(5.8, 9);
    expect(r.z).toBeCloseTo(0, 9);
  });

  it('Ctrl trava a cota do último ponto; o nível continua o do plano e o z relativo acompanha', () => {
    const ctx = ambiente('lv_1');
    const r = calcularPonto3d(ctx.env, ptr(2, 2, { ctrl: true }), { ultimoPonto: [1, 1, 4.2] });
    expect(r.ponto[2]).toBeCloseTo(4.2, 9);
    expect(r.levelId).toBe('lv_1');
    expect(r.z).toBeCloseTo(1.2, 9);
  });
});

describe('Componente no 3D: prévia = clique', () => {
  it('modo face na laje do pavimento 2 com o térreo ativo: prévia e peça saem no pavimento 2 (z abs 3,0), nível 1, z 0', () => {
    const ctx = ambiente('lv_0');
    ctx.env.options().plano3d = { modo: 'face' };
    const f = { ...structuredClone(FAMILIA_ARMARIO), id: 'fam_armario_3d', nome: 'Armário 3D', categoria: 'equipamento' as const, ligacoes: [] };
    ctx.store.exec({ type: 'upsertFamily', family: f });
    ctx.env.options().componentFamilyId = f.id;
    const t = tool('component', ctx.env);
    const p = sobreLaje(4, 4);
    t.move(p);
    const previa = t.preview3d?.() ?? [];
    expect(previa.length).toBeGreaterThan(0);
    expect(previa.find((s) => s.point)!.point![2]).toBeCloseTo(3.0, 5);
    t.click(p);
    const peca = comps(ctx).find((c) => c.familyId === f.id)!;
    expect(peca.levelId).toBe('lv_1');
    expect(peca.z + levelElevation(ctx.store.project, peca.levelId)).toBeCloseTo(3.0, 5);
    expect(peca.z).toBeCloseTo(0, 5);
  });

  it('luminária de teto sem superfície nasce no forro do nível (não no piso), igual na prévia e no clique; a caixa aparece na prévia', () => {
    const ctx = ambiente('lv_1');
    const f = familiaDaBiblioteca('fam_luz_plafon')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
    ctx.env.options().componentFamilyId = f.id;
    const t = tool('component', ctx.env);
    const p = ptr(2, 2);
    t.move(p);
    const previa = t.preview3d?.() ?? [];
    // Âncora da luminária (ponto) e arestas da caixa octogonal (mais segmentos do que só a luminária).
    const ancora = previa.find((s) => s.point)!;
    expect(ancora.point![2]).toBeGreaterThan(3.0 + 2.5); // piso 3,0 + pé-direito ~3,0
    const semCaixa = (() => {
      ctx.env.options().caixaNoForro = false;
      t.move(p);
      const n = (t.preview3d?.() ?? []).length;
      ctx.env.options().caixaNoForro = true;
      t.move(p);
      return n;
    })();
    expect(previa.length).toBeGreaterThan(semCaixa);
    t.click(p);
    const lum = comps(ctx).find((c) => c.familyId === 'fam_luz_plafon')!;
    const cx = comps(ctx).find((c) => c.familyId === 'fam_caixa_octogonal')!;
    expect(lum.z + 3.0).toBeCloseTo(ancora.point![2], 5);
    expect(cx.levelId).toBe('lv_1');
    // A caixa da prévia está na mesma cota absoluta da gravada.
    const zCaixaPrevia = Math.max(...previa.filter((s) => !s.point).flatMap((s) => [s.a[2], s.b[2]]));
    expect(zCaixaPrevia).toBeGreaterThanOrEqual(cx.z + 3.0 - 1e-6);
  });
});

describe('hospedagem em parede no 3D', () => {
  it('raio que acerta a janela usa a parede da janela, não a parede mais próxima do ponto no piso', () => {
    const ctx = ambiente('lv_1');
    ctx.store.exec({ type: 'addOpening', opening: { id: 'op_j', kind: 'window', typeId: 'ot_j120', hostId: 'w_p2', offset: 4, flipped: false } as never });
    const r = paredeSobPonteiro3d(ctx.env, { superficies3d: [{ elementId: 'op_j', ponto: [4, 0, 4.2], distancia: 3 }, { elementId: 'w_p2', ponto: [4, 0.07, 4.2], distancia: 3.1 }] });
    expect(r).toMatchObject({ paredeId: 'w_p2', nivelId: 'lv_1', viaAbertura: true });
  });

  it('parede de outro pavimento é aceita com o nível dela; laje na frente cancela', () => {
    const ctx = ambiente('lv_0');
    const r = paredeSobPonteiro3d(ctx.env, { superficies3d: [{ elementId: 'w_p2', ponto: [4, 0, 4.2], distancia: 3 }] });
    expect(r).toMatchObject({ paredeId: 'w_p2', nivelId: 'lv_1', viaAbertura: false });
    expect(paredeSobPonteiro3d(ctx.env, { superficies3d: [{ elementId: 'sl_p2', ponto: [4, 4, 3], distancia: 1 }, { elementId: 'w_p2', ponto: [4, 0, 4.2], distancia: 3 }] })).toBeNull();
  });
});

describe('Móvel importado no 3D: prévia e nível do plano', () => {
  it('tem prévia no 3D e, no modo face sobre a laje do pavimento 2, grava no pavimento 2 sem deslocar o z', () => {
    const ctx = ambiente('lv_0');
    const positions = new Float32Array([0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0, 0, 0, 0.5, 2, 0, 0.5, 2, 1, 0.5, 0, 1, 0.5]);
    const a = buildFurnitureAsset({
      name: 'Mesa', sourceFileName: 'mesa.glb', sourceFormat: 'glb',
      defs: [{ id: 'd', name: 'd', positions, normals: new Float32Array(24), uvs: new Float32Array(0), indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]), groups: [{ start: 0, count: 12, materialIndex: 0 }] }],
      materials: [{ name: 'm', color: [1, 1, 1], opacity: 1 }], textures: [],
    });
    ctx.store.exec({ type: 'addFurnitureAsset', asset: a });
    setFurnitureToPlace(a.id);
    ctx.env.options().plano3d = { modo: 'face' };
    const t = tool('furniture', ctx.env);
    expect(t.hover3d).toBe(true);
    const p = sobreLaje(4, 4);
    t.move(p);
    const previa = t.preview3d?.() ?? [];
    expect(previa.some((s) => s.dashed)).toBe(true);
    for (const s of previa) expect(s.a[2]).toBeCloseTo(3.01, 5);
    t.click(p);
    const [f] = Object.values(ctx.store.project.elements).filter(isFurniture) as Furniture[];
    expect(f!.levelId).toBe('lv_1');
    expect(f!.z).toBeCloseTo(0, 6);
    setFurnitureToPlace(null);
  });
});

describe('cota temporária editada move o elemento (clicar e digitar)', () => {
  it('Componente no pavimento 2: digitar 1,50 m na cota até a parede coloca a peça a 1,50 m da face', async () => {
    const { cotasDoPlano, pontoPorCota } = await import('./cotasTemporarias3d.ts');
    const { ponteiroSobrePonto3d, resolverPlanoTrabalho } = await import('./planoTrabalho3d.ts');
    const ctx = ambiente('lv_1');
    const f = familiaDaBiblioteca('fam_luz_plafon')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
    ctx.env.options().componentFamilyId = f.id;
    ctx.env.options().caixaNoForro = false;
    const p = ptr(4, 3);
    const plano = resolverPlanoTrabalho(ctx.store.project, { modo: 'nivel' }, 'lv_1', p);
    const cota = cotasDoPlano(ctx.store.project, plano, [4, 3, 3.0]).find((c) => c.direcao === 'v-')!;
    expect(cota).toBeDefined(); // a parede sul (y = 0) está a ~3 m, menos meia espessura
    const novo = pontoPorCota(cota, 1.5);
    const t = tool('component', ctx.env);
    const sint = ponteiroSobrePonto3d(plano, novo);
    t.move(sint);
    t.click(sint);
    const lum = comps(ctx).find((c) => c.familyId === 'fam_luz_plafon')!;
    expect(lum.levelId).toBe('lv_1');
    // o elemento é centrado no ponto clicado (origem da família no centro): o canto fica meia profundidade (0,2 m) atrás
    expect(lum.y).toBeCloseTo(novo[1] - 0.2, 6);
    const depois = cotasDoPlano(ctx.store.project, plano, [novo[0], novo[1], 3.0]).find((c) => c.direcao === 'v-')!;
    expect(depois.valor).toBeCloseTo(1.5, 6);
  });
});

describe('luminária de teto apontada para o topo da laje (modo face)', () => {
  it('fica na cota do forro do pavimento (não no piso); apontando a face de baixo da laje vale a cota apontada', () => {
    const ctx = ambiente('lv_0');
    ctx.env.options().plano3d = { modo: 'face' };
    ctx.env.options().caixaNoForro = false;
    const f = familiaDaBiblioteca('fam_luz_plafon')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
    ctx.env.options().componentFamilyId = f.id;
    const t = tool('component', ctx.env);
    t.click(sobreLaje(4, 4));
    const lum = comps(ctx).find((c) => c.familyId === 'fam_luz_plafon')!;
    expect(lum.levelId).toBe('lv_1');
    expect(lum.z).toBeGreaterThan(2.5); // forro do pavimento 2 (pé-direito ~3,0): antes ficava em z = 0 (no piso)
    expect(lum.z).toBeLessThan(3.2);
    // face de baixo da laje (raio de baixo para cima): vale a cota apontada (z = base da laje - 0 no nível)
    const baixoDaLaje: PointerInfo = { raw: { x: 2, y: 2 }, shift: false, ctrl: false, alt: false, ray3d: { origem: [2, 2, -4], direcao: [0, 0, 1] }, superficies3d: [{ elementId: 'sl_p2', ponto: [2, 2, 2.88], distancia: 6.9 }], hit3d: 'sl_p2', hitZ: 2.88 };
    t.click(baixoDaLaje);
    const outras = comps(ctx).filter((c) => c.familyId === 'fam_luz_plafon');
    expect(outras).toHaveLength(2);
    const sob = outras.find((c) => Math.abs(c.x - 2) < 0.5 || Math.abs(c.y - 2) < 0.5)!;
    expect(sob.z + levelElevation(ctx.store.project, sob.levelId)).toBeCloseTo(2.88, 2);
  });
});
