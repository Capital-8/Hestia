import { describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca } from '@hestia/model';
import { arestasPorAngulo } from './arestasRapidas3d.ts';
import { buildComponentSolids } from './componentSolids.ts';
import { arestasDosLotes, juntarLotes } from './lotesMalha3d.ts';

/* Superfície curva não gera aresta ao comprido: o eletroduto fino (8 lados) sai só com as arestas das pontas. */
function tubo(familia: string, dn: number): { triangulos: number; aoComprido: number; naPonta: number } {
  const p = createEmptyProject('tubo-fino');
  const f = structuredClone(familiaDaBiblioteca(familia)!);
  p.componentFamilies = { [f.id]: f };
  p.elements.t = trechoDeTubo([0, 0, 0.5], [1, 0, 0.5], f, dn, { id: 't', levelId: p.levels[0]!.id })!;
  const lotes = juntarLotes(buildComponentSolids(p, p.levels[0]!.id));
  const pos = arestasDosLotes(lotes, 28)!.getAttribute('position').array;
  let aoComprido = 0;
  let naPonta = 0;
  for (let i = 0; i < pos.length; i += 6) {
    if (Math.hypot(pos[i + 3]! - pos[i]!, pos[i + 4]! - pos[i + 1]!, pos[i + 5]! - pos[i + 2]!) > 0.5) aoComprido++;
    else naPonta++;
  }
  console.log('ARESTAS', familia, dn, 'ao comprido', aoComprido, 'nas pontas', naPonta);
  const triangulos = lotes.reduce((s, l) => s + l.indices.length / 3, 0);
  return { triangulos, aoComprido, naPonta };
}

describe('arestas do tubo fino', () => {
  // Gás DN 16 é o menor tubo da biblioteca; no eletroduto o menor é o DN 20 (8 lados, 64 triângulos).
  it.each([['fam_tubo_gas', 16], ['fam_eletrica_tubo_corte', 20], ['fam_eletrica_tubo_corte', 25]])('%s DN %i: nenhuma linha ao comprido, pontas mantidas', (familia, dn) => {
    const r = tubo(familia, dn);
    expect(r.aoComprido).toBe(0);
    expect(r.naPonta).toBeGreaterThan(0);
  });

  it('a correção não muda a malha: eletroduto DN 20 com 64 triângulos e DN 25 com 256', () => {
    expect(tubo('fam_eletrica_tubo_corte', 20).triangulos).toBe(64);
    expect(tubo('fam_eletrica_tubo_corte', 25).triangulos).toBe(256);
  });

  it('prisma facetado (normais por face) e quina acima de 46° continuam com aresta', () => {
    // Duas faces a 45°: com normais próprias de cada face a aresta fica; com a mesma normal nos vértices, some.
    const c = Math.SQRT1_2;
    const pos = [0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, -c, c];
    const facetado = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, c, c, 0, c, c, 0, c, c];
    const liso = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, c, c];
    const quantas = (n: number[]) => arestasPorAngulo(pos, null, 28, n).length / 6;
    expect(quantas(facetado)).toBe(5);
    expect(quantas(liso)).toBe(4);
  });
});
