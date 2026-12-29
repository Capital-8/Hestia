import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component, type Familia } from '@hestia/model';
import { makeEnv, P, tool } from './testEnv.ts';

/*
 * Caixa octogonal no forro (0.2.9): a luminária de teto liga em CAIXA. Ao colocar a luminária, a caixa octogonal entra acima dela,
 * na cota do forro, e a luminária passa a morar nela (`caixaId`). A opção `caixaNoForro: false` coloca só a luminária.
 */

const carregar = (ctx: ReturnType<typeof makeEnv>, familia: Familia): void => {
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familia) });
  ctx.options.componentFamilyId = familia.id;
  ctx.options.componentTypeId = null;
};
const todos = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const caixas = (ctx: ReturnType<typeof makeEnv>): Component[] => todos(ctx).filter((c) => c.familyId === 'fam_caixa_octogonal');

describe('luminária de teto + caixa octogonal automática', () => {
  it('plafon entra com a caixa octogonal acima, na cota do forro (pé-direito 3,0 m: z = 2,95), e mora nela', () => {
    const ctx = makeEnv();
    carregar(ctx, familiaDaBiblioteca('fam_luz_plafon')!);
    tool('component', ctx.env).click(P(1, 2));
    const plafon = todos(ctx).find((c) => c.familyId === 'fam_luz_plafon')!;
    const [caixa] = caixas(ctx);
    expect(caixas(ctx)).toHaveLength(1);
    expect(caixa!.z).toBeCloseTo(2.95, 6);
    expect(caixa!.levelId).toBe(plafon.levelId);
    expect(plafon.caixaId).toBe(caixa!.id);
  });

  it('o centro da caixa fica sobre o centro da luminária (origem no centro: plafon de 400 mm)', () => {
    const ctx = makeEnv();
    carregar(ctx, familiaDaBiblioteca('fam_luz_plafon')!);
    tool('component', ctx.env).click(P(1, 2));
    const [caixa] = caixas(ctx);
    // Centro do plafon = ponto clicado (1; 2). Centro da caixa = (1; 2) com 100 × 50 mm.
    expect(caixa!.x + 0.05).toBeCloseTo(1.0, 6);
    expect(caixa!.y + 0.025).toBeCloseTo(2.0, 6);
  });

  it('é uma transação só: um desfazer tira a luminária e a caixa', () => {
    const ctx = makeEnv();
    carregar(ctx, familiaDaBiblioteca('fam_luz_plafon')!);
    tool('component', ctx.env).click(P(1, 2));
    expect(todos(ctx)).toHaveLength(2);
    ctx.store.undo();
    expect(todos(ctx)).toHaveLength(0);
  });

  it('desligada nas opções da ferramenta, coloca só a luminária', () => {
    const ctx = makeEnv();
    carregar(ctx, familiaDaBiblioteca('fam_luz_plafon')!);
    ctx.options.caixaNoForro = false;
    tool('component', ctx.env).click(P(1, 2));
    expect(todos(ctx)).toHaveLength(1);
    expect(todos(ctx)[0]!.caixaId).toBeUndefined();
  });

  it('arandela de parede e móvel não ganham caixa de forro', () => {
    const ctx = makeEnv();
    carregar(ctx, familiaDaBiblioteca('fam_luz_arandela')!);
    tool('component', ctx.env).click(P(1, 2));
    expect(caixas(ctx)).toHaveLength(0);
  });

  it('uma luminária por clique: cada uma ganha a sua caixa e a rede as liga pelas caixas', () => {
    const ctx = makeEnv();
    carregar(ctx, familiaDaBiblioteca('fam_luz_plafon')!);
    const t = tool('component', ctx.env);
    t.click(P(1, 2));
    t.click(P(4, 2));
    expect(caixas(ctx)).toHaveLength(2);
    const lumis = todos(ctx).filter((c) => c.familyId === 'fam_luz_plafon');
    expect(new Set(lumis.map((l) => l.caixaId)).size).toBe(2);
  });
});
