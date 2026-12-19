import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, makeCeiling, makeWall, type Component } from '@hestia/model';
import { makeEnv, P, tool } from './testEnv.ts';

/*
 * Ferramenta Componente com peça hospedada (0.2.9): a arandela encaixada na parede e a luminária de teto sobre o forro
 * nascem ligadas ao hospedeiro; o resto continua solto.
 */

const pecas = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

function familia(ctx: ReturnType<typeof makeEnv>, id: string): void {
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(id)!) });
  ctx.options.componentFamilyId = id;
  ctx.options.componentTypeId = null;
}

function comParede(): ReturnType<typeof makeEnv> {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
  return ctx;
}

describe('Componente: peça hospedada', () => {
  it('arandela encaixada na parede nasce ligada à face', () => {
    const ctx = comParede();
    familia(ctx, 'fam_luz_arandela');
    tool('component', ctx.env).click(P(2, 1.7));
    const c = pecas(ctx)[0]!;
    expect(c.hospedeiro).toMatchObject({ tipo: 'parede', id: 'w1', profundidadeMm: 0 });
  });

  it('luminária de teto sobre o forro nasce ligada à face de baixo', () => {
    const ctx = comParede();
    ctx.store.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }] }) });
    familia(ctx, 'fam_luz_plafon');
    tool('component', ctx.env).click(P(3, 4));
    const c = pecas(ctx)[0]!;
    expect(c.hospedeiro).toMatchObject({ tipo: 'forro', id: 'cf1', face: 'baixo' });
    // Forro de gesso: face inferior 2,5575 m; plafon de 80 mm fica com o topo nela (origem em 2,4775 m).
    expect(c.z).toBeCloseTo(2.4775, 6);
  });

  it('móvel comum continua solto mesmo sobre o forro', () => {
    const ctx = comParede();
    ctx.store.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }] }) });
    familia(ctx, 'fam_comoda');
    tool('component', ctx.env).click(P(3, 4));
    expect(pecas(ctx)[0]!.hospedeiro).toBeUndefined();
  });
});
