import { familiaDaBiblioteca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverFamilia, resolverFamiliaEmCache } from './resolver.ts';

describe('resolverFamiliaEmCache', () => {
  const te = familiaDaBiblioteca('fam_pvc_esgoto_te')!;

  it('devolve o mesmo resultado que resolverFamilia, sem refazer a conta na segunda vez', () => {
    const entrada = { valores: { DN: 100, L: 1000 } };
    const novo = resolverFamilia(te, entrada);
    const a = resolverFamiliaEmCache(te, entrada);
    expect(a.ligacoes).toEqual(novo.ligacoes);
    expect(a.env).toEqual(novo.env);
    expect(resolverFamiliaEmCache(te, { valores: { L: 1000, DN: 100 } })).toBe(a); // ordem das chaves não importa
  });

  it('entradas diferentes não se misturam', () => {
    const a = resolverFamiliaEmCache(te, { valores: { DN: 100, L: 1000 } });
    const b = resolverFamiliaEmCache(te, { valores: { DN: 50, L: 1000 } });
    expect(b).not.toBe(a);
    expect(b.env.De).not.toBe(a.env.De);
  });

  it('a mesma família da biblioteca é o mesmo objeto (o cache por objeto vale entre chamadas)', () => {
    expect(familiaDaBiblioteca('fam_pvc_esgoto_te')).toBe(te);
  });
});
