import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Entrada de energia e medição no motor (ficha elet-medicao): cada família nova e as duas famílias existentes
 * (medidor e quadro geral) resolvem sem erro, têm poucos corpos (com repetição) e a caixa de malha fica dentro de ±5%
 * das medidas típicas escolhidas. Medidas em mm, literais de teste.
 */

function bboxMm(corpos: NonNullable<ReturnType<typeof resolverFamilia>['corpos']>): { min: [number, number, number]; max: [number, number, number] } {
  const m = malhaDosCorpos(corpos, { semCortes: true }).solidas;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, m.positions[i + k]! * 1000);
      max[k] = Math.max(max[k]!, m.positions[i + k]! * 1000);
    }
  }
  return { min, max };
}

const f = (id: string): Familia => {
  const fam = familiaDaBiblioteca(id);
  if (!fam) throw new Error(`família ausente: ${id}`);
  return fam;
};

const CASOS: ReadonlyArray<readonly [string, string, { L: number; A: number; P: number }]> = [
  ['fam_caixa_medicao', 'mono', { L: 420, A: 260, P: 140 }],
  ['fam_disjuntor_entrada', 'bi', { L: 36, A: 83, P: 70 }],
  ['fam_caixa_inspecao_aterramento', 'padrao', { L: 300, A: 300, P: 120 }],
  ['fam_haste_aterramento', 'padrao', { L: 24, A: 2400, P: 24 }],
  ['fam_eletroduto_entrada_pontalete', 'padrao', { L: 40, A: 1500, P: 40 }],
  ['fam_eletroduto_entrada_ponteira', 'padrao', { L: 40, A: 120, P: 40 }],
  ['fam_caixa_passagem_entrada', 'cp150', { L: 150, A: 150, P: 60 }],
  ['fam_medidor', 'dn20', { L: 165, A: 230, P: 80 }],
  ['fam_quadro_geral', 'dn20', { L: 600, A: 800, P: 160 }],
];

describe('entrada de energia e medição no motor: malha, corpos e medidas ±5%', () => {
  for (const [id, tipo, ref] of CASOS) {
    it(`${id}/${tipo}: resolve sem erro, malha estanque e caixa dentro de ±5%`, () => {
      const r = resolverFamilia(f(id), { tipoId: tipo });
      expect(r.erros).toEqual([]);
      const corpos = r.corpos ?? [];
      expect(corpos.length).toBeGreaterThan(0);
      expect(corpos.length).toBeLessThanOrEqual(25);
      const m = malhaDosCorpos(corpos, { semCortes: true });
      expect(m.erros).toEqual([]);
      expect(m.solidas.indices.length).toBeGreaterThan(0);
      const b = bboxMm(corpos);
      const dims = { L: b.max[0] - b.min[0], A: b.max[2] - b.min[2], P: b.max[1] - b.min[1] };
      for (const k of ['L', 'A', 'P'] as const) {
        expect(Math.abs(dims[k] - ref[k]) / ref[k], `${id}/${tipo} ${k}: ${dims[k]} vs ${ref[k]}`).toBeLessThanOrEqual(0.05);
      }
    });
  }

  it('caixa de medição sobrepor e embutir: base em hInst, face frontal em −P (sobrepor) ou 0 (embutir)', () => {
    const sob = resolverFamilia(f('fam_caixa_medicao'), { tipoId: 'mono' });
    expect(sob.erros).toEqual([]);
    const bSob = bboxMm(sob.corpos ?? []);
    expect(bSob.min[1]).toBeCloseTo(-140, 3);
    expect(bSob.max[1]).toBeCloseTo(0, 3);
    expect(bSob.min[2]).toBeCloseTo(1100, 3);

    const emb = resolverFamilia(f('fam_caixa_medicao'), { tipoId: 'mono', valores: { montagem: 'embutir' } });
    expect(emb.erros).toEqual([]);
    const bEmb = bboxMm(emb.corpos ?? []);
    expect(bEmb.min[1]).toBeCloseTo(0, 3);
    expect(bEmb.max[1]).toBeCloseTo(140, 3);
    expect(bEmb.min[2]).toBeCloseTo(1100, 3);
  });

  it('QGBT: quantidade editável de disjuntores gerais gera um corpo por disjuntor', () => {
    const r = resolverFamilia(f('fam_quadro_geral'), { tipoId: 'dn20', valores: { qtdDisjuntores: 3 } });
    expect(r.erros).toEqual([]);
    expect((r.corpos ?? []).filter((c) => c.id === 'disjuntorGeral')).toHaveLength(3);
    expect((r.corpos ?? []).filter((c) => c.id === 'alavancaDisjuntor')).toHaveLength(3);
    expect((r.corpos ?? []).some((c) => c.id === 'barramentoFase')).toBe(true);
    expect((r.corpos ?? []).some((c) => c.id === 'nocauteTopo')).toBe(true);
  });

  it('medidor eletrônico: corpo cinza claro, LCD opaco, bornes e selo com os materiais da biblioteca', () => {
    const r = resolverFamilia(f('fam_medidor'), { tipoId: 'dn20' });
    expect(r.erros).toEqual([]);
    const porId = (id: string) => (r.corpos ?? []).find((c) => c.id === id);
    expect(porId('corpo')?.material).toBe('mat_cinza_medidor');
    expect(porId('lcd')?.material).toBe('mat_lcd');
    expect(porId('baseBornes')?.material).toBe('mat_preto');
    expect(porId('bornes')?.material).toBe('mat_latao');
    expect((r.corpos ?? []).filter((c) => c.id === 'bornes')).toHaveLength(4);
    expect(porId('selo')?.material).toBe('mat_cromado');
  });

  it('haste de aterramento vertical: 2,4 m de comprimento e base no piso', () => {
    const r = resolverFamilia(f('fam_haste_aterramento'), { tipoId: 'padrao' });
    expect(r.erros).toEqual([]);
    const b = bboxMm(r.corpos ?? []);
    expect(b.min[2]).toBeCloseTo(0, 3);
    expect(b.max[2]).toBeCloseTo(2400, 3);
  });

  it('curva de entrada: varredura única com ponta A na origem e ponta B em (Rc, 0, Rc)', () => {
    const r = resolverFamilia(f('fam_eletroduto_entrada_curva'), { tipoId: 'padrao' });
    expect(r.erros).toEqual([]);
    expect(r.corpos ?? []).toHaveLength(1);
    const c = r.corpos![0]!;
    expect(c.forma.tipo).toBe('varredura');
    const lA = (r.ligacoes ?? []).find((l) => l.id === 'a')!;
    const lB = (r.ligacoes ?? []).find((l) => l.id === 'b')!;
    expect(lA.posicao[2]).toBeCloseTo(0, 6);
    expect(lB.posicao[0]).toBeCloseTo(0.15, 6);
    expect(lB.posicao[2]).toBeCloseTo(0.15, 6);
  });
});
