/**
 * Oitão sob telhado de duas águas, de ponta a ponta (projeto → motor → IFC): a parede anexada ao telhado sai aparada
 * pela face inferior do telhado em malha triangulada (`IfcTriangulatedFaceSet`, sem booleano na ReferenceView) e não passa dele.
 * A geometria resultante foi medida no validador geométrico local: oitão 3,205 m nas pontas e 4,105 m na cumeeira.
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeRoof, makeWall, ProjectStore, type Project } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { projectIfc } from '../../apps/web/src/editor/ifcExport.ts';

const DATA = new Date('2026-10-29T00:00:00Z');

function casaComOitao(): Project {
  const store = new ProjectStore(createEmptyProject('Casa com oitão'));
  store.exec({
    type: 'addRoof',
    roof: makeRoof({
      id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0',
      boundary: [{ x: -1, y: -1 }, { x: 7, y: -1 }, { x: 7, y: 9 }, { x: -1, y: 9 }],
      shape: 'gable', slopePercent: 30, dir: { x: 0, y: 1 }, heightOffset: 3,
    }),
  });
  const anel: Array<[number, number]> = [[0, 0], [6, 0], [6, 8], [0, 8]];
  anel.forEach((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    store.exec({
      type: 'addWall',
      wall: makeWall({ id: `w${i}`, typeId: store.project.defaults.wallTypeId, levelId: 'lv_0', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, height: 3, attachTopToRoof: true }),
    });
  });
  return store.project;
}

/** Cotas (z local) dos vértices de cada parede cujo corpo saiu triangulado: parede → forma → representação → malha → pontos. */
function cotasDasParedesTrianguladas(texto: string): number[][] {
  const linhas = new Map([...texto.matchAll(/^#(\d+)=([A-Z0-9]+)\((.*)\);$/gm)].map((m) => [m[1]!, { tipo: m[2]!, args: m[3]! }]));
  const refs = (s: string): string[] => [...s.matchAll(/#(\d+)/g)].map((m) => m[1]!);
  const alcancaveis = (id: string): string[] => [id, ...refs(linhas.get(id)!.args).flatMap(alcancaveis)];
  const out: number[][] = [];
  for (const { tipo, args } of linhas.values()) {
    if (tipo !== 'IFCWALL') continue;
    const forma = refs(args).find((r) => linhas.get(r)!.tipo === 'IFCPRODUCTDEFINITIONSHAPE')!;
    const malha = refs(linhas.get(forma)!.args)
      .flatMap((rep) => refs(linhas.get(rep)!.args))
      .find((r) => linhas.get(r)?.tipo === 'IFCTRIANGULATEDFACESET');
    if (!malha) continue;
    const pontos = alcancaveis(malha).find((r) => linhas.get(r)!.tipo === 'IFCCARTESIANPOINTLIST3D')!;
    out.push([...linhas.get(pontos)!.args.matchAll(/\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)/g)].map((q) => Number(q[3])));
  }
  return out;
}

describe('oitão sob telhado: de ponta a ponta', () => {
  const p = casaComOitao();
  const texto = projectIfc(p, DATA);

  it('as duas de oitão saem trianguladas (Tessellation); as de beiral, de topo plano, são extrusão (SweptSolid)', () => {
    // Na ReferenceView não pode haver IfcBooleanClippingResult nem IfcFacetedBrep.
    expect(texto).not.toContain('IFCBOOLEANCLIPPINGRESULT');
    expect(texto).not.toContain('IFCPOLYGONALBOUNDEDHALFSPACE');
    expect(texto).not.toContain('IFCFACETEDBREP');
    expect((texto.match(/'Body','Tessellation'/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect((texto.match(/'Body','SweptSolid',\(#\d+\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect((texto.match(/IFCEXTRUDEDAREASOLID\([^;]*,3\.205000\);/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(texto).toContain('IFCTRIANGULATEDFACESET(');
  });

  it('o topo triangulado segue o telhado: do beiral (3,205 m) à cumeeira (4,105 m), nunca acima dela', () => {
    const paredes = cotasDasParedesTrianguladas(texto);
    expect(paredes).toHaveLength(2);
    for (const cotas of paredes) {
      // Base no piso; todo o resto é topo, entre a face inferior do beiral e a da cumeeira.
      const topo = cotas.filter((z) => z > 1e-6);
      expect(Math.min(...topo)).toBeCloseTo(3.205, 5);
      expect(Math.max(...topo)).toBeCloseTo(4.105, 5);
    }
  });

  it('interferência parede × telhado: o topo exportado de cada parede é o perfil do motor, trecho a trecho', () => {
    const nivel = resolveLevel(p, 'lv_0');
    for (const id of ['w0', 'w1', 'w2', 'w3']) {
      const perfil = nivel.walls[id]!.profileTop!;
      expect(perfil.length).toBeGreaterThanOrEqual(2);
      // nenhum ponto do perfil passa da face inferior do telhado (3,205 m no beiral, 4,105 m na cumeeira)
      for (const q of perfil) expect(q.h).toBeLessThanOrEqual(4.105 + 1e-6);
    }
    // as paredes de oitão (w0 e w2, perpendiculares à cumeeira) sobem em V; as laterais ficam planas
    for (const id of ['w0', 'w2']) {
      const alturas = nivel.walls[id]!.profileTop!.map((q) => q.h);
      expect(Math.max(...alturas)).toBeCloseTo(4.105, 6);
      expect(Math.min(...alturas)).toBeCloseTo(3.205, 6);
    }
    for (const id of ['w1', 'w3']) {
      const alturas = nivel.walls[id]!.profileTop!.map((q) => q.h);
      expect(Math.max(...alturas) - Math.min(...alturas)).toBeLessThan(1e-6);
    }
  });
});
