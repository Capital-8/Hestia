import { describe, expect, it } from 'vitest';
import { ajusteDoVeio, idComVeio, lerVeio, materialComVeio } from './veioVariado.ts';
import { materialDoCatalogoUnico } from './catalogoMateriaisUnico.ts';

describe('veio variado por peça', () => {
  it('o id da variante volta ao material base, ao tipo e à variante', () => {
    const id = idComVeio('comp_nogueira', 'tabuas', 11);
    expect(id).toBe('comp_nogueira~veiot3');
    expect(lerVeio(id)).toEqual({ base: 'comp_nogueira', tipo: 'tabuas', variante: 3 });
    expect(lerVeio(idComVeio('comp_carvalho', 'cruzado', 2))).toEqual({ base: 'comp_carvalho', tipo: 'cruzado', variante: 2 });
    expect(lerVeio('comp_nogueira')).toBeNull();
    expect(lerVeio('comp_nogueira~lum_ffffff_1.00')).toBeNull();
  });

  it('tábuas vizinhas mostram trechos diferentes da MESMA textura, sem trocar cor nem material', () => {
    const m = materialDoCatalogoUnico('comp_nogueira')!;
    const t0 = m.aparencia!.textura!;
    const a = materialComVeio(m, 'tabuas', 1);
    const b = materialComVeio(m, 'tabuas', 2);
    expect(a.color).toBe(m.color);
    expect(a.aparencia!.textura!.imagemId).toBe(t0.imagemId);
    expect(a.aparencia!.textura!.escalaMetros).toBe(t0.escalaMetros);
    expect(a.aparencia!.textura!.deslocamento).not.toEqual(b.aparencia!.textura!.deslocamento);
    expect(a.aparencia!.textura!.rotacao).toBe(t0.rotacao);
    expect(materialComVeio(m, 'cruzado', 1).aparencia!.textura!.rotacao).toBe(t0.rotacao + 90);
    expect(m.aparencia!.textura!.deslocamento).toEqual(t0.deslocamento);
  });

  it('o ajuste é determinístico e fica dentro de um ladrilho', () => {
    for (let k = 0; k < 8; k++) {
      const x = ajusteDoVeio('tabuas', k, 0.74);
      expect(x).toEqual(ajusteDoVeio('tabuas', k, 0.74));
      expect(x.dx).toBeGreaterThanOrEqual(0);
      expect(x.dx).toBeLessThan(0.74);
      expect(x.dy).toBeLessThan(0.74);
    }
  });
});
