import { describe, expect, it } from 'vitest';
import {
  caixaControle,
  centrarSelecao,
  centroDaSelecao,
  definirVinco,
  extrudarFaces,
  facesDepoisDeSubdividir,
  moverSelecao,
  normalUnitariaDaFace,
  numeroDeVertices,
  problemaDaMalha,
  subdividir,
  triangulosDaMalha,
  verticesDaSelecao,
  VINCO_VIVO,
  mapaDeArestas,
  malhaDeTriangulos,
  type MalhaControle,
} from './malhaEditavel.ts';

const ESC: [number, number, number] = [400, 400, 400];

/** Euler V − E + F de uma superfície fechada de gênero 0 vale 2. */
function euler(m: MalhaControle): number {
  return numeroDeVertices(m) - mapaDeArestas(m).size + m.faces.length;
}

/** Volume pelo teorema da divergência (faces fan-trianguladas, escala `esc`). */
function volume(m: MalhaControle, esc = ESC): number {
  const t = triangulosDaMalha(m, esc);
  let v = 0;
  for (let i = 0; i < t.indices.length; i += 3) {
    const a = t.indices[i]! * 3;
    const b = t.indices[i + 1]! * 3;
    const c = t.indices[i + 2]! * 3;
    const p = t.positions;
    v += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6;
  }
  return v;
}

describe('malha editável: caixa e seleção', () => {
  it('a caixa é fechada, com normais para fora e volume do cubo', () => {
    const m = caixaControle();
    expect(problemaDaMalha(m)).toBeNull();
    expect(euler(m)).toBe(2);
    expect(volume(m, [1, 1, 1])).toBeCloseTo(1, 9);
    const centro = [0.5, 0.5, 0.5];
    m.faces.forEach((_, i) => {
      const n = normalUnitariaDaFace(m, i);
      const c = m.faces[i]!.reduce((s, v) => [s[0]! + m.vertices[v * 3]! / 4, s[1]! + m.vertices[v * 3 + 1]! / 4, s[2]! + m.vertices[v * 3 + 2]! / 4], [0, 0, 0]);
      expect((c[0]! - centro[0]!) * n[0] + (c[1]! - centro[1]!) * n[1] + (c[2]! - centro[2]!) * n[2]).toBeGreaterThan(0);
    });
  });

  it('vértices da seleção por face, aresta e vértice', () => {
    const m = caixaControle();
    expect(verticesDaSelecao(m, { modo: 'face', ids: ['1'] })).toEqual([4, 5, 6, 7]);
    expect(verticesDaSelecao(m, { modo: 'aresta', ids: ['0-1'] })).toEqual([0, 1]);
    expect(verticesDaSelecao(m, { modo: 'vertice', ids: ['3', '3', '99'] })).toEqual([3]);
  });
});

describe('malha editável: mover', () => {
  it('mover a face de cima sobe só os 4 vértices dela e não altera a original', () => {
    const m = caixaControle();
    const antes = m.vertices.slice();
    const novo = moverSelecao(m, { modo: 'face', ids: ['1'] }, [0, 0, 0.25]);
    expect(m.vertices).toEqual(antes);
    for (let v = 0; v < 8; v++) expect(novo.vertices[v * 3 + 2]).toBeCloseTo((v < 4 ? 0 : 1) + (v >= 4 ? 0.25 : 0), 12);
    expect(volume(novo, [1, 1, 1])).toBeCloseTo(1.25, 9);
  });

  it('digitar a posição leva o centro da seleção ao valor', () => {
    const m = caixaControle();
    const novo = centrarSelecao(m, { modo: 'vertice', ids: ['6'] }, [0.9, 0.9, 2]);
    expect(centroDaSelecao(novo, { modo: 'vertice', ids: ['6'] })).toEqual([0.9, 0.9, 2]);
  });
});

describe('malha editável: extrudar face', () => {
  it('extrudar a face de cima 100 mm cria 4 vértices, 4 paredes e mantém a malha fechada', () => {
    const m = caixaControle();
    const r = extrudarFaces(m, [1], 100, ESC)!;
    expect(r.faces).toEqual([1]);
    expect(numeroDeVertices(r.malha)).toBe(12);
    expect(r.malha.faces).toHaveLength(10);
    expect(r.malha.faces[1]).toEqual([8, 9, 10, 11]);
    expect(euler(r.malha)).toBe(2);
    expect(problemaDaMalha(r.malha)).toBeNull();
    // 400 x 400 x 400 + 400 x 400 x 100 mm: a tampa subiu 0,25 do tamanho normalizado.
    expect(r.malha.vertices[8 * 3 + 2]).toBeCloseTo(1.25, 12);
    expect(volume(r.malha) / 400 ** 3).toBeCloseTo(1.25, 9);
    // os 8 vértices originais não mudam de índice nem de lugar
    expect(r.malha.vertices.slice(0, 24)).toEqual(m.vertices);
  });

  it('distância negativa afunda a face e o volume diminui (normais continuam para fora)', () => {
    const r = extrudarFaces(caixaControle(), [1], -100, ESC)!;
    expect(euler(r.malha)).toBe(2);
    expect(volume(r.malha) / 400 ** 3).toBeCloseTo(0.75, 9);
  });

  it('extrudar duas faces vizinhas como uma região não cria parede entre elas', () => {
    const r = extrudarFaces(caixaControle(), [1, 3], 50, ESC)!;
    // Região em L (topo + lado): 6 vértices distintos, contorno de 6 arestas.
    expect(r.malha.faces.length).toBe(6 + 6);
    expect(euler(r.malha)).toBe(2);
  });

  it('sem face válida devolve null', () => {
    expect(extrudarFaces(caixaControle(), [], 10, ESC)).toBeNull();
    expect(extrudarFaces(caixaControle(), [42], 10, ESC)).toBeNull();
  });
});

