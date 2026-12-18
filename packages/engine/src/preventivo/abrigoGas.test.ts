import { familiaDaBiblioteca, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { abrigosDeGasDoNivel, verificarAbrigoGas } from './abrigoGas.ts';
import { comComponentes, componenteDeTeste, salaIsolada } from './fixturePreventivo.ts';

/* 0.3.0: conferência do afastamento do abrigo de gás a portas, janelas e ralos. Valores literais em mm. */

const ABRIGO = 'fam_inc_abrigo_gas';
const RALO = 'fam_ralo';
const familiaDe = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};
const familias = () => [familiaDe(ABRIGO), familiaDe(RALO)];
const comNotas = (p: Project, notas: Record<string, number>): Project => ({
  ...p,
  notasProjeto: Object.fromEntries(Object.entries(notas).map(([k, valor]) => [k, { valor }])),
});
const codigos = (p: Project): string[] => verificarAbrigoGas(p, 'lv_0').map((a) => a.codigo);

/** Abrigo tipo gas1 (L 500, P 450) com o canto em (x, y). */
const abrigoGas1 = (id: string, x: number, y: number) => ({ ...componenteDeTeste(id, ABRIGO, x, y), typeId: 'gas1' });

describe('abrigo de gás (0.3.0)', () => {
  it('sem abrigo não há aviso', () => {
    expect(verificarAbrigoGas(salaIsolada(10, 8, familias()).project, 'lv_0')).toEqual([]);
  });

  it('abrigo a 500 mm de um ralo: valor 500 contra o limite padrão de 1500; a nota editável resolve', () => {
    const s = salaIsolada(10, 8, familias());
    const p = comComponentes(s, [abrigoGas1('ab', 1, 1), componenteDeTeste('r1', RALO, 2, 1)]);
    expect(abrigosDeGasDoNivel(p, 'lv_0').map((c) => c.id)).toEqual(['ab']);
    expect(verificarAbrigoGas(p, 'lv_0').find((a) => a.codigo === 'abrigo_gas_perto_ralo')).toMatchObject({ elementId: 'ab', valor: 500, limite: 1500 });
    expect(codigos(comNotas(p, { 'incendio.gas.afastamentoRalo': 400 }))).not.toContain('abrigo_gas_perto_ralo');
    expect(codigos(comNotas(p, { 'incendio.gas.afastamentoRalo': 2000 }))).toContain('abrigo_gas_perto_ralo');
  });

  it('ralo longe não gera aviso', () => {
    const s = salaIsolada(10, 8, familias());
    const p = comComponentes(s, [abrigoGas1('ab', 1, 1), componenteDeTeste('r1', RALO, 4, 4)]);
    expect(codigos(p)).not.toContain('abrigo_gas_perto_ralo');
  });

  it('porta a 1092 mm do abrigo: aviso com valor 1092 e limite 1500; afastar resolve', () => {
    const s = salaIsolada(10, 8, familias());
    s.exec({ type: 'addOpening', opening: { id: 'p1', kind: 'door', typeId: 'ot_p90', hostId: 's_0', offset: 1, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    const p = comComponentes(s, [abrigoGas1('ab', 1, 1)]);
    expect(verificarAbrigoGas(p, 'lv_0').find((a) => a.codigo === 'abrigo_gas_perto_porta')).toMatchObject({ elementId: 'ab', valor: 1092, limite: 1500 });

    const s2 = salaIsolada(10, 8, familias());
    s2.exec({ type: 'addOpening', opening: { id: 'p1', kind: 'door', typeId: 'ot_p90', hostId: 's_0', offset: 1, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    const longe = comComponentes(s2, [abrigoGas1('ab', 2, 1)]);
    expect(codigos(longe)).not.toContain('abrigo_gas_perto_porta');
  });

  it('janela a 892 mm do abrigo: aviso com valor 892 e limite 1000; a nota editável resolve', () => {
    const s = salaIsolada(10, 8, familias());
    s.exec({ type: 'addOpening', opening: { id: 'j1', kind: 'window', typeId: 'ot_j120', hostId: 's_0', offset: 1, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    const p = comComponentes(s, [abrigoGas1('ab', 0.8, 1)]);
    expect(verificarAbrigoGas(p, 'lv_0').find((a) => a.codigo === 'abrigo_gas_perto_janela')).toMatchObject({ elementId: 'ab', valor: 892, limite: 1000 });
    expect(codigos(comNotas(p, { 'incendio.gas.afastamentoJanela': 500 }))).not.toContain('abrigo_gas_perto_janela');
  });

  it('não lança em nível inexistente nem em projeto sem ambientes', () => {
    const p = salaIsolada(10, 8, familias()).project;
    expect(() => verificarAbrigoGas(p, 'nao_existe')).not.toThrow();
    expect(verificarAbrigoGas(p, 'nao_existe')).toEqual([]);
  });
});
