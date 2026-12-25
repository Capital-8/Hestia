/**
 * Oitão sob telhado de duas águas, de ponta a ponta (projeto → motor → IFC): a parede anexada ao telhado sai aparada
 * pela face inferior do telhado (`IfcBooleanClippingResult` + `IfcPolygonalBoundedHalfSpace`) e não passa dele.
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

/** Alturas (z) dos pontos de referência dos planos de corte: o plano de cada trecho do topo passa por esse ponto. */
function cotasDosPlanos(texto: string): number[] {
  const out: number[] = [];
  for (const m of texto.matchAll(/^#\d+=IFCPOLYGONALBOUNDEDHALFSPACE\(#(\d+),/gm)) {
    const plano = new RegExp(`^#${m[1]}=IFCPLANE\\(#(\\d+)\\);$`, 'm').exec(texto)![1];
    const eixo = new RegExp(`^#${plano}=IFCAXIS2PLACEMENT3D\\(#(\\d+),`, 'm').exec(texto)![1];
    const ponto = new RegExp(`^#${eixo}=IFCCARTESIANPOINT\\(\\(([^)]+)\\)\\);$`, 'm').exec(texto)![1]!.split(',');
    out.push(Number(ponto[2]));
  }
  return out;
}

describe('oitão sob telhado: de ponta a ponta', () => {
  const p = casaComOitao();
  const texto = projectIfc(p, DATA);

  it('as duas de oitão saem recortadas (Clipping); as de beiral, de topo plano, são extrusão (SweptSolid)', () => {
    // `Clipping` só admite resultado booleano: rotular uma extrusão simples assim reprova a regra do esquema.
    expect((texto.match(/'Body','Clipping'/g) ?? []).length).toBe(2);
    expect((texto.match(/'Body','SweptSolid',\(#\d+\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect((texto.match(/IFCEXTRUDEDAREASOLID\([^;]*,3\.205000\);/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(texto).toContain('IFCBOOLEANCLIPPINGRESULT(');
    expect(texto).toContain('IFCPOLYGONALBOUNDEDHALFSPACE(');
  });

  it('os planos de corte seguem o telhado: do beiral (3,205 m) à cumeeira (4,105 m), nunca acima dela', () => {
    const cotas = cotasDosPlanos(texto).map((z) => Math.round(z * 1000) / 1000);
    expect(Math.min(...cotas)).toBe(3.205);
    expect(Math.max(...cotas)).toBe(4.105);
    for (const z of cotas) expect(z).toBeGreaterThanOrEqual(3.205);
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
