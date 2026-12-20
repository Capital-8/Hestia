import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { makeEnv, P, tool } from './testEnv.ts';

/*
 * Vistoria elétrica 11/12 (A5): a caixa octogonal de teto entrava em z = 0 e exigia editar a Elevação Z. Agora ela nasce na
 * cota do forro do nível, como as luminárias de teto (topo encostado no forro).
 */

type Ctx = ReturnType<typeof makeEnv>;

const componentes = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

function familia(ctx: Ctx, id: string): string {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  ctx.options.componentFamilyId = f.id;
  ctx.options.componentTypeId = null;
  return f.id;
}

describe('caixa octogonal nasce no forro (A5)', () => {
  it('a caixa octogonal de embutir de 100 mm fica com a face inferior em 3,0 m (cota do nível), eixo vertical', () => {
    const ctx = makeEnv();
    familia(ctx, 'fam_caixa_octogonal');
    tool('component', ctx.env).click(P(1, 2));
    expect(componentes(ctx)).toHaveLength(1);
    expect(componentes(ctx)[0]!.z).toBe(3);
    expect(componentes(ctx)[0]!.inclinacao).toEqual([Math.PI / 2, Math.PI / 2]);
  });

  it('a caixa octogonal do catálogo (91,4 mm de altura) também fica com a face inferior em 3,0 m e eixo vertical', () => {
    const ctx = makeEnv();
    familia(ctx, 'fam_eletrica_caixa_octogonal');
    const t = tool('component', ctx.env);
    t.move(P(1, 2));
    t.click(P(1, 2));
    expect(componentes(ctx)[0]!.z).toBe(3);
    expect(componentes(ctx)[0]!.inclinacao).toEqual([Math.PI / 2, Math.PI / 2]);
  });
});
