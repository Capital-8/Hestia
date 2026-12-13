import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria } from './caixaria.ts';
import {
  definirFitaPreset,
  fitaSeguePreset,
  ladosDoPresetFita,
} from './caixariaAcabamento.ts';
import { compilarCaixaria } from './caixariaCompilar.ts';
import { FAMILIA_ARMARIO } from './exemplos.ts';

describe('padrões de fita de borda (0.2.9)', () => {
  it('cada padrão devolve os lados literais, na ordem da interface', () => {
    expect(ladosDoPresetFita('quatro_lados')).toEqual(['n', 's', 'l', 'o']);
    expect(ladosDoPresetFita('so_frente')).toEqual(['n']);
    expect(ladosDoPresetFita('frente_laterais')).toEqual(['n', 'l', 'o']);
  });

  it('peça livre: "só frente" troca o mapa e não deixa lados da fita anterior', () => {
    const f = structuredClone(FAMILIA_ARMARIO);
    const peca = f.pecas.find((p) => p.id === 'latE')!;
    peca.fita = { n: 'antiga', s: 'antiga', l: 'antiga', o: 'antiga' };

    expect(definirFitaPreset(f, 'latE', 'so_frente', 'fita_pvc_1')).toBeNull();
    expect(peca.fita).toEqual({ n: 'fita_pvc_1' });

    expect(definirFitaPreset(f, 'latE', 'frente_laterais', 'fita_pvc_1')).toBeNull();
    expect(peca.fita).toEqual({ n: 'fita_pvc_1', l: 'fita_pvc_1', o: 'fita_pvc_1' });

    expect(definirFitaPreset(f, 'latE', 'quatro_lados', 'fita_pvc_2')).toBeNull();
    expect(peca.fita).toEqual({ n: 'fita_pvc_2', s: 'fita_pvc_2', l: 'fita_pvc_2', o: 'fita_pvc_2' });
  });

  it('peça de caixaria: o padrão sobrevive à sincronização e limpar remove tudo', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(definirFitaPreset(f, 'cx_latE', 'so_frente', 'fita_pvc_1')).toBeNull();
    expect(f.pecas.find((p) => p.id === 'cx_latE')?.fita).toEqual({ n: 'fita_pvc_1' });
    expect(compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')?.fita).toEqual({ n: 'fita_pvc_1' });

    expect(definirFitaPreset(f, 'cx_latE', 'frente_laterais', 'fita_pvc_1')).toBeNull();
    expect(compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')?.fita).toEqual({
      n: 'fita_pvc_1', l: 'fita_pvc_1', o: 'fita_pvc_1',
    });

    expect(definirFitaPreset(f, 'cx_latE', 'quatro_lados', undefined)).toBeNull();
    expect(compilarCaixaria(f).pecas.find((p) => p.id === 'cx_latE')?.fita).toEqual({});
    expect(f.caixaria?.acabamentos?.['cx_latE']).toEqual({ fita: {} });
  });

  it('fitaSeguePreset compara lados e fita, e o vazio só casa com o mapa vazio', () => {
    expect(fitaSeguePreset({ fita: { n: 'f' } }, 'so_frente', 'f')).toBe(true);
    expect(fitaSeguePreset({ fita: { n: 'f', s: 'f' } }, 'so_frente', 'f')).toBe(false);
    expect(fitaSeguePreset({ fita: { n: 'g' } }, 'so_frente', 'f')).toBe(false);
    expect(fitaSeguePreset({ fita: undefined }, 'so_frente', undefined)).toBe(true);
    expect(fitaSeguePreset({ fita: { s: 'f' } }, 'so_frente', undefined)).toBe(false);
  });
});
