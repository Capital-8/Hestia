import { describe, expect, it } from 'vitest';
import type { Component, Project } from '@hestia/model';
import { svgDoDiagrama } from './documentos.ts';

/* O diagrama unifilar não tem traço solto: de cada circuito se chega ao geral seguindo os traços. */

type Forma = [number, number, number, number];

function quadroCom(quantos: number, comDr: boolean): { p: Project; c: Component } {
  const ids = Array.from({ length: quantos }, (_, i) => `c${i + 1}`);
  const modulos = [
    { id: 'g', tipo: 'GERAL', polos: 2, corrente: 100 },
    ...(comDr ? [{ id: 'dr', tipo: 'DR4P', polos: 4, corrente: 100, circuitosIds: ids.slice(0, Math.max(1, quantos - 3)) }] : []),
    ...ids.map((id, i) => ({ id: `m${i}`, tipo: '1P', polos: 1, corrente: 10, circuitoId: id })),
  ];
  const c = { id: 'qd', kind: 'component', familyId: 'f', values: { L: 420, A: 900, P: 100 }, trilhosQuadro: [760, 610, 460, 310, 160].map((z, i) => ({ id: `t${i + 1}`, z, recuoEsquerdo: 0, recuoDireito: 0, comprimentoModulos: 18, tipo: 'DIN35', rotulo: '' })), modulos } as unknown as Component;
  const circuitosEletricos = Object.fromEntries(ids.map((id) => [id, { id, nome: id, tensao: 127 }]));
  return { p: { elements: { qd: c }, componentFamilies: {}, circuitosEletricos } as unknown as Project, c };
}

/** Caixas e traços do desenho como retângulos (o traço é um retângulo sem largura). */
function formas(svg: string): { caixas: Forma[]; tracos: Forma[] } {
  const num = (s: string, a: string): number => Number(new RegExp(` ${a}="([^"]+)"`).exec(s)![1]);
  const caixas = [...svg.matchAll(/<rect [^>]*rx="4"[^>]*>/g)].map(([r]) => [num(r, 'x'), num(r, 'y'), num(r, 'x') + num(r, 'width'), num(r, 'y') + num(r, 'height')] as Forma);
  const tracos = [...svg.matchAll(/<line [^>]*>/g)].map(([l]) => {
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((a) => num(l, a)) as Forma;
    return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)] as Forma;
  });
  return { caixas, tracos };
}

const dentro = (x: number, y: number, f: Forma): boolean => x >= f[0] - 0.5 && x <= f[2] + 0.5 && y >= f[1] - 0.5 && y <= f[3] + 0.5;
/** Encostam quando a ponta de um traço cai no outro traço ou caixa (cruzar no meio não liga). */
const pontas = (f: Forma): Array<[number, number]> => [[f[0], f[1]], [f[2], f[3]]];
const encosta = (a: Forma, b: Forma): boolean => pontas(a).some(([x, y]) => dentro(x, y, b)) || pontas(b).some(([x, y]) => dentro(x, y, a));

describe('diagrama unifilar sem traço solto', () => {
  for (const quantos of [5, 20, 30]) for (const comDr of [true, false]) {
    it(`${quantos} circuitos, ${comDr ? 'com' : 'sem'} diferencial`, () => {
      const { p, c } = quadroCom(quantos, comDr);
      const { caixas, tracos } = formas(svgDoDiagrama(p, c, (k: string) => k, {}));
      // Traço de comprimento zero não é desenho.
      const todas = [...caixas, ...tracos.filter((f) => f[2] - f[0] + f[3] - f[1] > 0)];
      const geral = 0;
      const vistas = new Set([geral]);
      for (const fila = [geral]; fila.length > 0;) {
        const i = fila.pop()!;
        todas.forEach((f, j) => { if (!vistas.has(j) && encosta(todas[i]!, f)) { vistas.add(j); fila.push(j); } });
      }
      expect(todas.filter((_, i) => !vistas.has(i))).toEqual([]);
      expect(caixas.length).toBe(quantos + 1 + (comDr ? 1 : 0));
    });
  }
});
