import { describe, expect, it } from 'vitest';
import {
  caixaControle,
  definirMaterialFaces,
  extrudarFaces,
  mapaDeArestas,
  numeroDeVertices,
  problemaDaMalha,
  subdividir,
  triangulosDaMalha,
  type MalhaControle,
} from './malhaEditavel.ts';
import {
  apagarFaces,
  dissolverVertices,
  ehMotivo,
  inserirLaco,
  insetFaces,
  mesclarVertices,
  type ResultadoOp,
} from './malhaEditavelOps.ts';
import { chanfrarArestas } from './malhaEditavelChanfro.ts';
import { moverComSimetria, paresDeSimetria, selecaoComSimetria } from './malhaEditavelSimetria.ts';

const ESC: [number, number, number] = [400, 400, 400];

function ok(r: ResultadoOp): MalhaControle {
  if (ehMotivo(r)) throw new Error(r);
  return r.malha;
}

function volume(m: MalhaControle, esc = ESC): number {
  const t = triangulosDaMalha(m, esc);
  let v = 0;
  const p = t.positions;
  for (let i = 0; i < t.indices.length; i += 3) {
    const a = t.indices[i]! * 3;
    const b = t.indices[i + 1]! * 3;
    const c = t.indices[i + 2]! * 3;
    v += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6;
  }
  return v;
}

/** Fechada de verdade: cada aresta com exatamente duas faces e V − E + F = 2 contando só vértices usados. */
function fechadaEuler2(m: MalhaControle): boolean {
  const usados = new Set(m.faces.flat());
  const arestas = mapaDeArestas(m);
  return [...arestas.values()].every((a) => a.faces.length === 2) && usados.size - arestas.size + m.faces.length === 2;
}

const CUBO = 400 ** 3;

describe('apagar e inset', () => {
  it('apagar uma face abre a malha; não apaga todas', () => {
    const m = ok(apagarFaces(caixaControle(), [1]));
    expect(m.faces).toHaveLength(5);
    expect([...mapaDeArestas(m).values()].filter((a) => a.faces.length === 1)).toHaveLength(4);
    expect(ehMotivo(apagarFaces(caixaControle(), [0, 1, 2, 3, 4, 5]))).toBe(true);
    expect(ehMotivo(apagarFaces(caixaControle(), []))).toBe(true);
  });

  it('inset de uma face: +4 faces, volume igual, fechada e o rebaixo depois afunda', () => {
    const m = ok(insetFaces(caixaControle(), [1], 50, ESC));
    expect(m.faces).toHaveLength(10);
    expect(fechadaEuler2(m)).toBe(true);
    expect(volume(m)).toBeCloseTo(CUBO, 3);
    const poco = extrudarFaces(m, [1], -100, ESC)!.malha;
    expect(fechadaEuler2(poco)).toBe(true);
    expect(volume(poco) / CUBO).toBeCloseTo(1 - (300 * 300 * 100) / CUBO, 6);
  });
});

describe('laço de aresta', () => {
  it('corta os 4 quadriláteros em volta: 10 faces, 4 vértices novos, mesmo volume', () => {
    const m = ok(inserirLaco(caixaControle(), '0-1'));
    expect(m.faces).toHaveLength(10);
    expect(numeroDeVertices(m)).toBe(12);
    expect(fechadaEuler2(m)).toBe(true);
    expect(volume(m)).toBeCloseTo(CUBO, 3);
    // o laço está no meio da aresta 0-1 (x = 0,5)
    expect(m.vertices[8 * 3]).toBeCloseTo(0.5, 12);
  });

  it('dois laços cruzando dão um cubo 3×3 por face; o do meio permite puxar o centro', () => {
    let m = ok(inserirLaco(caixaControle(), '0-1'));
    m = ok(inserirLaco(m, [...mapaDeArestas(m).keys()].find((k) => k === '0-3')!));
    expect(fechadaEuler2(m)).toBe(true);
    expect(m.faces.length).toBeGreaterThan(10);
  });

  it('o laço para num triângulo e recebe o vértice novo na aresta', () => {
    const base = ok(insetFaces(caixaControle(), [1], 50, ESC));
    const triangulada = { ...base, faces: base.faces.flatMap((f) => (f.length === 4 && f.every((v) => v >= 8) ? [[f[0]!, f[1]!, f[2]!], [f[0]!, f[2]!, f[3]!]] : [f])) };
    expect(problemaDaMalha(triangulada)).toBeNull();
    const m = ok(inserirLaco(triangulada, '0-1'));
    expect(fechadaEuler2(m)).toBe(true);
  });

  it('aresta inexistente é recusada', () => {
    expect(ehMotivo(inserirLaco(caixaControle(), '0-7'))).toBe(true);
  });
});

