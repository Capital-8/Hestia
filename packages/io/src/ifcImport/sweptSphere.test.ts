import { describe, expect, it } from 'vitest';
import { isGeneric, type Generic } from '@hestia/model';
import { importIfc } from './index.ts';

const L_UNIT = { m: 1, mm: 0.001, ft: 0.3048, in: 0.0254 } as const;
type Unit = keyof typeof L_UNIT;

/** Emissor mínimo de STEP/IFC sintético próprio dos testes (sem nenhum conteúdo de cliente). */
class Emissor {
  private n = 0;
  readonly linhas: string[] = [];

  add(tipo: string, args: string): string {
    return this.addRaw(`${tipo}(${args})`);
  }

  addRaw(expr: string): string {
    const id = ++this.n;
    this.linhas.push(`#${id}=${expr};`);
    return `#${id}`;
  }
}

const num = (v: number): string => {
  const s = Number(v.toFixed(9)).toString();
  return s.includes('.') || s.includes('e') || s.includes('E') ? s : `${s}.`;
};
const raw = (m: number, u: Unit): number => m / L_UNIT[u];

function unidades(b: Emissor, u: Unit): string {
  let length: string;
  if (u === 'm') length = b.add('IFCSIUNIT', '*,.LENGTHUNIT.,$,.METRE.');
  else if (u === 'mm') length = b.add('IFCSIUNIT', '*,.LENGTHUNIT.,.MILLI.,.METRE.');
  else {
    const base = b.add('IFCSIUNIT', '*,.LENGTHUNIT.,$,.METRE.');
    const mw = b.add('IFCMEASUREWITHUNIT', `IFCLENGTHMEASURE(${num(L_UNIT[u])}),${base}`);
    const dim = b.add('IFCDIMENSIONALEXPONENTS', '1,0,0,0,0,0,0');
    length = b.add('IFCCONVERSIONBASEDUNIT', `${dim},.LENGTHUNIT.,'${u === 'ft' ? 'FOOT' : 'INCH'}',${mw}`);
  }
  return b.add('IFCUNITASSIGNMENT', `(${length})`);
}

function cabecalho(b: Emissor, schema: string, u: Unit): { ctx: string; mundo: string } {
  const ua = unidades(b, u);
  const o = b.add('IFCCARTESIANPOINT', '(0.,0.,0.)');
  const axis = b.add('IFCAXIS2PLACEMENT3D', `#${o.split('#')[1]},$,$`);
  const ctx = b.add('IFCGEOMETRICREPRESENTATIONCONTEXT', `$,'Model',3,1.E-05,${axis},$`);
  b.add('IFCPROJECT', `'p-$-${schema}-${u}',$,'Teste',$,$,$,$,(${ctx}),${ua}`);
  const p = b.add('IFCCARTESIANPOINT', '(0.,0.,0.)');
  const a = b.add('IFCAXIS2PLACEMENT3D', `${p},$,$`);
  const mundo = b.add('IFCLOCALPLACEMENT', `$,${a}`);
  return { ctx, mundo };
}

function ponto(b: Emissor, x: number, y: number, z: number, u: Unit): string {
  return b.add('IFCCARTESIANPOINT', `(${num(raw(x, u))},${num(raw(y, u))},${num(raw(z, u))})`);
}

function localEm(b: Emissor, x: number, y: number, z: number, u: Unit): string {
  const p = ponto(b, x, y, z, u);
  const axis = b.add('IFCAXIS2PLACEMENT3D', `${p},$,$`);
  return b.add('IFCLOCALPLACEMENT', `$,${axis}`);
}

function produto(b: Emissor, ctx: string, placement: string, nome: string, itens: string[], tipo: string): string {
  const rep = b.add('IFCSHAPEREPRESENTATION', `${ctx},'Body','${tipo}',(${itens.join(',')})`);
  const pds = b.add('IFCPRODUCTDEFINITIONSHAPE', `$,$,(${rep})`);
  return b.add('IFCBUILDINGELEMENTPROXY', `'${nome}',$,'${nome}',$,$,${placement},${pds},$`);
}

