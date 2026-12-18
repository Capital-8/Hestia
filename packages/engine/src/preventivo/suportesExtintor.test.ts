import { familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { comComponentes, componenteDeTeste, salaIsolada } from './fixturePreventivo.ts';
import { suportesDeExtintorDoNivel, verificarSuportesExtintor } from './suportesExtintor.ts';

/* 0.3.0: conferência da altura de instalação do extintor apoiado no suporte. Valores literais em mm. */

const SUP = 'fam_inc_suporte_extintor';
const familiaSuporte = (): Familia => {
  const f = familiaDaBiblioteca(SUP);
  if (!f) throw new Error('família do suporte de extintor ausente');
  return structuredClone(f);
};
const comNotas = (p: Project, notas: Record<string, number>): Project => ({
  ...p,
  notasProjeto: Object.fromEntries(Object.entries(notas).map(([k, valor]) => [k, { valor }])),
});
const suporte = (id: string, x: number, y: number, tipo: 'parede' | 'piso' = 'parede', values?: Component['values']) => ({
  ...componenteDeTeste(id, SUP, x, y, values),
  typeId: tipo,
});

describe('suporte de extintor (0.3.0)', () => {
  it('altura padrão 1000 mm fica dentro do mínimo 1000 e do máximo 1600: sem aviso', () => {
    const p = comComponentes(salaIsolada(6, 6, [familiaSuporte()]), [suporte('s1', 2, 2)]);
    expect(suportesDeExtintorDoNivel(p, 'lv_0').map((c) => c.id)).toEqual(['s1']);
    expect(verificarSuportesExtintor(p, 'lv_0')).toEqual([]);
  });

  it('hInst 900 fica abaixo do mínimo 1000: aviso com valor 900 e limite 1000', () => {
    const p = comComponentes(salaIsolada(6, 6, [familiaSuporte()]), [suporte('s1', 2, 2, 'parede', { hInst: 900 })]);
    const a = verificarSuportesExtintor(p, 'lv_0').find((x) => x.codigo === 'suporte_extintor_abaixo_do_minimo');
    expect(a).toMatchObject({ elementId: 's1', valor: 900, limite: 1000 });
    expect(verificarSuportesExtintor(p, 'lv_0').some((x) => x.codigo === 'suporte_extintor_acima_do_maximo')).toBe(false);
  });

  it('hInst 1700 fica acima do máximo 1600: aviso com valor 1700 e limite 1600', () => {
    const p = comComponentes(salaIsolada(6, 6, [familiaSuporte()]), [suporte('s1', 2, 2, 'piso', { hInst: 1700 })]);
    const a = verificarSuportesExtintor(p, 'lv_0').find((x) => x.codigo === 'suporte_extintor_acima_do_maximo');
    expect(a).toMatchObject({ elementId: 's1', valor: 1700, limite: 1600 });
    expect(verificarSuportesExtintor(p, 'lv_0').some((x) => x.codigo === 'suporte_extintor_abaixo_do_minimo')).toBe(false);
  });

  it('os limites vêm das notas editáveis: 900 passa com mínimo 800 e 1700 passa com máximo 1800', () => {
    const baixo = comComponentes(salaIsolada(6, 6, [familiaSuporte()]), [suporte('s1', 2, 2, 'parede', { hInst: 900 })]);
    expect(verificarSuportesExtintor(comNotas(baixo, { 'incendio.suporteExtintor.alturaMin': 800 }), 'lv_0')).toEqual([]);
    const alto = comComponentes(salaIsolada(6, 6, [familiaSuporte()]), [suporte('s1', 2, 2, 'parede', { hInst: 1700 })]);
    expect(verificarSuportesExtintor(comNotas(alto, { 'incendio.suporteExtintor.alturaMax': 1800 }), 'lv_0')).toEqual([]);
  });

  it('não lança em nível inexistente', () => {
    const p = salaIsolada(6, 6, [familiaSuporte()]).project;
    expect(() => verificarSuportesExtintor(p, 'nao_existe')).not.toThrow();
    expect(verificarSuportesExtintor(p, 'nao_existe')).toEqual([]);
  });
});
