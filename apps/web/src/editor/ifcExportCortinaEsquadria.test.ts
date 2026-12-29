import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GerenciadorKernelV2 } from '@hestia/geom';
import { createEmptyProject, makeWall, ProjectStore, type Project, type WallType } from '@hestia/model';
import { definirGerenciadorDaCortina, esquadriasDaCortina, servicoCortina } from '@hestia/engine';
import { exportIfc, type IfcGeometry } from '@hestia/io';
import { ifcGeometryOf, projectIfcComAvisos } from './ifcExport.ts';

const TS = new Date('2026-01-01T00:00:00Z');
const bytes = readFileSync(new URL('../../../../packages/geom/assets/geom_wasm.wasm', import.meta.url));
let ger: GerenciadorKernelV2 | null = null;

beforeAll(async () => {
  ger = await GerenciadorKernelV2.dosBytes(bytes);
  definirGerenciadorDaCortina(() => ger);
});
afterAll(() => {
  servicoCortina().encerrar();
  definirGerenciadorDaCortina(() => null);
});

/** Projeto mínimo: cortina de 3,6 × 2,4 m (uma célula) com uma porta de correr de 4 folhas no centro. */
function projetoCortinaPorta4(): Project {
  const base = createEmptyProject('Cortina 4 folhas');
  const tipo: WallType = {
    ...base.wallTypes.wt_alv14!,
    id: 'wt_ct',
    name: 'Cortina teste',
    family: 'curtain',
    curtain: {
      depth: 0.1,
      u: { mode: 'fixedNumber', count: 1 },
      v: { mode: 'fixedNumber', count: 1 },
      mullions: {
        interiorVertical: null,
        interiorHorizontal: null,
        borderStart: 'mul_ret_50x100',
        borderEnd: 'mul_ret_50x100',
        borderBottom: 'mul_ret_50x100',
        borderTop: 'mul_ret_50x100',
        corner: null,
        joinPriority: 'vertical',
      },
      defaultPanelTypeId: 'pnl_vidro_10',
    },
    layers: [],
    strips: [],
    wrapInserts: 'none',
    wrapEnds: 'none',
  };
  const s = new ProjectStore({ ...base, wallTypes: { ...base.wallTypes, wt_ct: tipo } });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'ct1', typeId: 'wt_ct', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3.6, y: 0 }, height: 2.4 }) });
  s.exec({
    type: 'setCellOpening',
    wallId: 'ct1',
    i: 0,
    j: 0,
    openingTypeId: 'ot_pcorrer4_320x210',
    flipHand: false,
    flipFacing: false,
    mark: 'P-96',
    fit: 'cell',
    align: 'center',
    fundir: false,
  });
  return s.project;
}

const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;
const lines = (text: string, type: string): string[] => [...text.matchAll(new RegExp(`^#\\d+=${type}\\(.*\\);$`, 'gm'))].map((m) => m[0]);

function attrsOf(line: string): string[] {
  const body = line.slice(line.indexOf('(') + 1, line.lastIndexOf(')'));
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (quoted) {
      current += ch;
      if (ch === "'") {
        if (body[i + 1] === "'") {
          current += "'";
          i++;
        } else quoted = false;
      }
      continue;
    }
    if (ch === "'") {
      quoted = true;
      current += ch;
    } else if (ch === '(') {
      depth++;
      current += ch;
    } else if (ch === ')') {
      depth--;
      current += ch;
    } else if (ch === ',' && depth === 0) {
      out.push(current.trim());
      current = '';
    } else current += ch;
  }
  out.push(current.trim());
  return out;
}