function esfera(b: Emissor, u: Unit, cx: number, cy: number, cz: number, r: number): { pos: string; item: string } {
  const p = ponto(b, cx, cy, cz, u);
  const axis = b.add('IFCAXIS2PLACEMENT3D', `${p},$,$`);
  const item = b.add('IFCSPHERE', `${axis},${num(raw(r, u))}`);
  return { pos: axis, item };
}

function polilinha(b: Emissor, u: Unit, pts: [number, number, number][]): string {
  const refs = pts.map(([x, y, z]) => ponto(b, x, y, z, u));
  return b.add('IFCPOLYLINE', `(${refs.join(',')})`);
}

function swept(b: Emissor, u: Unit, diretriz: string, r: number, opts: { inner?: number; start?: number; end?: number } = {}): string {
  const inner = opts.inner != null ? num(raw(opts.inner, u)) : '$';
  const start = opts.start != null ? num(raw(opts.start, u)) : '$';
  const end = opts.end != null ? num(raw(opts.end, u)) : '$';
  return b.add('IFCSWEPTDISKSOLID', `${diretriz},${num(raw(r, u))},${inner},${start},${end}`);
}

// O emissor precisa do contexto/mundo nas funções de produto; refaço o cabeçalho já preenchido.
function montar(schema: string, u: Unit, corpo: (b: Emissor, ctx: string, mundo: string) => void): string {
  const b = new Emissor();
  const { ctx, mundo } = cabecalho(b, schema, u);
  corpo(b, ctx, mundo);
  return [`ISO-10303-21;`, 'HEADER;', "FILE_DESCRIPTION((''),'2;1');", "FILE_NAME('t','2026-01-01T00:00:00',(''),(''),'','','');", `FILE_SCHEMA(('${schema}'));`, 'ENDSEC;', 'DATA;', ...b.linhas, 'ENDSEC;', 'END-ISO-10303-21;'].join('\n');
}

const genericos = (project: ReturnType<typeof importIfc>['project']): Generic[] => Object.values(project.elements).filter(isGeneric);

function bbox(g: Generic): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const p = g.mesh.positions;
  for (let i = 0; i + 2 < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, p[i + k]!);
      max[k] = Math.max(max[k]!, p[i + k]!);
    }
  }
  return { min, max };
}