describe('chanfro', () => {
  it('uma aresta: tira o prisma triangular (w²/2 × comprimento) e fecha a malha', () => {
    const m = ok(chanfrarArestas(caixaControle(), ['0-1'], 40, 1, ESC));
    expect(fechadaEuler2(m)).toBe(true);
    expect(volume(m)).toBeCloseTo(CUBO - (40 * 40 * 400) / 2, 0);
  });

  it('as 4 arestas do topo (anel): fechada, volume menor e as 4 pontas com tampa quando preciso', () => {
    const m = ok(chanfrarArestas(caixaControle(), ['4-5', '5-6', '6-7', '4-7'], 30, 1, ESC));
    expect(fechadaEuler2(m)).toBe(true);
    expect(volume(m)).toBeLessThan(CUBO);
    expect(volume(m)).toBeGreaterThan(CUBO * 0.9);
  });

  it('as 12 arestas com 3 segmentos: fechada, com tampas nos 8 cantos, e o canto arredonda (volume entre o chanfro reto e o cubo)', () => {
    const todas = [...mapaDeArestas(caixaControle()).keys()];
    const reto = ok(chanfrarArestas(caixaControle(), todas, 40, 1, ESC));
    const redondo = ok(chanfrarArestas(caixaControle(), todas, 40, 3, ESC));
    expect(fechadaEuler2(reto)).toBe(true);
    expect(fechadaEuler2(redondo)).toBe(true);
    expect(volume(redondo)).toBeLessThan(CUBO);
    expect(volume(redondo)).toBeGreaterThan(volume(reto));
    expect(problemaDaMalha(redondo)).toBeNull();
  });

  it('largura grande demais é limitada; malha aberta e aresta ruim são recusadas', () => {
    const m = ok(chanfrarArestas(caixaControle(), ['0-1'], 9999, 1, ESC));
    expect(fechadaEuler2(m)).toBe(true);
    const aberta = ok(apagarFaces(caixaControle(), [1]));
    expect(ehMotivo(chanfrarArestas(aberta, ['4-5'], 10, 1, ESC))).toBe(true);
    expect(ehMotivo(chanfrarArestas(caixaControle(), ['0-7'], 10, 1, ESC))).toBe(true);
    expect(ehMotivo(chanfrarArestas(caixaControle(), ['0-1'], 0, 1, ESC))).toBe(true);
  });
});

describe('mesclar e dissolver', () => {
  it('mesclar dois vértices vizinhos colapsa as duas faces da aresta em triângulos', () => {
    const m = ok(mesclarVertices(caixaControle(), [0, 1]));
    expect(m.faces).toHaveLength(6);
    expect(m.faces.filter((f) => f.length === 3)).toHaveLength(2);
    expect(m.vertices[0]).toBeCloseTo(0.5, 12);
    expect(ehMotivo(mesclarVertices(caixaControle(), [0]))).toBe(true);
  });

  it('dissolver o canto (valência 3) junta 3 faces num hexágono', () => {
    const m = ok(dissolverVertices(caixaControle(), [0]));
    expect(m.faces).toHaveLength(4);
    expect(m.faces.some((f) => f.length === 6)).toBe(true);
    expect(m.faces.flat()).not.toContain(0);
    expect(problemaDaMalha(m)).toBeNull();
  });

  it('dissolver o vértice do meio de um laço devolve a face original', () => {
    const cortada = ok(inserirLaco(caixaControle(), '0-1'));
    const m = ok(dissolverVertices(cortada, [8]));
    expect(m.faces.flat()).not.toContain(8);
    expect(problemaDaMalha(m)).toBeNull();
  });

  it('vértice na borda não dissolve', () => {
    const aberta = ok(apagarFaces(caixaControle(), [1]));
    expect(ehMotivo(dissolverVertices(aberta, [4]))).toBe(true);
  });
});