const refsIn = (value: string): number[] => [...value.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
const refId = (value: string): number => Number(/#(\d+)/.exec(value)![1]);

function entitiesById(text: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const m of text.matchAll(/^#(\d+)=(.*);$/gm)) out.set(Number(m[1]), m[2]!);
  return out;
}

function numbersIn(value: string): number[] {
  return [...value.matchAll(/-?\d+\.\d+/g)].map((m) => Number(m[0]));
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

const boxOf = (pts: Array<[number, number, number]>): Box => ({
  x0: Math.min(...pts.map((p) => p[0])),
  x1: Math.max(...pts.map((p) => p[0])),
  y0: Math.min(...pts.map((p) => p[1])),
  y1: Math.max(...pts.map((p) => p[1])),
  z0: Math.min(...pts.map((p) => p[2])),
  z1: Math.max(...pts.map((p) => p[2])),
});

const unionBox = (boxes: Box[]): Box => ({
  x0: Math.min(...boxes.map((b) => b.x0)),
  x1: Math.max(...boxes.map((b) => b.x1)),
  y0: Math.min(...boxes.map((b) => b.y0)),
  y1: Math.max(...boxes.map((b) => b.y1)),
  z0: Math.min(...boxes.map((b) => b.z0)),
  z1: Math.max(...boxes.map((b) => b.z1)),
});

/** Origem de um placement (sem rotação): soma os deslocamentos dos ancestrais. */
function originOf(id: number, byId: Map<number, string>): [number, number, number] {
  let cur: number | null = id;
  const out: [number, number, number] = [0, 0, 0];
  while (cur !== null) {
    const line = byId.get(cur);
    if (!line) break;
    const a = attrsOf(line);
    const axis = byId.get(refId(a[1]!))!;
    const ax = attrsOf(axis);
    const point = byId.get(refId(ax[0]!))!;
    const coords = numbersIn(attrsOf(point)[0]!);
    out[0] += coords[0] ?? 0;
    out[1] += coords[1] ?? 0;
    out[2] += coords[2] ?? 0;
    cur = a[0] === '$' ? null : refId(a[0]!);
  }
  return out;
}

function placementOf(productLine: string, byId: Map<number, string>): [number, number, number] {
  return originOf(refId(attrsOf(productLine)[5]!), byId);
}

/** Itens de geometria (`Items`) da representação `Body` de um produto. */
function bodyItems(productLine: string, byId: Map<number, string>): number[] {
  const pds = byId.get(refId(attrsOf(productLine)[6]!))!;
  const repId = refsIn(attrsOf(pds)[2]!)[0]!;
  return refsIn(attrsOf(byId.get(repId)!)[3]!);
}

/** Caixa de um `IFCTRIANGULATEDFACESET` no mundo (placement + lista de pontos). */
function tessellatedBox(itemId: number, placement: [number, number, number], byId: Map<number, string>): Box {
  const face = attrsOf(byId.get(itemId)!);
  const coords = byId.get(refId(face[0]!))!;
  const nums = numbersIn(attrsOf(coords)[0]!);
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i + 2 < nums.length; i += 3) pts.push([placement[0] + nums[i]!, placement[1] + nums[i + 1]!, placement[2] + nums[i + 2]!]);
  return boxOf(pts);
}

/** Caixa de um `IFCEXTRUDEDAREASOLID` vertical com perfil em curva indexada (peças da esquadria). */
function extrudedBox(itemId: number, placement: [number, number, number], byId: Map<number, string>): Box {
  const a = attrsOf(byId.get(itemId)!);
  const profile = attrsOf(byId.get(refId(a[0]!))!);
  // IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,curve) — a curva indexada é o último atributo; o 1º dela é a lista de pontos.
  const curve = attrsOf(byId.get(refId(profile[profile.length - 1]!))!);
  const lista = attrsOf(byId.get(refId(curve[0]!))!)[0]!;
  const pts: Array<[number, number, number]> = [...lista.matchAll(/\((-?[\d.]+),(-?[\d.]+)\)/g)].map((m) => [placement[0] + Number(m[1]), placement[1] + Number(m[2]), placement[2]]);
  const axis = attrsOf(byId.get(refId(a[1]!))!);
  const solidOrigin = numbersIn(attrsOf(byId.get(refId(axis[0]!))!)[0]!);
  const depth = Number(a[3]!.replace(/\.$/, ''));
  const z0 = placement[2] + (solidOrigin[2] ?? 0);
  const z1 = z0 + depth;
  const b = boxOf(pts);
  return { ...b, z0, z1 };
}

function styleOfItem(item: number, byId: Map<number, string>, text: string): { name: string; transparency: number; color: string } | null {
  for (const line of lines(text, 'IFCSTYLEDITEM')) {
    const a = attrsOf(line);
    if (a[0] !== `#${item}`) continue;
    const styleId = refsIn(a[1]!)[0]!;
    const style = attrsOf(byId.get(styleId)!);
    const name = style[0]!.replace(/^'|'$/g, '');
    const rendering = attrsOf(byId.get(refsIn(style[2]!)[0]!)!);
    const transparency = Number(rendering[1]);
    const colour = attrsOf(byId.get(refId(rendering[0]!))!);
    return { name, transparency, color: colour.slice(1, 4).join(',') };
  }
  return null;
}

function guids(text: string): string[] {
  return [...text.matchAll(/^#\d+=\w+\('([^']+)'/gm)].map((m) => m[1]!);
}

describe('IFC: cortina com porta de correr de 4 folhas na célula', () => {
  it('sai 1 IFCDOOR agregada à cortina, com sólidos de vidro, sem vão próprio nem contenção direta', () => {
    const p = projetoCortinaPorta4();
    const { texto, avisos } = projectIfcComAvisos(p, TS, 'pt');
    expect(avisos).toEqual([]);
    expect(count(texto, 'IFCCURTAINWALL')).toBe(1);
    expect(count(texto, 'IFCDOOR')).toBe(1);
    expect(count(texto, 'IFCOPENINGELEMENT')).toBe(0);
    const byId = entitiesById(texto);
    const curtinaLine = lines(texto, 'IFCCURTAINWALL')[0]!;
    const curtinaId = refId(curtinaLine.slice(0, curtinaLine.indexOf('=') + 1));
    const doorLine = lines(texto, 'IFCDOOR')[0]!;
    const doorId = refId(doorLine.slice(0, doorLine.indexOf('=') + 1));
    const agg = lines(texto, 'IFCRELAGGREGATES').find((l) => attrsOf(l)[4] === `#${curtinaId}`);
    expect(agg).toBeDefined();
    expect(refsIn(attrsOf(agg!)[5]!)).toContain(doorId);
    const contain = lines(texto, 'IFCRELCONTAINEDINSPATIALSTRUCTURE')[0]!;
    expect(refsIn(attrsOf(contain)[4]!)).not.toContain(doorId);
    // A porta tem sólidos e pelo menos um sólido de vidro com transparência.
    const items = bodyItems(doorLine, byId);
    expect(items.length).toBeGreaterThan(1);
    const styles = items.map((id) => styleOfItem(id, byId, texto));
    expect(styles.some((s) => s && s.transparency > 0)).toBe(true);
    expect(styles.some((s) => s && s.name === 'Vidro')).toBe(true);
    // Pset comum e tipo da porta.
    expect(lines(texto, 'IFCPROPERTYSET').some((l) => l.includes("'Pset_DoorCommon'"))).toBe(true);
    expect(count(texto, 'IFCDOORTYPE')).toBe(1);
    expect(lines(texto, 'IFCRELDEFINESBYTYPE').some((l) => refsIn(attrsOf(l)[4]!).includes(doorId))).toBe(true);
  });

  it('a caixa da porta é a da célula (vão do kernel) com tolerância de 1 mm', () => {
    const p = projetoCortinaPorta4();
    const { texto } = projectIfcComAvisos(p, TS, 'pt');
    const byId = entitiesById(texto);
    const doorLine = lines(texto, 'IFCDOOR')[0]!;
    const placement = placementOf(doorLine, byId);
    const boxes = bodyItems(doorLine, byId).map((id) => extrudedBox(id, placement, byId));
    const box = unionBox(boxes);
    const e = esquadriasDaCortina(p)[0]!;
    const q = e.porta;
    expect(box.x0).toBeCloseTo(q.s0, 3);
    expect(box.x1).toBeCloseTo(q.s1, 3);
    expect(box.z0).toBeCloseTo(e.baseZ + q.z0, 3);
    expect(box.z1).toBeCloseTo(e.baseZ + q.z1, 3);
  });

  it('não usa operador 3D não uniforme e todo sólido de IFCPLATE tem IFCSTYLEDITEM', () => {
    const p = projetoCortinaPorta4();
    const { texto } = projectIfcComAvisos(p, TS, 'pt');
    expect(texto).not.toContain('IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM');
    expect(texto).not.toContain('IFCCARTESIANTRANSFORMATIONOPERATOR3D');
    const byId = entitiesById(texto);
    const plates = lines(texto, 'IFCPLATE');
    expect(plates.length).toBeGreaterThan(0);
    for (const plate of plates) {
      for (const item of bodyItems(plate, byId)) {
        expect(styleOfItem(item, byId, texto), `sólido #${item} do IFCPLATE sem estilo`).not.toBeNull();
      }
    }
  });

  it('a caixa de cada vidro da cortina é igual à do kernel', () => {
    const p = projetoCortinaPorta4();
    const geo = ifcGeometryOf(p);
    const { texto } = projectIfcComAvisos(p, TS, 'pt');
    const byId = entitiesById(texto);
    // O PredefinedType fica no tipo e a ocorrência sai vazia.
    const vidros = lines(texto, 'IFCRELDEFINESBYTYPE')
      .map(attrsOf)
      .filter((r) => byId.get(refId(r[5]!))!.endsWith('.CURTAIN_PANEL.)'))
      .flatMap((r) => refsIn(r[4]!));
    const exported = lines(texto, 'IFCPLATE')
      .filter((l) => vidros.includes(refId(l.slice(0, l.indexOf('=')))))
      .map((plate) => tessellatedBox(bodyItems(plate, byId)[0]!, placementOf(plate, byId), byId))
      .sort((a, b) => a.x0 - b.x0 || a.z0 - b.z0);
    const protos = new Map(geo.curtains!.prototypes.map((pr) => [pr.proto, pr] as const));
    const wall = geo.curtains!.walls[0]!;
    const expected: Box[] = [];
    for (const inst of wall.instances) {
      const proto = protos.get(inst.proto)!;
      if (proto.papel !== 1) continue;
      const m = inst.matrix;
      const pts: Array<[number, number, number]> = [];
      const pos = proto.mesh.positions;
      for (let i = 0; i + 2 < pos.length; i += 3) {
        const x = pos[i]!;
        const y = pos[i + 1]!;
        const z = pos[i + 2]!;
        pts.push([
          m[0]! * x + m[1]! * y + m[2]! * z + m[3]!,
          m[4]! * x + m[5]! * y + m[6]! * z + m[7]!,
          m[8]! * x + m[9]! * y + m[10]! * z + m[11]!,
        ]);
      }
      expected.push(boxOf(pts));
    }
    expected.sort((a, b) => a.x0 - b.x0 || a.z0 - b.z0);
    expect(exported).toHaveLength(expected.length);
    for (let i = 0; i < expected.length; i++) {
      const a = exported[i]!;
      const b = expected[i]!;
      expect(a.x0).toBeCloseTo(b.x0, 3);
      expect(a.x1).toBeCloseTo(b.x1, 3);
      expect(a.y0).toBeCloseTo(b.y0, 3);
      expect(a.y1).toBeCloseTo(b.y1, 3);
      expect(a.z0).toBeCloseTo(b.z0, 3);
      expect(a.z1).toBeCloseTo(b.z1, 3);
    }
  });

  it('reexportar o mesmo projeto dá os mesmos GUIDs', () => {
    const p = projetoCortinaPorta4();
    const a = projectIfcComAvisos(p, TS, 'pt').texto;
    const b = projectIfcComAvisos(p, TS, 'pt').texto;
    expect(guids(b)).toEqual(guids(a));
    expect(b).toBe(a);
  });

  it('avisa nos sete idiomas quando montante, painel ou esquadria não pode ser exportado', () => {
    const p = projetoCortinaPorta4();
    const mesh = {
      positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1],
      indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
    };
    const geo: IfcGeometry = {
      walls: [],
      openings: [],
      floors: [],
      slabs: [],
      roofs: [],
      stairs: [],
      curtains: {
        prototypes: [
          { proto: 0, papel: 0, typeId: 'mul_ret_50x100', materialId: 'mat_aluminio', mesh },
          { proto: 1, papel: 1, typeId: 'pnl_vidro_10', materialId: 'mat_vidro', mesh },
        ],
        walls: [
          {
            wallId: 'ct1',
            footprint: [[{ x: 0, y: -0.05 }, { x: 3.6, y: -0.05 }, { x: 3.6, y: 0.05 }, { x: 0, y: 0.05 }]],
            instances: [
              { proto: 99, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] },
              { proto: 0, matrix: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] },
              { proto: 1, matrix: [NaN, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] },
            ],
            openings: [
              { openingId: 'cortina-esq|ct1|0|0', typeId: 'ot_inexistente', kind: 'door', center: { x: 1.8, y: 0 }, u: { x: 1, y: 0 }, width: 3.2, height: 2.1, sillZ: 0, thickness: 0.1, parts: [] },
            ],
            quantities: { length: 3.6, grossArea: 8.64, glassArea: 0, solidArea: 0, mullionLength: 0 },
          },
        ],
      },
    };
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const avisos: string[] = [];
      exportIfc(p, geo, { avisos, lang, timestamp: '2026-01-01T00:00:00' });
      expect(avisos, lang).toHaveLength(4);
      expect(avisos.every((a) => a.includes('Cortina teste')), lang).toBe(true);
      expect(avisos.every((a) => !a.includes('io_ifc_curtain')), lang).toBe(true);
    }
  });
});
