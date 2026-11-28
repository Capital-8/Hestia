import { BIBLIOTECA_BASE, DECORACAO_COZINHA_BANHO, createEmptyProject, familiaDaBiblioteca, validarFamilia, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { caixaEnvolvente } from './medidas.ts';
import { malhaDasPecas } from './malha.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Decoração de cozinha e banheiro (ficha W77b): cada família nova valida no validador de família existente, resolve
 * geometria não vazia, cabe na caixa literal de catálogo, não atravessa peças, fica dentro do orçamento de triângulos,
 * usa materiais do catálogo padrão e está registrada no índice da biblioteca.
 *
 * As caixas abaixo são literais (mm → m, calculadas à mão a partir dos parâmetros de catálogo), nunca derivadas do código.
 */

const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);

/** [id, largura, profundidade, altura] do tipo padrão, em metros. */
const CAIXAS: ReadonlyArray<readonly [string, number, number, number]> = [
  ['fam_tabua_cozinha', 0.45, 0.3, 0.025],
  ['fam_fruteira', 0.4, 0.4, 0.16],
  ['fam_porta_temperos', 0.3, 0.12, 0.34],
  ['fam_chaleira', 0.26, 0.17, 0.21],
  ['fam_cafeteira', 0.17, 0.17, 0.28],
  ['fam_pratos_empilhados', 0.28, 0.28, 0.108],
  ['fam_copos', 0.24, 0.12, 0.11],
  ['fam_vaso_erva', 0.14, 0.14, 0.26],
  ['fam_toalha_dobrada', 0.45, 0.3, 0.09],
  ['fam_toalha_pendurada', 0.6, 0.09, 0.7],
  ['fam_tapete_banheiro', 0.6, 0.4, 0.018],
  ['fam_kit_banheiro', 0.34, 0.16, 0.2],
  ['fam_cesto', 0.4, 0.3, 0.3],
];

/** Maior interseção de volume entre duas peças não vazias (m3). */
function piorColisao(pecas: readonly PecaResolvida[]): number {
  const ps = pecas.filter((p) => !p.vazio);
  let pior = 0;
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i]!; const b = ps[j]!;
    const ix = Math.min(a.origem[0] + a.extensao[0], b.origem[0] + b.extensao[0]) - Math.max(a.origem[0], b.origem[0]);
    const iy = Math.min(a.origem[1] + a.extensao[1], b.origem[1] + b.extensao[1]) - Math.max(a.origem[1], b.origem[1]);
    const iz = Math.min(a.origem[2] + a.extensao[2], b.origem[2] + b.extensao[2]) - Math.max(a.origem[2], b.origem[2]);
    if (ix > 1e-9 && iy > 1e-9 && iz > 1e-9) pior = Math.max(pior, ix * iy * iz);
  }
  return pior;
}

describe('decoração de cozinha e banheiro', () => {
  it('13 famílias, ids únicos e todas registradas no índice da biblioteca', () => {
    expect(DECORACAO_COZINHA_BANHO).toHaveLength(13);
    const ids = DECORACAO_COZINHA_BANHO.map((f) => f.id);
    expect(new Set(ids).size).toBe(13);
    for (const f of DECORACAO_COZINHA_BANHO) {
      expect(familiaDaBiblioteca(f.id), f.id).toBe(f);
      expect(BIBLIOTECA_BASE, f.id).toContain(f);
      expect(f.id.startsWith('fam_')).toBe(true);
    }
  });

  it('todas têm caixa literal conferida nesta bateria', () => {
    const conferidas = new Set(CAIXAS.map((c) => c[0]));
    for (const f of DECORACAO_COZINHA_BANHO) expect(conferidas.has(f.id), f.id).toBe(true);
  });

  for (const f of DECORACAO_COZINHA_BANHO) {
    describe(f.id, () => {
      it('valida sem nenhum problema e tem descrição, tipos e tipo padrão', () => {
        expect(validarFamilia(f)).toEqual([]);
        expect((f.descricao ?? '').length).toBeGreaterThan(20);
        expect(f.tipos.length).toBeGreaterThanOrEqual(1);
        expect(f.tipos.some((t) => t.id === f.tipoPadrao)).toBe(true);
      });

      it('resolve sem erro, com peças de tamanho positivo e sem atravessar', () => {
        for (const tipo of f.tipos) {
          const r = resolverFamilia(f, { tipoId: tipo.id, biblioteca });
          expect(r.erros, `${f.id} ${tipo.id}`).toEqual([]);
          expect(r.pecas.length, `${f.id} ${tipo.id}`).toBeGreaterThan(0);
          for (const p of r.pecas) {
            expect(p.extensao.every((e) => e > 0), `${f.id} ${tipo.id} ${p.id}`).toBe(true);
            expect(p.origem[2], `${f.id} ${tipo.id} ${p.id}: abaixo do piso`).toBeGreaterThanOrEqual(-1e-9);
          }
          expect(piorColisao(r.pecas), `${f.id} ${tipo.id}: peças atravessadas`).toBeLessThanOrEqual(1e-9);
        }
      });

      it('cabe na caixa nominal literal do tipo padrão (± 1 mm)', () => {
        const caixa = CAIXAS.find((c) => c[0] === f.id)!;
        const [, l, p, a] = caixa;
        const c = caixaEnvolvente(resolverFamilia(f, { biblioteca }).pecas)!;
        expect(c.min[0]).toBeCloseTo(0, 3);
        expect(c.min[1]).toBeCloseTo(0, 3);
        expect(c.min[2]).toBeCloseTo(0, 3);
        expect(c.max[0]).toBeCloseTo(l, 3);
        expect(c.max[1]).toBeCloseTo(p, 3);
        expect(c.max[2]).toBeCloseTo(a, 3);
      });

      it('é leve: no máximo 700 triângulos por item', () => {
        const r = resolverFamilia(f, { biblioteca });
        expect(malhaDasPecas(r.pecas).solidas.indices.length / 3, f.id).toBeLessThanOrEqual(700);
      });

      it('usa só ids de material existentes no catálogo do projeto', () => {
        const materiais = new Set(Object.keys(createEmptyProject().materials));
        // Vidro incolor é um material visual do resolver de componentes, não uma entrada do catálogo do projeto.
        materiais.add('mat_vidro_incolor');
        const parametros = new Set(f.parametros.map((q) => q.id));
        const ids = new Set<string>();
        for (const q of f.parametros) if (q.tipo === 'material') ids.add(String(q.padrao));
        for (const p of f.pecas) if (p.material !== undefined && !parametros.has(p.material)) ids.add(p.material);
        for (const id of ids) expect(materiais.has(id), `${f.id}: material ${id}`).toBe(true);
      });

      it('os extremos de cada parâmetro flexionável resolvem limpos', () => {
        for (const q of f.parametros.filter((x) => x.formula === undefined)) {
          const valores: Valor[] = q.min !== undefined && q.max !== undefined ? [q.min, q.max] : [];
          for (const v of valores) {
            const r = resolverFamilia(f, { tipoId: f.tipoPadrao, valores: { [q.id]: v }, biblioteca });
            expect(r.erros, `${f.id} ${q.id}=${String(v)}`).toEqual([]);
            expect(r.pecas.length).toBeGreaterThan(0);
            expect(piorColisao(r.pecas), `${f.id} ${q.id}=${String(v)}`).toBeLessThanOrEqual(1e-9);
          }
        }
      });
    });
  }
});
