import { familiaDaBiblioteca, GERADORES_MOVEIS, type Familia, type Parametro, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { caixaEnvolvente } from './medidas.ts';
import { volumeDaMalha } from './malha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Resolução dos geradores paramétricos de móveis (0.2.9): cada tipo e cada opção resolve limpa, com peças e corpos
 * dentro da caixa nominal. Referências literais em metros; nada é calculado pelo código testado.
 */

const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);

function extremos(p: Parametro): Valor[] {
  if (p.tipo === 'enum' || p.tipo === 'chapa') return (p.opcoes ?? []).map((o) => o.valor);
  if (p.tipo === 'booleano') return [true, false];
  if (p.tipo === 'inteiro' && p.min !== undefined && p.max !== undefined) return [p.min, p.max];
  return [];
}

describe('geradores paramétricos: resolução', () => {
  for (const f of GERADORES_MOVEIS) {
    it(`${f.id}: cada tipo resolve sem erro, com peças e corpos`, () => {
      for (const t of f.tipos) {
        const r = resolverFamilia(f, { tipoId: t.id, biblioteca });
        expect(r.erros, `${f.id}/${t.id}`).toEqual([]);
        expect(r.pecas.length, `${f.id}/${t.id}: sem peças`).toBeGreaterThan(0);
        expect(r.corpos?.length ?? 0, `${f.id}/${t.id}: sem corpos`).toBeGreaterThan(0);
        for (const p of r.pecas) {
          expect([...p.origem, ...p.extensao].every(Number.isFinite), `${f.id}/${t.id}/${p.id}`).toBe(true);
          expect(p.origem[2], `${f.id}/${t.id}/${p.id}: abaixo do piso`).toBeGreaterThanOrEqual(-1e-6);
        }
      }
    });

    it(`${f.id}: cada opção de enum/booleano/inteiro resolve sem erro`, () => {
      for (const p of f.parametros.filter((q) => q.formula === undefined)) {
        for (const v of extremos(p)) {
          const r = resolverFamilia(f, { tipoId: f.tipoPadrao, valores: { [p.id]: v }, biblioteca });
          expect(r.erros, `${f.id}: ${p.id}=${String(v)}`).toEqual([]);
          expect(r.pecas.length, `${f.id}: ${p.id}=${String(v)}`).toBeGreaterThan(0);
        }
      }
    });

    it(`${f.id}: a malha dos corpos fecha e tem volume positivo`, () => {
      for (const t of f.tipos) {
        const r = resolverFamilia(f, { tipoId: t.id, biblioteca });
        const malhas = malhaDosCorpos(r.corpos ?? []);
        expect(malhas.erros, `${f.id}/${t.id}`).toEqual([]);
        expect(volumeDaMalha(malhas.solidas), `${f.id}/${t.id}`).toBeGreaterThan(0);
      }
    });

    it(`${f.id}: a resolução é determinística`, () => {
      expect(resolverFamilia(f, { biblioteca })).toEqual(resolverFamilia(f, { biblioteca }));
    });
  }

  const CAIXAS: ReadonlyArray<readonly [string, string | undefined, number, number, number]> = [
    ['fam_gerador_sofa', 'sofa3', 2.0, 0.9, 0.85],
    ['fam_gerador_poltrona', 'poltrona_padrao', 0.8, 0.85, 0.85],
    ['fam_gerador_cama', 'casal', 1.38, 1.94, 1.0],
    ['fam_gerador_colchao', 'colchao_casal', 1.38, 1.88, 0.25],
    ['fam_gerador_travesseiro', 'travesseiro_50x30', 0.5, 0.3, 0.12],
    ['fam_gerador_cadeira', 'cadeira_jantar', 0.45, 0.46, 0.9],
    ['fam_gerador_banqueta', 'banqueta_balcao', 0.38, 0.38, 0.65],
    ['fam_gerador_mesa', 'mesa_jantar', 1.6, 0.9, 0.75],
  ];

  for (const [id, tipo, l, p, a] of CAIXAS) {
    it(`${id} (${tipo}): caixa nominal ${l} × ${p} × ${a} m`, () => {
      const f = familiaDaBiblioteca(id)!;
      const r = resolverFamilia(f, { tipoId: tipo, biblioteca });
      expect(r.erros).toEqual([]);
      const c = caixaEnvolvente(r.pecas)!;
      expect(c.min[0]).toBeCloseTo(0, 3);
      expect(c.min[1]).toBeCloseTo(0, 3);
      expect(c.min[2]).toBeCloseTo(0, 3);
      expect(c.max[0]).toBeCloseTo(l, 3);
      expect(c.max[1]).toBeCloseTo(p, 3);
      expect(c.max[2]).toBeCloseTo(a, 3);
    });
  }
});