describe('malha editável: subdivisão (Catmull-Clark)', () => {
  it('um nível do cubo dá 24 faces e 26 vértices, fechado, e arredonda (volume menor)', () => {
    const s = subdividir(caixaControle(), 1);
    expect(s.faces).toHaveLength(24);
    expect(numeroDeVertices(s)).toBe(26);
    expect(euler(s)).toBe(2);
    const v = volume(s, [1, 1, 1]);
    expect(v).toBeLessThan(1);
    expect(v).toBeGreaterThan(0.3);
  });

  it('níveis seguidos multiplicam as faces por 4 e o volume converge', () => {
    const m = caixaControle();
    const v1 = volume(subdividir(m, 1), [1, 1, 1]);
    const v2 = volume(subdividir(m, 2), [1, 1, 1]);
    const v3 = volume(subdividir(m, 3), [1, 1, 1]);
    expect(subdividir(m, 3).faces).toHaveLength(6 * 64);
    expect(facesDepoisDeSubdividir(m, 3)).toBe(6 * 64);
    expect(Math.abs(v3 - v2)).toBeLessThan(Math.abs(v2 - v1));
  });

  it('é determinística e nunca produz NaN', () => {
    const r = extrudarFaces(caixaControle(), [1], 120, ESC)!;
    const a = subdividir(r.malha, 2);
    expect(subdividir(r.malha, 2)).toEqual(a);
    expect(a.vertices.every((x) => Number.isFinite(x))).toBe(true);
  });

  it('vincos mantêm o cubo vivo: com todas as arestas vincadas o volume continua o do cubo', () => {
    const m = caixaControle();
    const todas = [...mapaDeArestas(m).keys()];
    const v = definirVinco(m, todas, VINCO_VIVO);
    expect(Object.keys(v.vincos!)).toHaveLength(12);
    const s = subdividir(v, 2);
    expect(volume(s, [1, 1, 1])).toBeCloseTo(1, 9);
    // soltar os vincos volta a arredondar
    const solto = definirVinco(v, todas, 0);
    expect(solto.vincos).toBeUndefined();
    expect(volume(subdividir(solto, 2), [1, 1, 1])).toBeLessThan(0.95);
  });

  it('vinco só vale em aresta existente e o nível propaga com sharpness menor', () => {
    const m = caixaControle();
    expect(definirVinco(m, ['0-7'], 3).vincos).toBeUndefined();
    const s = subdividir(definirVinco(m, ['0-1'], 2), 1);
    // sharpness 2 vira 1 nas duas metades da aresta
    expect(Object.values(s.vincos!)).toEqual([1, 1]);
    expect(subdividir(definirVinco(m, ['0-1'], 1), 1).vincos).toBeUndefined();
  });

  it('triângulos: caixa fica chapada, subdividida fica lisa e a aresta viva continua nítida', () => {
    const chapada = triangulosDaMalha(caixaControle(), ESC);
    expect(chapada.indices).toHaveLength(12 * 3);
    for (let i = 0; i < chapada.normals.length; i += 3) {
      expect(Math.max(Math.abs(chapada.normals[i]!), Math.abs(chapada.normals[i + 1]!), Math.abs(chapada.normals[i + 2]!))).toBeCloseTo(1, 9);
    }
    const lisa = triangulosDaMalha(subdividir(caixaControle(), 3), ESC);
    let intermediarias = 0;
    for (let i = 0; i < lisa.normals.length; i += 3) {
      if (Math.max(Math.abs(lisa.normals[i]!), Math.abs(lisa.normals[i + 1]!), Math.abs(lisa.normals[i + 2]!)) < 0.99) intermediarias++;
    }
    expect(intermediarias).toBeGreaterThan(0);
  });
});

describe('malha editável: validação e conversão de triângulos', () => {
  it('recusa índice fora, face degenerada e nível inválido', () => {
    expect(problemaDaMalha({ vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], faces: [[0, 1, 5]] })).not.toBeNull();
    expect(problemaDaMalha({ vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], faces: [[0, 1, 1]] })).not.toBeNull();
    expect(problemaDaMalha(caixaControle(), 4)).not.toBeNull();
    expect(problemaDaMalha({ vertices: [0, 0, 0, 1, 0, 0, Number.NaN], faces: [[0, 1, 2]] })).not.toBeNull();
  });

  it('solda triângulos soltos de um cubo (36 vértices) em 8 e normaliza', () => {
    const t = triangulosDaMalha(caixaControle(), [0.4, 0.4, 0.4]);
    const m = malhaDeTriangulos(t.positions, t.indices, [0.4, 0.4, 0.4])!;
    expect(numeroDeVertices(m)).toBe(8);
    expect(m.faces).toHaveLength(12);
    expect(euler(m)).toBe(2);
    expect(Math.max(...m.vertices)).toBeCloseTo(1, 9);
  });
});
