import { describe, expect, it } from 'vitest';
import { dividirVao } from './caixaria.ts';
import { configDePes, quantidadeDePes } from './caixariaPes.ts';
import { MODELOS_PARTIDA, modelosDePartida } from './modelosPartida.ts';
import { validarFamilia } from './validar.ts';

describe('modelos de partida da galeria', () => {
  it('são oito: balcão, aéreo, torre, nicho, roupeiro, gaveteiro, painel de TV e torre de forno', () => {
    expect(MODELOS_PARTIDA.map((m) => m.id)).toEqual([
      'fam_partida_balcao',
      'fam_partida_aereo',
      'fam_partida_torre',
      'fam_partida_nicho',
      'fam_partida_roupeiro',
      'fam_partida_gaveteiro',
      'fam_partida_painel_tv',
      'fam_partida_torre_forno',
    ]);
  });

  it('todos validam em validarFamilia', () => {
    for (const f of modelosDePartida()) {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro'), f.id).toEqual([]);
      expect(f.pecas.length, f.id).toBeGreaterThan(4);
    }
  });

  it('têm as medidas usuais e são editáveis por espaço (caixaria, não fórmula)', () => {
    const [balcao, aereo, torre, nicho] = modelosDePartida();
    const medida = (f: typeof balcao, id: string): number => Number(f!.parametros.find((p) => p.id === id)!.padrao);
    expect([medida(balcao, 'L'), medida(balcao, 'A'), medida(balcao, 'P')]).toEqual([800, 850, 600]);
    expect([medida(aereo, 'A'), medida(aereo, 'P')]).toEqual([700, 350]);
    expect([medida(torre, 'L'), medida(torre, 'A')]).toEqual([600, 2100]);
    expect([medida(nicho, 'A'), medida(nicho, 'P')]).toEqual([400, 300]);
    for (const f of [balcao, aereo, torre, nicho]) {
      expect(f!.caixaria).toBeDefined();
      expect(f!.categoria).toBe('marcenaria');
    }
    // Balcão: 4 pés (não 8) e tampo; torre: 3 espaços.
    expect(quantidadeDePes(800, 600, configDePes(balcao!.caixaria!.rodape))).toBe(4);
    expect(balcao!.pecas.some((p) => p.id === 'cx_tampo')).toBe(true);
    expect(torre!.caixaria!.raiz.filhos).toHaveLength(3);
  });

  it('cada chamada devolve uma cópia independente; editar uma não altera a outra', () => {
    const a = modelosDePartida()[0]!;
    const b = modelosDePartida()[0]!;
    expect(dividirVao(a, a.caixaria!.raiz.filhos![0]!.id, 'x', 'proporcional', 0.5)).toBeNull();
    expect(a.pecas.length).toBeGreaterThan(b.pecas.length);
  });
});
