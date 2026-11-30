import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria } from './caixaria.ts';
import {
  definirFitaDaPeca,
  definirFitaQuatroLados,
  definirMaterialDaFrente,
  definirMaterialDaPeca,
  definirMaterialDoCorpo,
} from './caixariaAcabamento.ts';
import { compilarCaixaria, sincronizarCaixaria } from './caixariaCompilar.ts';
import { desenharPortaNaFachada } from './fachada.ts';
import { definirMedidaFinal } from './medidasFinais.ts';

describe('caixariaAcabamento (E9)', () => {
  it('aplica material do corpo e sobreposição por peça preservando entre compilações', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(definirMaterialDoCorpo(f, 'comp_carvalho')).toBeNull();
    expect(f.pecas.find((p) => p.id === 'cx_latE')?.material).toBe('comp_carvalho');

    expect(definirMaterialDaPeca(f, 'cx_latD', 'comp_freijo')).toBeNull();
    expect(f.pecas.find((p) => p.id === 'cx_latD')?.material).toBe('comp_freijo');
    expect(f.pecas.find((p) => p.id === 'cx_latE')?.material).toBe('comp_carvalho');

    // Mudar L sincroniza de novo e mantém os acabamentos.
    expect(definirMedidaFinal(f, 'L', 1000)).toBeNull();
    sincronizarCaixaria(f);
    expect(f.pecas.find((p) => p.id === 'cx_latE')?.material).toBe('comp_carvalho');
    expect(f.pecas.find((p) => p.id === 'cx_latD')?.material).toBe('comp_freijo');

    // Restaurar volta ao material do corpo.
    expect(definirMaterialDaPeca(f, 'cx_latD', undefined)).toBeNull();
    expect(f.pecas.find((p) => p.id === 'cx_latD')?.material).toBe('comp_carvalho');
  });

  it('controla fita de borda por lado e nos 4 lados sem apagar na sincronização', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(definirFitaDaPeca(f, 'cx_base', 'n', undefined)).toBeNull();
    expect(f.pecas.find((p) => p.id === 'cx_base')?.fita?.n).toBeUndefined();

    expect(definirFitaQuatroLados(f, 'cx_latE', 'fita_carvalho')).toBeNull();
    expect(f.pecas.find((p) => p.id === 'cx_latE')?.fita).toEqual({
      n: 'fita_carvalho',
      s: 'fita_carvalho',
      l: 'fita_carvalho',
      o: 'fita_carvalho',
    });

    const compilada = compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE');
    expect(compilada?.fita).toEqual({
      n: 'fita_carvalho',
      s: 'fita_carvalho',
      l: 'fita_carvalho',
      o: 'fita_carvalho',
    });
  });

  it('aplica material específico a uma porta da fachada', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    const res = desenharPortaNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 0, z1: 720 }, { folhas: 2 }, { L: 800, A: 720, esp: 18 });
    expect(res.erro).toBeNull();
    expect(definirMaterialDaFrente(f, res.id!, 'comp_vidro_fume')).toBeNull();
    const portas = f.pecas.filter((p) => p.papel === 'porta');
    expect(portas.length).toBe(2);
    expect(portas.every((p) => p.material === 'comp_vidro_fume')).toBe(true);
  });
});
