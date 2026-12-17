import { describe, expect, it } from 'vitest';
import { mapaDeArestas, numeroDeVertices, type MalhaControle } from './malhaEditavel.ts';
import { criarCorpoPadrao } from './edicaoCorpos.ts';
import { ehMotivo, inserirLaco } from './malhaEditavelOps.ts';
import { anelDeArestas, faixaDeFaces, lacoDeArestas } from './malhaEditavelSelecao.ts';

function cubo(): MalhaControle {
  const f = criarCorpoPadrao('malhaEditavel', 'c', { movel: true }).forma;
  if (f.tipo !== 'malhaEditavel') throw new Error('forma');
  return { vertices: f.vertices.slice(), faces: f.faces.map((x) => x.slice()) };
}

describe('seleção por laço e anel', () => {
  it('cubo: o anel de uma aresta dá as 4 paralelas; o laço para nos vértices de 3 arestas', () => {
    const m = cubo();
    const e = [...mapaDeArestas(m).keys()][0]!;
    expect(anelDeArestas(m, e)).toHaveLength(4);
    expect(lacoDeArestas(m, e)).toEqual([e]);
  });

  it('cubo: a faixa de faces dá as 4 faces em volta, sem repetir', () => {
    const faixa = faixaDeFaces(cubo(), 0);
    expect(faixa).toHaveLength(4);
    expect(new Set(faixa).size).toBe(4);
  });

  it('depois de inserir um laço, o laço de uma aresta do anel novo fecha as 4 arestas em volta', () => {
    const m = cubo();
    const antes = numeroDeVertices(m);
    const e = [...mapaDeArestas(m).keys()][0]!;
    const r = inserirLaco(m, e, 0.5);
    expect(ehMotivo(r)).toBe(false);
    if (ehMotivo(r)) return;
    expect(numeroDeVertices(r.malha)).toBe(antes + 4);
    const novas = [...mapaDeArestas(r.malha).keys()].filter((k) => k.split('-').every((v) => Number(v) >= antes));
    expect(novas).toHaveLength(4);
    expect(lacoDeArestas(r.malha, novas[0]!).sort()).toEqual(novas.sort());
  });

  it('aresta inexistente: laço vazio', () => {
    expect(lacoDeArestas(cubo(), '90-91')).toEqual([]);
  });
});
