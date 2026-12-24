import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { posicionarConexao, resolverComponente, trechoDeTubo } from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/*
 * Leito de cabos em planta: o preenchimento da silhueta mantém os furos internos (vãos entre travessas), então a planta
 * mostra as longarinas e todos os degraus, com vazio entre eles, como o 3D visto de cima. Em escala de papel pequena, com
 * travessas a menos de 1 mm entre si, o desenho simplifica e mantém só as longarinas.
 */

const P = 100;
const A = 50;

function familia(p: Project, id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  if (!p.componentFamilies?.[id]) {
    p.componentFamilies = p.componentFamilies ?? {};
    p.componentFamilies[id] = structuredClone(f);
  }
  return p.componentFamilies[id]!;
}

function cenarioReta(L: number, giro = 0): { p: Project; c: Component } {
  const p = createEmptyProject('leito-planta-reta');
  p.componentFamilies = {};
  const f = familia(p, 'fam_leito_cabos_reta');
  const ang = Math.atan2(Math.sin(giro), Math.cos(giro));
  const comp = trechoDeTubo([0, 0, 0], [Math.cos(ang) * (L / 1000), Math.sin(ang) * (L / 1000), 0], f, 100, {
    id: 'reta', levelId: 'lv_0', valores: { P, A },
  })!;
  comp.order = 1;
  p.elements[comp.id] = comp;
  return { p, c: comp };
}

function cenarioConexao(famId: string, tipo: 'curva90' | 'curva45' | 'te', giro = 0): { p: Project; c: Component } {
  const p = createEmptyProject('leito-planta-conexao');
  p.componentFamilies = {};
  const f = familia(p, famId);
  const dirs: Array<[number, number, number]> = tipo === 'te'
    ? [[1, 0, 0], [-1, 0, 0], [0, 1, 0]]
    : tipo === 'curva90'
      ? [[-1, 0, 0], [0, 1, 0]]
      : [[-1, 0, 0], [Math.SQRT1_2, Math.SQRT1_2, 0]];
  const pos = posicionarConexao(f, [0, 0, 0], { tipo, familiaId: famId, direcoes: dirs, diametros: dirs.map(() => 100), valores: { P, A } });
  if (!pos) throw new Error(`não posicionou ${famId}`);
  const comp: Component = {
    id: tipo, kind: 'component', familyId: famId, typeId: null, levelId: 'lv_0', order: 1,
    x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation + giro, inclinacao: pos.inclinacao,
    mirrored: false, values: pos.values, mark: tipo,
  };
  p.elements[comp.id] = comp;
  return { p, c: comp };
}

/** Vãos internos (anéis de furo) dos preenchimentos da silhueta na planta. */
function vaosDaPlanta(p: Project, escala: number): { vaos: number; poligonos: number } {
  const ops = componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala });
  let vaos = 0;
  let poligonos = 0;
  for (const f of ops.fills) {
    if (f.simbolo) continue;
    for (const poly of f.polygons) {
      poligonos += 1;
      vaos += Math.max(0, poly.length - 1);
    }
  }
  return { vaos, poligonos };
}

function travessasDoCorpo(p: Project, c: Component): number {
  const res = resolverComponente(p, c);
  return (res.corpos ?? []).filter((q) => q.id.startsWith('travessa')).length;
}

describe('leito de cabos em planta: longarinas e degraus com os vãos entre eles', () => {
  const CASOS: ReadonlyArray<{
    nome: string;
    montar: (giro: number) => { p: Project; c: Component };
    travessas: number;
    vaos: number;
  }> = [
    { nome: 'reta 2000 mm', montar: (g) => cenarioReta(2000, g), travessas: 5, vaos: 4 },
    { nome: 'reta 3000 mm (passo maior)', montar: (g) => cenarioReta(3000, g), travessas: 8, vaos: 7 },
    { nome: 'curva 90°', montar: (g) => cenarioConexao('fam_leito_cabos_curva', 'curva90', g), travessas: 3, vaos: 2 },
    { nome: 'curva 45°', montar: (g) => cenarioConexao('fam_leito_cabos_curva45', 'curva45', g), travessas: 2, vaos: 1 },
    { nome: 'tê', montar: (g) => cenarioConexao('fam_leito_cabos_te', 'te', g), travessas: 3, vaos: 1 },
  ];

  for (const caso of CASOS) {
    for (const giro of [0, Math.PI / 5]) {
      it(`${caso.nome}, giro ${giro.toFixed(2)} rad: planta e corpo contam os mesmos vãos`, () => {
        const { p, c } = caso.montar(giro);
        expect(travessasDoCorpo(p, c)).toBe(caso.travessas);
        expect(vaosDaPlanta(p, 25)).toEqual({ vaos: caso.vaos, poligonos: 1 });
      });
    }
  }

  it('a reta longa mantém o mesmo passo no corpo e o mesmo número de vãos na planta em qualquer giro', () => {
    const a = cenarioReta(3000, 0);
    const b = cenarioReta(3000, Math.PI / 2);
    expect(travessasDoCorpo(a.p, a.c)).toBe(8);
    expect(travessasDoCorpo(b.p, b.c)).toBe(8);
    expect(vaosDaPlanta(a.p, 25)).toEqual({ vaos: 7, poligonos: 1 });
    expect(vaosDaPlanta(b.p, 25)).toEqual({ vaos: 7, poligonos: 1 });
  });
});

describe('leito de cabos em escala pequena: travessas a menos de 1 mm no papel simplificam', () => {
  it('reta 6000 mm (passo 400 mm, vão 388 mm): 1:50 detalha, 1:500 mantém só as longarinas', () => {
    const { p, c } = cenarioReta(6000, 0);
    expect(travessasDoCorpo(p, c)).toBe(15);
    expect(vaosDaPlanta(p, 50)).toEqual({ vaos: 14, poligonos: 1 });

    const simplificada = vaosDaPlanta(p, 500);
    expect(simplificada).toEqual({ vaos: 0, poligonos: 2 });
    const ops = componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 500 });
    const pontos = ops.fills.flatMap((f) => f.polygons.flat(2));
    const xs = pontos.map((q) => q.x);
    const ys = pontos.map((q) => q.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6, 2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.1, 2);
  });

  it('curva 90° em 1:500 também simplifica mantendo as duas longarinas, sem furos', () => {
    const { p } = cenarioConexao('fam_leito_cabos_curva', 'curva90', 0);
    expect(vaosDaPlanta(p, 25)).toEqual({ vaos: 2, poligonos: 1 });
    expect(vaosDaPlanta(p, 500)).toEqual({ vaos: 0, poligonos: 2 });
  });
});
