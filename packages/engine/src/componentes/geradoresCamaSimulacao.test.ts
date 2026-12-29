import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { volumeDaMalha } from './malha.ts';
import { resolverFamilia } from './resolver.ts';

const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);

describe('Cama e Colchão usam o gerador de travesseiro e colcha', () => {
  it('os corpos de travesseiro e colcha dos dois modelos são malhas editáveis congeladas', () => {
    for (const id of ['fam_gerador_cama', 'fam_gerador_colchao']) {
      const f = familiaDaBiblioteca(id)!;
      for (const corpoId of ['travesseiro', 'colchaLisa', 'colchaDobrada']) {
        const corpo = f.corpos?.find((c) => c.id === corpoId);
        expect(corpo, `${id}/${corpoId}`).toBeDefined();
        expect(corpo?.forma.tipo, `${id}/${corpoId}`).toBe('malhaEditavel');
      }
      expect(f.parametros.some((p) => p.id === 'travesseiros')).toBe(true);
      expect(f.parametros.some((p) => p.id === 'colcha')).toBe(true);
    }
  });

  it('Cama com travesseiros e colcha (lisa e dobrada) resolve sem erro e com volume positivo', () => {
    const f = familiaDaBiblioteca('fam_gerador_cama')!;
    for (const dobraColcha of [false, true]) {
      const r = resolverFamilia(f, { tipoId: 'casal', valores: { travesseiros: true, colcha: true, dobraColcha }, biblioteca });
      expect(r.erros).toEqual([]);
      const ids = (r.corpos ?? []).map((c) => c.id);
      expect(ids).toContain('travesseiro');
      expect(ids).toContain(dobraColcha ? 'colchaDobrada' : 'colchaLisa');
      const malhas = malhaDosCorpos(r.corpos ?? []);
      expect(malhas.erros).toEqual([]);
      expect(volumeDaMalha(malhas.solidas)).toBeGreaterThan(0);
    }
  });

  it('Colchão com travesseiros e colcha resolve sem erro e com volume positivo', () => {
    const f = familiaDaBiblioteca('fam_gerador_colchao')!;
    const r = resolverFamilia(f, { tipoId: 'colchao_casal', valores: { travesseiros: true, colcha: true, dobraColcha: true }, biblioteca });
    expect(r.erros).toEqual([]);
    const ids = (r.corpos ?? []).map((c) => c.id);
    expect(ids).toContain('travesseiro');
    expect(ids).toContain('colchaDobrada');
    const malhas = malhaDosCorpos(r.corpos ?? []);
    expect(malhas.erros).toEqual([]);
    expect(volumeDaMalha(malhas.solidas)).toBeGreaterThan(0);
  });
});
