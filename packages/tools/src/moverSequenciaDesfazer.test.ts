import { describe, expect, it } from 'vitest';
import { isComponent, type Component } from '@hestia/model';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * F12 (defeito 2 da F11): Mover um trecho que acaba emendado em barras (esgoto Krona DN 100 em U, trecho do meio levado 7 m) e um
 * Ctrl+Z devem devolver o projeto IDÊNTICO ao de antes (ids, poses e ligações).
 */
const ESG = 'fam_krona_esgoto_tubo_corte';
type Ctx = ReturnType<typeof makeEnv>;
const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

function desenharU(): Ctx {
  const ctx = makeEnv();
  ctx.env.say = () => {};
  ctx.env.gridStep = () => 0.01;
  ctx.env.metersPerPixel = () => 0.001;
  ctx.env.options().componentFamilyId = ESG;
  opcoesTubo.dn = 100;
  const t = tool('tubo', ctx.env);
  for (const [x, y] of [[0, 0], [1, 0], [1, 1], [2.2, 1]] as const) clickAt(t, x, y);
  t.cancel();
  return ctx;
}

describe('Mover trecho que vira sequência de barras: Ctrl+Z', () => {
  it('desfaz tudo: projeto idêntico ao snapshot inicial', () => {
    const ctx = desenharU();
    const meio = comps(ctx).find((c) => c.familyId === ESG && Math.abs(c.x - 1) < 0.2 && c.y > 0 && c.y < 0.5)!;
    expect(meio).toBeTruthy();
    const foto = JSON.stringify(ctx.store.project);
    const idsAntes = Object.keys(ctx.store.project.elements).sort();
    ctx.env.setSelection([meio.id]);
    const t = tool('move', ctx.env);
    t.move(P(1, 0.5));
    t.click(P(1, 0.5));
    t.move(P(8, 0.5));
    t.click(P(8, 0.5));
    expect(JSON.stringify(ctx.store.project)).not.toBe(foto);
    expect(Object.keys(ctx.store.project.elements).length).toBeGreaterThan(idsAntes.length);
    ctx.store.undo();
    expect(Object.keys(ctx.store.project.elements).sort()).toEqual(idsAntes);
    // Igualdade profunda (ids, poses, ligações e valores): o Immer devolve os elementos apagados pelo desfazer no FIM do objeto, então
    // a ORDEM das chaves de `elements` pode mudar; ela não é dado do projeto (o conteúdo de cada elemento é idêntico).
    expect(ctx.store.project).toEqual(JSON.parse(foto));
  });
});