function volume(g: Generic): number {
  const p = g.mesh.positions;
  const ix = g.mesh.indices;
  let v = 0;
  for (let i = 0; i + 2 < ix.length; i += 3) {
    const a = ix[i]! * 3;
    const b = ix[i + 1]! * 3;
    const c = ix[i + 2]! * 3;
    const ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!;
    const bx = p[b]!, by = p[b + 1]!, bz = p[b + 2]!;
    const cx = p[c]!, cy = p[c + 1]!, cz = p[c + 2]!;
    v += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  return Math.abs(v);
}

const porNome = (project: ReturnType<typeof importIfc>['project'], nome: string): Generic => genericos(project).find((g) => g.name === nome)!;

const pi = Math.PI;

describe('IfcSphere e IfcSweptDiskSolid em todas as unidades e versões', () => {
  for (const schema of ['IFC2X3', 'IFC4', 'IFC4X3_ADD2']) {
    for (const u of ['m', 'mm', 'ft', 'in'] as Unit[]) {
      it(`${schema} / ${u}: esfera, tubo reto com raio interno, trecho StartParam/EndParam e cotovelo de polilinha`, () => {
        const src = montar(schema, u, (b, ctx, mundo) => {
          const e = esfera(b, u, 1, 2, 3, 0.25);
          produto(b, ctx, mundo, 'esfera', [e.item], 'CSG');

          const reto = swept(b, u, polilinha(b, u, [[0, 0, 0], [0, 0, 2]]), 0.1, { inner: 0.05 });
          produto(b, ctx, mundo, 'tubo-oco', [reto], 'AdvancedSweptSolid');

          const trecho = swept(b, u, polilinha(b, u, [[0, 1, 0], [4, 1, 0]]), 0.03, { start: 1, end: 3 });
          produto(b, ctx, mundo, 'tubo-trecho', [trecho], 'AdvancedSweptSolid');

          const canto = swept(b, u, polilinha(b, u, [[0, 4, 0], [2, 4, 0], [2, 5, 0]]), 0.02);
          produto(b, ctx, mundo, 'tubo-canto', [canto], 'AdvancedSweptSolid');
        });
        const { project, report } = importIfc(src);
        expect(Object.values(report.skipped)).toEqual([]);
        expect(report.geometry).toEqual({});
        expect(genericos(project)).toHaveLength(4);

        const esf = porNome(project, 'esfera');
        const be = bbox(esf);
        const esperadoEsf = { min: [0.75, 1.75, 2.75], max: [1.25, 2.25, 3.25] } as const;
        for (let k = 0; k < 3; k++) {
          expect(be.min[k]).toBeCloseTo(esperadoEsf.min[k]!, 2);
          expect(be.max[k]).toBeCloseTo(esperadoEsf.max[k]!, 2);
        }
        expect(Math.abs(volume(esf) / ((4 / 3) * pi * 0.25 ** 3) - 1)).toBeLessThan(0.01);

        const oco = porNome(project, 'tubo-oco');
        const bo = bbox(oco);
        expect(bo.min[0]).toBeCloseTo(-0.1, 2);
        expect(bo.max[0]).toBeCloseTo(0.1, 2);
        expect(bo.min[1]).toBeCloseTo(-0.1, 2);
        expect(bo.max[1]).toBeCloseTo(0.1, 2);
        expect(bo.min[2]).toBeCloseTo(0, 2);
        expect(bo.max[2]).toBeCloseTo(2, 2);
        expect(Math.abs(volume(oco) / (pi * (0.1 ** 2 - 0.05 ** 2) * 2) - 1)).toBeLessThan(0.01);

        const trecho = porNome(project, 'tubo-trecho');
        const bt = bbox(trecho);
        expect(bt.min[0]).toBeCloseTo(1, 2);
        expect(bt.max[0]).toBeCloseTo(3, 2);
        expect(bt.min[1]).toBeCloseTo(0.97, 2);
        expect(bt.max[1]).toBeCloseTo(1.03, 2);
        expect(bt.min[2]).toBeCloseTo(-0.03, 2);
        expect(bt.max[2]).toBeCloseTo(0.03, 2);
        expect(Math.abs(volume(trecho) / (pi * 0.03 ** 2 * 2) - 1)).toBeLessThan(0.01);

        const canto = porNome(project, 'tubo-canto');
        const bc = bbox(canto);
        expect(bc.min[0]).toBeCloseTo(0, 2);
        expect(bc.max[0]).toBeCloseTo(2.02, 2);
        expect(bc.min[1]).toBeCloseTo(3.98, 2);
        expect(bc.max[1]).toBeCloseTo(5, 2);
        expect(bc.min[2]).toBeCloseTo(-0.02, 2);
        expect(bc.max[2]).toBeCloseTo(0.02, 2);
        expect(Math.abs(volume(canto) / (pi * 0.02 ** 2 * 3) - 1)).toBeLessThan(0.01);
        expect(esf.mesh.indices.length / 3).toBeLessThanOrEqual(2000);
        expect(trecho.mesh.indices.length / 3).toBeLessThanOrEqual(500);
      });
    }
  }
});

describe('diretriz curva, composta e reuso por IfcMappedItem', () => {
  it('IfcIndexedPolyCurve com arco semicircular e IfcCompositeCurve com reta + arco recortado', () => {
    const src = montar('IFC4', 'm', (b, ctx, mundo) => {
      const pts = b.add('IFCCARTESIANPOINTLIST2D', '((1.,0.),(0.,1.),(-1.,0.))');
      const arco = b.addRaw(`IFCINDEXEDPOLYCURVE(${pts},(IFCARCINDEX((1,2,3))),$)`);
      produto(b, ctx, mundo, 'indexada-arco', [swept(b, 'm', arco, 0.05)], 'AdvancedSweptSolid');

      const linha = polilinha(b, 'm', [[0, 0, 0], [1, 0, 0]]);
      const cp = b.add('IFCCARTESIANPOINT', '(1.,0.5,0.)');
      const ca = b.add('IFCAXIS2PLACEMENT3D', `${cp},$,$`);
      const circ = b.add('IFCCIRCLE', `${ca},0.5`);
      const t1 = b.add('IFCCARTESIANPOINT', '(1.,0.,0.)');
      const t2 = b.add('IFCCARTESIANPOINT', '(1.5,0.5,0.)');
      const rec = b.add('IFCTRIMMEDCURVE', `${circ},(${t1}),(${t2}),.T.,.PARAMETER.`);
      const s1 = b.add('IFCCOMPOSITECURVESEGMENT', `.CONTINUOUS.,.T.,${linha}`);
      const s2 = b.add('IFCCOMPOSITECURVESEGMENT', `.CONTINUOUS.,.T.,${rec}`);
      const comp = b.add('IFCCOMPOSITECURVE', `(${s1},${s2}),.F.`);
      produto(b, ctx, mundo, 'composta', [swept(b, 'm', comp, 0.02)], 'AdvancedSweptSolid');
    });
    const { project, report } = importIfc(src);
    expect(Object.values(report.skipped)).toEqual([]);
    expect(report.geometry).toEqual({});

    const arco = porNome(project, 'indexada-arco');
    const ba = bbox(arco);
    expect(ba.min[0]).toBeCloseTo(-1.05, 2);
    expect(ba.max[0]).toBeCloseTo(1.05, 2);
    expect(ba.min[1]).toBeCloseTo(0, 2);
    expect(ba.max[1]).toBeCloseTo(1.05, 2);
    expect(ba.min[2]).toBeCloseTo(-0.05, 2);
    expect(ba.max[2]).toBeCloseTo(0.05, 2);
    expect(Math.abs(volume(arco) / (pi ** 2 * 0.05 ** 2) - 1)).toBeLessThan(0.01);

    const comp = porNome(project, 'composta');
    const bc = bbox(comp);
    expect(bc.min[0]).toBeCloseTo(0, 2);
    expect(bc.max[0]).toBeCloseTo(1.52, 2);
    expect(bc.min[1]).toBeCloseTo(-0.02, 2);
    expect(bc.max[1]).toBeCloseTo(0.5, 2);
    expect(bc.min[2]).toBeCloseTo(-0.02, 2);
    expect(bc.max[2]).toBeCloseTo(0.02, 2);
    expect(Math.abs(volume(comp) / (pi * 0.02 ** 2 * (1 + pi / 4)) - 1)).toBeLessThan(0.01);
  });

  it('mesmo IfcRepresentationMap usado por vários IfcMappedItem é triangulado uma vez e posicionado por matriz', () => {
    const src = montar('IFC4', 'm', (b, ctx, mundo) => {
      const e = esfera(b, 'm', 0, 0, 0, 0.1);
      const rep = b.add('IFCSHAPEREPRESENTATION', `${ctx},'Body','CSG',(${e.item})`);
      const origem = b.add('IFCAXIS2PLACEMENT3D', `${b.add('IFCCARTESIANPOINT', '(0.,0.,0.)')},$,$`);
      const mapa = b.add('IFCREPRESENTATIONMAP', `${origem},${rep}`);
      const t = b.add('IFCCARTESIANTRANSFORMATIONOPERATOR3D', '$,$,$,1.,$');
      const mi = b.add('IFCMAPPEDITEM', `${mapa},${t}`);
      produto(b, ctx, mundo, 'mapa-a', [mi], 'MappedRepresentation');
      const outro = localEm(b, 2, 0, 0, 'm');
      const mi2 = b.add('IFCMAPPEDITEM', `${mapa},${b.add('IFCCARTESIANTRANSFORMATIONOPERATOR3D', '$,$,$,1.,$')}`);
      produto(b, ctx, outro, 'mapa-b', [mi2], 'MappedRepresentation');
    });
    const { project, report } = importIfc(src);
    expect(Object.values(report.skipped)).toEqual([]);
    const a = porNome(project, 'mapa-a');
    const c = porNome(project, 'mapa-b');
    expect(a.mesh.indices.length).toBe(c.mesh.indices.length);
    expect(a.mesh.indices.length / 3).toBeLessThanOrEqual(2000);
    expect(bbox(a).min[0]).toBeCloseTo(-0.1, 2);
    expect(bbox(a).max[0]).toBeCloseTo(0.1, 2);
    expect(bbox(c).min[0]).toBeCloseTo(1.9, 2);
    expect(bbox(c).max[0]).toBeCloseTo(2.1, 2);
    expect(Math.abs(volume(a) / ((4 / 3) * pi * 0.1 ** 3) - 1)).toBeLessThan(0.01);
  });
});

describe('corpo ainda sem suporte', () => {
  it('entra no projeto com geometria possível e motivo no relatório, sem sumir calado', () => {
    const src = montar('IFC4', 'm', (b, ctx, mundo) => {
      const r = b.add('IFCREVOLVEDAREASOLID', '$,$,$,$,$');
      produto(b, ctx, mundo, 'nao-suportado', [r], 'SweptSolid');
      const ok = b.add('IFCEXTRUDEDAREASOLID', `$,$,$,${num(raw(1, 'm'))}`);
      produto(b, ctx, mundo, 'parcial', [r, ok], 'SweptSolid');
    });
    const { project, report } = importIfc(src);
    const ns = porNome(project, 'nao-suportado');
    expect(ns.sourceClass).toBe('IFCBUILDINGELEMENTPROXY');
    expect(ns.mesh.indices.length).toBeGreaterThan(0);
    expect(report.skipped.IFCBUILDINGELEMENTPROXY ?? 0).toBe(0);
    expect(report.geometry.IFCREVOLVEDAREASOLID).toBe(2);
  });
});

describe('detalhe proporcional ao tamanho', () => {
  it('esfera pequena usa poucas faces, sem perder volume nem sair 2 mm do contorno', () => {
    const casos: [string, number, number][] = [['e2', 0.02, 80], ['e10', 0.1, 320], ['e40', 0.4, 1280], ['e100', 1, 5120]];
    const texto = montar('IFC4', 'm', (b, ctx, mundo) => {
      casos.forEach(([nome, r]) => produto(b, ctx, mundo, nome, [esfera(b, 'm', 0, 0, 0, r).item], 'CSG'));
    });
    const { project } = importIfc(texto);
    for (const [nome, r, faces] of casos) {
      const g = porNome(project, nome);
      expect(g.mesh.indices.length / 3, nome).toBe(faces);
      expect(Math.abs(volume(g) / ((4 / 3) * pi * r ** 3) - 1), nome).toBeLessThan(0.001);
      for (let i = 0; i + 2 < g.mesh.positions.length; i += 3) {
        const d = Math.hypot(g.mesh.positions[i]!, g.mesh.positions[i + 1]!, g.mesh.positions[i + 2]!);
        expect(Math.abs(d - r)).toBeLessThan(0.002);
      }
    }
  });

  it('tubo fino usa 12 lados com o volume exato', () => {
    const texto = montar('IFC4', 'm', (b, ctx, mundo) => {
      produto(b, ctx, mundo, 't', [swept(b, 'm', polilinha(b, 'm', [[0, 0, 0], [0, 0, 2]]), 0.0125)], 'AdvancedSweptSolid');
    });
    const g = porNome(importIfc(texto).project, 't');
    expect(g.mesh.indices.length / 3).toBe(12 * 4);
    expect(Math.abs(volume(g) / (pi * 0.0125 ** 2 * 2) - 1)).toBeLessThan(0.001);
  });
});
