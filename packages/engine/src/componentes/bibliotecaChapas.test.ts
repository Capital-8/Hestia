import { BIBLIOTECA_BASE, CATALOGO_PADRAO, chapaPorId, materialSaiDeChapa, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverFamilia } from './resolver.ts';

/*
 * Chapa de produção das portas, frentes de gaveta e fundos dos móveis da biblioteca. Eletrodoméstico, louça e churrasqueira
 * são comprados prontos ou de outro ofício e ficam fora. Tampo também: o padrão dele é desenhado como pedra.
 */

const PAPEIS = new Set(['porta', 'frente_gaveta', 'fundo']);
const MOVEIS = BIBLIOTECA_BASE.filter((f) => (f.categoria === 'marcenaria' || f.categoria === 'mobiliario') && f.pecas.some((p) => PAPEIS.has(p.papel)));
/** O fundo de mesa do home office usa `mat_tampo` (aparência de pedra), mas é painel de 18 mm com fita. */
const MADEIRA_APESAR_DA_COR = new Set(['fam_home_office/fundoBancada']);
const ehDeChapa = (f: Familia, id: string, material: string | null): boolean =>
  MADEIRA_APESAR_DA_COR.has(`${f.id}/${id}`) || material === null || materialSaiDeChapa(material);

describe('biblioteca: chapa de portas, frentes e fundos', () => {
  it('encontra os móveis com essas peças', () => {
    expect(MOVEIS.length).toBeGreaterThan(30);
  });

  it.each(MOVEIS.map((f) => [f.id, f] as const))('%s: chapa com a espessura da peça em todos os tipos; vidro fica sem chapa', (_id, f) => {
    for (const tipoId of f.tipos.map((t) => t.id)) {
      for (const p of resolverFamilia(f, { tipoId }).pecas) {
        if (!PAPEIS.has(p.papel)) continue;
        const onde = `${f.id} ${tipoId}: ${p.nome}`;
        if (!ehDeChapa(f, p.id, p.material)) {
          expect(p.chapa, onde).toBeNull();
          continue;
        }
        const chapa = p.chapa === null ? undefined : chapaPorId(CATALOGO_PADRAO, p.chapa);
        expect(chapa?.espessura, onde).toBeCloseTo(p.espessura * 1000, 6);
      }
    }
  });
});
