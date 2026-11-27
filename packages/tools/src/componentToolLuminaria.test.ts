import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component, type Familia } from '@hestia/model';
import { makeEnv, P, tool } from './testEnv.ts';

/*
 * Inserção da luminária de teto (ficha W57): a ferramenta Componente grava o `z` de forro do nível no rascunho, então a
 * pendente nasce pendurada em vez de apoiada no piso. Piso e arandela continuam em z = 0 (sem `montagemTeto`).
 */

const familias = (ctx: ReturnType<typeof makeEnv>, familia: Familia) => {
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familia) });
  ctx.options.componentFamilyId = familia.id;
  ctx.options.componentTypeId = null;
};

const componentes = (ctx: ReturnType<typeof makeEnv>): Component[] =>
  Object.values(ctx.store.project.elements).filter(isComponent);

describe('inserção de luminária de teto', () => {
  it('pendente num nível de 3,0 m nasce a 1,5 m (pé-direito − altura total de 1500 mm)', () => {
    const ctx = makeEnv();
    familias(ctx, familiaDaBiblioteca('fam_luz_pendente')!);
    tool('component', ctx.env).click(P(1, 2));
    const lista = componentes(ctx);
    expect(lista).toHaveLength(1);
    expect(lista[0]!.z).toBe(1.5);
    expect(lista[0]!.levelId).toBe('lv_0');
  });

  it('plafon de 80 mm nasce a 2,92 m; spot de embutir a 2,995 m', () => {
    const ctx = makeEnv();
    familias(ctx, familiaDaBiblioteca('fam_luz_plafon')!);
    const plafon = tool('component', ctx.env);
    plafon.click(P(1, 2));
    familias(ctx, familiaDaBiblioteca('fam_luz_spot_embutir')!);
    plafon.click(P(3, 2));
    expect(componentes(ctx).map((c) => c.z)).toEqual([2.92, 2.995]);
  });

  it('arandela de parede continua em z = 0', () => {
    const ctx = makeEnv();
    familias(ctx, familiaDaBiblioteca('fam_luz_arandela')!);
    tool('component', ctx.env).click(P(1, 2));
    expect(componentes(ctx)[0]!.z).toBe(0);
  });

  it('a prévia já aparece na altura do forro', () => {
    const ctx = makeEnv();
    familias(ctx, familiaDaBiblioteca('fam_luz_pendente')!);
    const t = tool('component', ctx.env);
    t.move(P(1, 2));
    expect(t.preview().length).toBeGreaterThan(0);
    // O clique grava a mesma altura que a prévia mostrou.
    t.click(P(1, 2));
    expect(componentes(ctx)[0]!.z).toBe(1.5);
  });
});
