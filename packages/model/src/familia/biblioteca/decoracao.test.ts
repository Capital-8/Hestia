import { describe, expect, it } from 'vitest';
import { DEFAULT_MATERIALS } from '../../defaults.ts';
import type { Familia } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { DECORACAO } from './decoracao.ts';
import { BIBLIOTECA_BASE, familiaDaBiblioteca, IDS_OBRIGATORIOS } from './index.ts';

/*
 * Decoração da Biblioteca (ficha W77a): as sete famílias novas entram no índice, validam no esquema existente e usam só
 * material do catálogo padrão do projeto (nada de chapa de marcenaria, nada de malha importada).
 */

const ESPERADAS = ['fam_planta_vaso', 'fam_quadro', 'fam_tapete', 'fam_almofadas', 'fam_manta', 'fam_livros', 'fam_cortina'] as const;

/** Hospedagem coerente com o apoio: piso para o que fica sobre móvel, parede para o que pende. */
const HOSPEDAGEM: Readonly<Record<string, Familia['hospedagem']>> = {
  fam_planta_vaso: 'nivel',
  fam_quadro: 'parede',
  fam_tapete: 'nivel',
  fam_almofadas: 'nivel',
  fam_manta: 'nivel',
  fam_livros: 'nivel',
  fam_cortina: 'parede',
};

describe('decoração: registro na biblioteca', () => {
  it('as sete famílias estão em DECORACAO, no índice e com ids obrigatórios', () => {
    expect(DECORACAO.map((f) => f.id)).toEqual([...ESPERADAS]);
    expect([...IDS_OBRIGATORIOS.decoracao]).toEqual([...ESPERADAS]);
    for (const familia of DECORACAO) {
      expect(familiaDaBiblioteca(familia.id), familia.id).toBe(familia);
      expect(BIBLIOTECA_BASE).toContain(familia);
      expect(familia.categoria, familia.id).toBe('decoracao');
      expect(familia.hospedagem, familia.id).toBe(HOSPEDAGEM[familia.id]);
      expect(familia.unidade, familia.id).toBe('mm');
    }
  });

  it('os ids das famílias novas não repetem os da biblioteca base', () => {
    const ids = BIBLIOTECA_BASE.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('decoração: validação no esquema existente', () => {
  for (const familia of DECORACAO) {
    describe(familia.id, () => {
      it('valida sem nenhum problema, tem descrição longa, tipos e tipo padrão', () => {
        expect(validarFamilia(familia)).toEqual([]);
        expect((familia.descricao ?? '').length).toBeGreaterThan(20);
        expect(familia.tipos.length).toBeGreaterThanOrEqual(3);
        expect(familia.tipos.some((t) => t.id === familia.tipoPadrao)).toBe(true);
      });

      it('não tem chapa, fita nem ferragem de marcenaria: é objeto de uso, não caixaria', () => {
        expect(familia.parametros.filter((p) => p.tipo === 'chapa')).toHaveLength(0);
        for (const peca of familia.pecas) expect(peca.fita, `${familia.id}/${peca.id}`).toBeUndefined();
        expect(familia.ferragens).toEqual([]);
        expect(familia.aninhados).toEqual([]);
      });

      it('todo material de peça é parâmetro de material ou id do catálogo padrão', () => {
        const idsDoCatalogo = new Set(DEFAULT_MATERIALS.map((m) => m.id));
        const parametrosMaterial = new Set(familia.parametros.filter((p) => p.tipo === 'material').map((p) => p.id));
        expect(parametrosMaterial.size).toBeGreaterThan(0);
        for (const p of familia.parametros.filter((q) => q.tipo === 'material')) {
          expect(idsDoCatalogo.has(String(p.padrao)), `${familia.id}/${p.id}: ${String(p.padrao)}`).toBe(true);
        }
        for (const peca of familia.pecas) {
          if (peca.material === undefined) continue;
          expect(parametrosMaterial.has(peca.material) || idsDoCatalogo.has(peca.material), `${familia.id}/${peca.id}: ${peca.material}`).toBe(true);
        }
      });

      it('geometria leve: no máximo 40 peças e no máximo 6 materiais', () => {
        expect(familia.pecas.length).toBeLessThanOrEqual(40);
        expect(familia.parametros.filter((p) => p.tipo === 'material').length).toBeLessThanOrEqual(6);
      });
    });
  }
});