describe('simetria', () => {
  it('o cubo tem par para todo vértice e o par de um vértice no lado x=1 está em x=0', () => {
    const p = paresDeSimetria(caixaControle(), 'x');
    expect(p.size).toBe(8);
    expect(p.get(6)).toBe(7);
    expect(p.get(0)).toBe(1);
  });

  it('mover um vértice move o espelhado ao contrário no eixo e igual nos outros', () => {
    const m = moverComSimetria(caixaControle(), [6], [0.1, 0.2, 0.3], 'x');
    expect(m.vertices.slice(18, 21)).toEqual([1.1, 1.2, 1.3].map((v, i) => (i === 0 ? 1.1 : v)).map((v) => v));
    expect(m.vertices[21]).toBeCloseTo(-0.1, 12);
    expect(m.vertices[22]).toBeCloseTo(1.2, 12);
    expect(m.vertices[23]).toBeCloseTo(1.3, 12);
    // sem simetria o outro não se mexe
    expect(moverComSimetria(caixaControle(), [6], [0.1, 0, 0], null).vertices.slice(21, 24)).toEqual([0, 1, 1]);
  });

  it('vértice no plano só anda dentro do plano', () => {
    const base = ok(inserirLaco(caixaControle(), '0-1'));
    const meio = 8; // x = 0,5, no plano de simetria x
    const m = moverComSimetria(base, [meio], [0.2, 0.1, 0], 'x');
    expect(m.vertices[meio * 3]).toBeCloseTo(0.5, 12);
    expect(m.vertices[meio * 3 + 1]).toBeCloseTo(base.vertices[meio * 3 + 1]! + 0.1, 12);
  });

  it('seleção de face ganha a face espelhada e extrudar as duas mantém a malha simétrica e fechada', () => {
    const sel = selecaoComSimetria(caixaControle(), { modo: 'face', ids: ['3'] }, 'x');
    expect(sel.ids.sort()).toEqual(['3', '5']);
    const r = extrudarFaces(caixaControle(), sel.ids.map(Number), 80, ESC)!;
    expect(fechadaEuler2(r.malha)).toBe(true);
    expect(volume(r.malha)).toBeCloseTo(CUBO + 2 * 400 * 400 * 80, 0);
    expect(paresDeSimetria(r.malha, 'x').size).toBe(numeroDeVertices(r.malha));
    expect(selecaoComSimetria(caixaControle(), { modo: 'aresta', ids: ['0-4'] }, 'x').ids.sort()).toEqual(['0-4', '1-5']);
  });
});

describe('material por face', () => {
  it('pôr e tirar material das faces; vazio volta a ausente', () => {
    const m = definirMaterialFaces(caixaControle(), [1, 3], 'comp_carvalho');
    expect(m.materiais).toEqual(['', 'comp_carvalho', '', 'comp_carvalho', '', '']);
    expect(definirMaterialFaces(m, [1, 3], null).materiais).toBeUndefined();
    expect(problemaDaMalha(m)).toBeNull();
    expect(problemaDaMalha({ ...m, materiais: ['a'] })).not.toBeNull();
  });

  it('extrudar, subdividir, laço, inset e chanfro mantêm os materiais alinhados às faces', () => {
    const base = definirMaterialFaces(caixaControle(), [1], 'comp_carvalho');
    const ext = extrudarFaces(base, [1], 50, ESC)!.malha;
    expect(ext.materiais).toHaveLength(ext.faces.length);
    expect(ext.materiais!.filter((x) => x !== '')).toHaveLength(5); // tampa + 4 paredes herdam a da face
    const sub = subdividir(base, 2);
    expect(sub.materiais).toHaveLength(sub.faces.length);
    expect(sub.materiais!.filter((x) => x !== '')).toHaveLength(16);
    for (const r of [inserirLaco(base, '0-1'), insetFaces(base, [1], 30, ESC), chanfrarArestas(base, ['4-5'], 20, 1, ESC)]) {
      const m = ok(r);
      expect(m.materiais).toHaveLength(m.faces.length);
    }
    const tri = triangulosDaMalha(sub, ESC);
    expect(tri.faceDoTriangulo).toHaveLength(tri.indices.length / 3);
    expect(Math.max(...tri.faceDoTriangulo)).toBe(sub.faces.length - 1);
  });
});
