import { caixaControle } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { centroNaFamilia, deltaParaNormalizado, escolherElemento, paraFamilia, pontosNaFamilia, type PontoTela, type QuadroMalha } from './malhaEditorGeo.ts';

const q: QuadroMalha = { origem: [1, 2, 3], rotacao: [1, 0, 0, 0, 1, 0, 0, 0, 1], dimensoes: [0.4, 0.2, 0.1] };
/** Giro de 90° em torno de Z: x local vira y da família. */
const girado: QuadroMalha = { origem: [0, 0, 0], rotacao: [0, -1, 0, 1, 0, 0, 0, 0, 1], dimensoes: [0.4, 0.2, 0.1] };

describe('geometria do editor de malha', () => {
  it('leva a malha normalizada para a família e o delta de volta ao normalizado', () => {
    expect(paraFamilia(q, [1, 1, 1])).toEqual([1.4, 2.2, 3.1]);
    expect(pontosNaFamilia(caixaControle(), q).slice(0, 3)).toEqual([1, 2, 3]);
    deltaParaNormalizado(q, [0.04, 0.02, 0.01]).forEach((v) => expect(v).toBeCloseTo(0.1, 12));
    const p = paraFamilia(girado, [1, 0, 0]);
    expect(p[0]).toBeCloseTo(0, 12);
    expect(p[1]).toBeCloseTo(0.4, 12);
    // delta na família que vai no sentido +y equivale a +x local
    const d = deltaParaNormalizado(girado, [0, 0.04, 0]);
    expect(d[0]).toBeCloseTo(0.1, 12);
    expect(d[1]).toBeCloseTo(0, 12);
  });

  it('centro dos vértices na família', () => {
    expect(centroNaFamilia(caixaControle(), q, [0, 6])).toEqual([1.2, 2.1, 3.05]);
  });
});

/** Tela fictícia: x,y do vértice vira pixel (cubo visto de frente: z nao muda x,y, só a profundidade). */
function tela(m = caixaControle()): Array<PontoTela | null> {
  const out: Array<PontoTela | null> = [];
  for (let i = 0; i < m.vertices.length; i += 3) out.push({ x: 100 + m.vertices[i]! * 100, y: 300 - m.vertices[i + 2]! * 100, z: m.vertices[i + 1]! });
  return out;
}

describe('escolha de elemento sob o ponteiro', () => {
  const m = caixaControle();
  it('vértice: o mais perto até 12 px; fora disso nenhum; empate escolhe o da frente', () => {
    expect(escolherElemento(m, 'vertice', tela(), 101, 299)).toBe('0');
    expect(escolherElemento(m, 'vertice', tela(), 100, 150)).toBeNull();
    // vértices 0 (y=0, frente) e 3 (y=1, atrás) caem no mesmo pixel: ganha o mais perto da câmera
    expect(escolherElemento(m, 'vertice', tela(), 100, 300)).toBe('0');
  });

  it('aresta: a mais perto até 8 px do segmento', () => {
    expect(escolherElemento(m, 'aresta', tela(), 150, 301)).toBe('0-1');
    expect(escolherElemento(m, 'aresta', tela(), 150, 250)).toBeNull();
  });

  it('face: a da frente que contém o ponto', () => {
    // de frente, a face de baixo/cima some (de lado) e a frente (y=0) e a de trás (y=1) coincidem: ganha a da frente
    const id = escolherElemento(m, 'face', tela(), 150, 250)!;
    expect(id).toBe('2');
    expect(escolherElemento(m, 'face', tela(), 400, 400)).toBeNull();
  });

  it('vértice atrás da câmera (null) é ignorado', () => {
    const t = tela();
    t[0] = null;
    expect(escolherElemento(m, 'vertice', t, 100, 300)).toBe('3');
    expect(escolherElemento(m, 'face', t, 150, 250)).not.toBe('2');
  });
});
