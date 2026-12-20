import { describe, expect, it } from 'vitest';
import {
  beamProfileDims,
  beamSectionArea,
  beamLength,
  columnSectionArea,
  collectStructuralModel,
  columnSectionProperties,
  createEmptyProject,
  beamSectionPerimeter,
  beamSectionProperties,
  footingProperties,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makeSlab,
  makeWall,
  materialMechanical,
  materialStructuralProps,
  PLUGIN_FIELDS,
  pluginFieldsOf,
  runDeclarativeChecks,
  buildSchedule,
  findBeamType,
  findColumnType,
  type Beam,
  type Material,
  type Project,
} from './index.ts';

const near = (actual: number, expected: number, digits = 9): void => expect(actual).toBeCloseTo(expected, digits);

describe('material fisico dos materiais padrão', () => {
  it('preenche os valores de referência (concreto C25, aço 200 GPa, madeira, vidro etc.)', () => {
    const p = createEmptyProject();
    expect(p.materials.mat_concreto?.fisico).toEqual({
      densidade: 2400,
      resistenciaCompressao: 25,
      resistenciaTracao: 2.5,
      moduloElasticidade: 28000,
      condutividade: 1.7,
      dilatacao: 1e-5,
    });
    expect(p.materials.mat_aco?.fisico).toEqual({
      densidade: 7850,
      resistenciaCompressao: 250,
      resistenciaTracao: 400,
      moduloElasticidade: 200000,
      condutividade: 50,
      dilatacao: 1.2e-5,
    });
    expect(p.materials.mat_madeira?.fisico?.moduloElasticidade).toBe(9500);
    expect(p.materials.mat_vidro?.fisico?.moduloElasticidade).toBe(70000);
    expect(p.materials.mat_vidro_fume?.fisico?.densidade).toBe(2500);
    for (const m of Object.values(p.materials)) {
      expect(m.fisico, m.id).toBeDefined();
      for (const [k, v] of Object.entries(m.fisico!)) expect(Number.isFinite(v), `${m.id}.${k}`).toBe(true);
    }
  });

  it('materialMechanical/materialStructuralProps normalizam com null para ausente ou inválido', () => {
    const m = createEmptyProject().materials.mat_concreto!;
    const mech = materialMechanical(m);
    expect(mech.densidade).toBe(2400);
    expect(mech.moduloElasticidade).toBe(28000);
    expect(mech.moduloElasticidadePa).toBe(28_000_000_000);
    expect(mech.pesoEspecifico).toBeCloseTo((2400 * 9.80665) / 1000, 9);
    expect(mech.informado).toBe(true);
    expect(materialStructuralProps(m)).toEqual(mech);

    const vazio = materialMechanical({});
    expect(vazio).toMatchObject({
      densidade: null, resistenciaCompressao: null, resistenciaTracao: null, moduloElasticidade: null,
      moduloElasticidadePa: null, condutividade: null, dilatacao: null, pesoEspecifico: null, informado: false,
    });
    expect(materialMechanical(undefined).informado).toBe(false);
    expect(materialMechanical(null).densidade).toBeNull();

    const invalido = materialMechanical({
      fisico: { densidade: NaN, resistenciaCompressao: -5, moduloElasticidade: Infinity, condutividade: 0, dilatacao: 0 },
    });
    expect(invalido.densidade).toBeNull();
    expect(invalido.resistenciaCompressao).toBeNull();
    expect(invalido.moduloElasticidade).toBeNull();
    expect(invalido.condutividade).toBeNull();
    expect(invalido.dilatacao).toBe(0);
    expect(invalido.informado).toBe(true);
  });
});

describe('propriedades de seção (structuralProps)', () => {
  it('retângulo: Ix = b·h³/12, Wx = b·h²/6, raios por sqrt(I/A)', () => {
    const s = columnSectionProperties({ shape: 'rect', width: 0.2, depth: 0.4 });
    expect(s.area).toBeCloseTo(0.08, 12);
    expect(s.ix).toBeCloseTo((0.2 * 0.4 ** 3) / 12, 12);
    expect(s.iy).toBeCloseTo((0.4 * 0.2 ** 3) / 12, 12);
    expect(s.wx).toBeCloseTo((0.2 * 0.4 ** 2) / 6, 12);
    expect(s.wy).toBeCloseTo((0.4 * 0.2 ** 2) / 6, 12);
    expect(s.rx).toBeCloseTo(Math.sqrt(s.ix / s.area), 12);
    expect(s.ry).toBeCloseTo(Math.sqrt(s.iy / s.area), 12);
  });

  it('círculo: I = π·d⁴/64, W = π·d³/32, r = d/4', () => {
    const s = columnSectionProperties({ shape: 'round', width: 0.3, depth: 0.3 });
    expect(s.area).toBeCloseTo((Math.PI * 0.3 ** 2) / 4, 12);
    expect(s.ix).toBeCloseTo((Math.PI * 0.3 ** 4) / 64, 12);
    expect(s.iy).toBeCloseTo(s.ix, 12);
    expect(s.wx).toBeCloseTo((Math.PI * 0.3 ** 3) / 32, 12);
    expect(s.wy).toBeCloseTo(s.wx, 12);
    expect(s.rx).toBeCloseTo(0.075, 12);
    expect(s.ry).toBeCloseTo(0.075, 12);
  });

  it('pilar I: área igual a columnSectionArea e inércias por mesas + alma', () => {
    const p = createEmptyProject();
    const t = findColumnType(p, 'ct_steel_w250');
    const s = columnSectionProperties(t);
    expect(s.area).toBeCloseTo(columnSectionArea(t), 12);
    const fw = t.width;
    const d = t.depth;
    const tf = t.flangeThickness!;
    const tw = t.webThickness!;
    const webH = d - 2 * tf;
    const flangeDist = d / 2 - tf / 2;
    const ix = 2 * ((fw * tf ** 3) / 12 + fw * tf * flangeDist ** 2) + (tw * webH ** 3) / 12;
    const iy = 2 * ((tf * fw ** 3) / 12) + (webH * tw ** 3) / 12;
    expect(s.ix).toBeCloseTo(ix, 12);
    expect(s.iy).toBeCloseTo(iy, 12);
    expect(s.wx).toBeCloseTo(ix / (d / 2), 12);
    expect(s.wy).toBeCloseTo(iy / (fw / 2), 12);
    expect(s.rx).toBeCloseTo(Math.sqrt(ix / s.area), 12);
    expect(s.ry).toBeCloseTo(Math.sqrt(iy / s.area), 12);
  });

  it('viga retangular e I: consistem com beamSectionArea/beamProfileDims', () => {
    const p = createEmptyProject();
    const rect = findBeamType(p, 'bt_conc_15x40');
    const sr = beamSectionProperties(rect);
    expect(sr.area).toBeCloseTo(beamSectionArea(rect), 12);
    expect(sr.ix).toBeCloseTo((rect.width * rect.depth ** 3) / 12, 12);
    expect(sr.wx).toBeCloseTo((rect.width * rect.depth ** 2) / 6, 12);
    expect(beamSectionPerimeter(rect)).toBeCloseTo(2 * (rect.width + rect.depth), 12);

    const i = findBeamType(p, 'bt_steel_w310');
    const si = beamSectionProperties(i);
    expect(si.area).toBeCloseTo(beamSectionArea(i), 12);
    const { fw, tf, tw } = beamProfileDims(i, i.depth);
    const d = i.depth;
    const webH = d - 2 * tf;
    const flangeDist = d / 2 - tf / 2;
    const ix = 2 * ((fw * tf ** 3) / 12 + fw * tf * flangeDist ** 2) + (tw * webH ** 3) / 12;
    const iy = 2 * ((tf * fw ** 3) / 12) + (webH * tw ** 3) / 12;
    expect(si.ix).toBeCloseTo(ix, 12);
    expect(si.iy).toBeCloseTo(iy, 12);
    expect(si.wx).toBeCloseTo(ix / (d / 2), 12);
    expect(si.wy).toBeCloseTo(iy / (fw / 2), 12);
    expect(beamSectionPerimeter(i)).toBeCloseTo(4 * fw - 2 * tw + 2 * d, 12);
  });

  it('viga T assimétrica: centróide composto, módulo mínimo e área igual a beamSectionArea', () => {
    const t = { shape: 't-section' as const, width: 0.4, depth: 0.5, flangeWidth: 0.4, flangeThickness: 0.1, webThickness: 0.12 };
    const s = beamSectionProperties(t);
    expect(s.area).toBeCloseTo(beamSectionArea(t), 12);
    const Af = 0.4 * 0.1;
    const Aw = 0.12 * 0.4;
    const ybar = (Af * 0.45 + Aw * 0.2) / (Af + Aw);
    const ix = (0.4 * 0.1 ** 3) / 12 + Af * (0.45 - ybar) ** 2 + (0.12 * 0.4 ** 3) / 12 + Aw * (0.2 - ybar) ** 2;
    const iy = (0.1 * 0.4 ** 3) / 12 + (0.4 * 0.12 ** 3) / 12;
    expect(s.ix).toBeCloseTo(ix, 12);
    expect(s.iy).toBeCloseTo(iy, 12);
    expect(s.wx).toBeCloseTo(ix / Math.max(ybar, 0.5 - ybar), 12);
    expect(s.wy).toBeCloseTo(iy / 0.2, 12);
    expect(s.rx).toBeCloseTo(Math.sqrt(ix / s.area), 12);
    expect(s.ry).toBeCloseTo(Math.sqrt(iy / s.area), 12);
    expect(beamSectionPerimeter(t)).toBeCloseTo(2 * (0.4 + 0.5), 12);
  });

  it('sapata: área da base, volume e inércia da base retangular', () => {
    const f = footingProperties({ width: 1.5, length: 1.5, thickness: 0.5 });
    expect(f.area).toBeCloseTo(2.25, 12);
    expect(f.volume).toBeCloseTo(1.125, 12);
    expect(f.ix).toBeCloseTo((1.5 * 1.5 ** 3) / 12, 12);
    expect(f.iy).toBeCloseTo((1.5 * 1.5 ** 3) / 12, 12);
    expect(f.wx).toBeCloseTo((1.5 * 1.5 ** 2) / 6, 12);
    expect(f.wy).toBeCloseTo((1.5 * 1.5 ** 2) / 6, 12);
    expect(f.rx).toBeCloseTo(1.5 / Math.sqrt(12), 12);

    const r = footingProperties({ width: 2, length: 1, thickness: 0.4 });
    expect(r.area).toBeCloseTo(2, 12);
    expect(r.volume).toBeCloseTo(0.8, 12);
    expect(r.ix).toBeCloseTo((2 * 1 ** 3) / 12, 12);
    expect(r.iy).toBeCloseTo((1 * 2 ** 3) / 12, 12);
  });
});

function projetoEstrutural(): Project {
  const p = createEmptyProject();
  const c1 = makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3, mark: 'P1', rotation: 0.2 });
  const c2 = makeColumn({ id: 'c2', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 4, y: 1 }, height: 2, mark: 'P2' });
  const b1 = makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 1, y: 2 }, b: { x: 5, y: 2 }, mark: 'V1' });
  const b2 = makeBeam({
    id: 'b2', typeId: 'bt_steel_w310', levelId: 'lv_0', a: { x: 5, y: 2 }, b: { x: 10, y: 2 }, sag: 0.2,
    zOffset: -0.045, mark: 'V2',
  });
  const f1 = makeFooting({
    id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 1, y: 2 },
    eccentricityX: 0.2, eccentricityY: 0.1, columnId: 'c1', mark: 'S1',
  });
  const w1 = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3, mark: 'PA1' });
  const s1 = makeSlab({
    id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', heightOffset: 0.3,
    boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], mark: 'LJ1',
  });
  Object.assign(p.elements, {
    c1: { ...c1, order: 1 }, c2: { ...c2, order: 2 }, b1: { ...b1, order: 3 }, b2: { ...b2, order: 4 },
    f1: { ...f1, order: 5 }, w1: { ...w1, order: 6 }, s1: { ...s1, order: 7 },
  });
  return p;
}

describe('pluginFields estruturais e integração com checks/schedules', () => {
  it('expõe campos de pilar, viga e sapata coerentes com as propriedades', () => {
    const p = projetoEstrutural();
    const col = pluginFieldsOf(p, p.elements.c1!);
    expect(col).toMatchObject({
      id: 'c1', kind: 'column', mark: 'P1', levelId: 'lv_0', levelName: p.levels.find((l) => l.id === 'lv_0')?.name,
      typeId: 'ct_conc_20x40', typeName: 'Pilar Concreto 20×40 cm', typeCode: 'PL-01',
      material: 'Concreto', materialId: 'mat_concreto', cost: 420, rotation: 0.2,
    });
    near(col.height as number, 3);
    near(col.sectionArea as number, 0.08);
    near(col.perimeter as number, 1.2);
    near(col.area as number, 3.6);
    near(col.volume as number, 0.24);
    near(col.sectionIx as number, (0.2 * 0.4 ** 3) / 12, 5);
    near(col.sectionIy as number, (0.4 * 0.2 ** 3) / 12, 5);
    near(col.sectionWx as number, (0.2 * 0.4 ** 2) / 6, 5);
    near(col.sectionWy as number, (0.4 * 0.2 ** 2) / 6, 5);
    near(col.sectionRx as number, Math.sqrt((0.4 ** 2) / 12), 5);
    for (const k of PLUGIN_FIELDS.column!) expect(col).toHaveProperty(k);

    const beam = pluginFieldsOf(p, p.elements.b1!);
    expect(beam).toMatchObject({
      id: 'b1', kind: 'beam', mark: 'V1', typeId: 'bt_conc_15x40',
      typeName: 'Viga Concreto 15×40 cm', typeCode: 'VG-01', material: 'Concreto', materialId: 'mat_concreto', cost: 340,
    });
    near(beam.length as number, 4);
    near(beam.width as number, 0.15);
    near(beam.depth as number, 0.4);
    near(beam.sectionArea as number, 0.06);
    near(beam.perimeter as number, 1.1);
    near(beam.area as number, 4.4);
    near(beam.volume as number, 0.24);
    near(beam.sectionIx as number, (0.15 * 0.4 ** 3) / 12, 5);
    near(beam.sectionWx as number, (0.15 * 0.4 ** 2) / 6, 5);
    for (const k of PLUGIN_FIELDS.beam!) expect(beam).toHaveProperty(k);

    const beam2 = pluginFieldsOf(p, p.elements.b2!);
    near(beam2.length as number, beamLength(p.elements.b2 as Beam), 5);
    near(beam2.depth as number, 0.31);
    near(beam2.sag as number, 0.2);
    expect(beam2.materialId).toBe('mat_aco');

    const foot = pluginFieldsOf(p, p.elements.f1!);
    expect(foot).toMatchObject({
      id: 'f1', kind: 'footing', mark: 'S1', typeId: 'ft_iso_100x100', typeName: 'Sapata Isolada 100×100×40 cm',
      typeCode: 'SP-01', material: 'Concreto', materialId: 'mat_concreto', cost: 650,
      rotation: 0, eccentricityX: 0.2, eccentricityY: 0.1, columnId: 'c1',
    });
    near(foot.width as number, 1);
    near(foot.length as number, 1);
    near(foot.thickness as number, 0.4);
    near(foot.area as number, 1);
    near(foot.volume as number, 0.4);
    near(foot.sectionIx as number, 1 / 12, 5);
    near(foot.sectionWx as number, 1 / 6, 5);
    near(foot.sectionRx as number, 1 / Math.sqrt(12), 5);
    for (const k of PLUGIN_FIELDS.footing!) expect(foot).toHaveProperty(k);
  });

  it('checks declarativos funcionam sobre column/beam/footing', () => {
    const p = projetoEstrutural();
    const check = {
      pluginId: 'dev.t', id: 'viga-curta', severity: 'warning' as const, applyTo: 'beam',
      rule: { '>=': [{ var: 'length' }, 5] }, message: 'Viga {mark} com {length} m abaixo do mínimo.',
    };
    const { issues, errors } = runDeclarativeChecks(p, [check]);
    expect(errors).toEqual([]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ elementId: 'b1', severity: 'warning' });
    expect(issues[0]!.message).toContain('Viga V1 com 4 m');

    const footingCheck = {
      pluginId: 'dev.t', id: 'sapata-volume', severity: 'error' as const, applyTo: 'footing',
      rule: { '>=': [{ var: 'volume' }, 1] }, message: 'Sapata {mark} pequena ({volume} m³).',
    };
    const r2 = runDeclarativeChecks(p, [footingCheck]);
    expect(r2.errors).toEqual([]);
    expect(r2.issues.map((i) => i.elementId)).toEqual(['f1']);
  });

  it('schedules somam volume/quantidades de pilares e sapatas', () => {
    const p = projetoEstrutural();
    const t = buildSchedule(p, {
      pluginId: 'dev.t', id: 'pilares', title: 'Pilares', source: 'column',
      columns: [
        { key: 'n', title: 'Qtd', expr: 1, total: 'count' },
        { key: 'v', title: 'Volume', expr: { var: 'volume' }, unit: 'm³', total: 'sum' },
        { key: 'a', title: 'Seção', expr: { var: 'sectionArea' }, unit: 'm²', total: 'sum' },
      ],
    });
    expect(t.errors).toBe(0);
    expect(t.rows).toHaveLength(2);
    const totalVolume = t.rows.reduce((s, r) => s + (r.cells[1] as number), 0);
    near(totalVolume, 0.24 + 0.18);
    expect(t.totals).toEqual([2, 0.42, 0.17]);

    const ft = buildSchedule(p, {
      pluginId: 'dev.t', id: 'sapatas', title: 'Sapatas', source: 'footing', filter: { '>': [{ var: 'area' }, 0.5] },
      columns: [{ key: 'mark', title: 'Marca', expr: { var: 'mark' } }, { key: 'v', title: 'Volume', expr: { var: 'volume' }, unit: 'm³', total: 'sum' }],
    });
    expect(ft.rows.map((r) => r.cells)).toEqual([['S1', 0.4]]);
    expect(ft.totals).toEqual([null, 0.4]);
  });
});

describe('collectStructuralModel', () => {
  it('extrai nós, barras, placas e sapatas sem alterar o projeto', () => {
    const p = projetoEstrutural();
    const antes = JSON.stringify(p);
    const m = collectStructuralModel(p);
    expect(JSON.stringify(p)).toBe(antes);
    expect(m.counts).toEqual({ nodes: 7, bars: 4, plates: 2, footings: 1 });

    // Duas vigas compartilham a extremidade em (5, 2, -0.2): um nó só; pilar tem base/topo em z diferentes.
    const c1 = m.bars.find((b) => b.id === 'c1')!;
    expect(c1.kind).toBe('column');
    expect(c1.a).toMatchObject({ x: 1, y: 2, z: 0 });
    expect(c1.b).toMatchObject({ x: 1, y: 2, z: 3 });
    near(c1.length, 3);
    near(c1.section.area, 0.08);
    near(c1.section.ix, (0.2 * 0.4 ** 3) / 12);
    expect(c1.materialId).toBe('mat_concreto');
    expect(c1.materialName).toBe('Concreto');
    expect(c1.mechanical.moduloElasticidade).toBe(28000);
    expect(c1.rotation).toBe(0.2);
    expect(c1.typeCode).toBe('PL-01');

    const b1 = m.bars.find((b) => b.id === 'b1')!;
    expect(b1.kind).toBe('beam');
    near(b1.a.z, -0.2);
    near(b1.b.z, -0.2);
    near(b1.length, 4);
    near(b1.section.area, 0.06);
    const b2 = m.bars.find((b) => b.id === 'b2')!;
    expect(b2.nodeA).toBe(b1.nodeB);
    near(b2.length, beamLength(p.elements.b2 as Beam));
    expect(b2.length).toBeGreaterThan(5);
    near(b2.sag, 0.2);
    expect(b2.materialId).toBe('mat_aco');
    expect(b2.mechanical.moduloElasticidade).toBe(200000);

    const wall = m.plates.find((pl) => pl.elementId === 'w1')!;
    expect(wall.kind).toBe('wall');
    if (wall.kind === 'wall') {
      expect(wall.a).toMatchObject({ x: 0, y: 0, z: 0 });
      expect(wall.b).toMatchObject({ x: 4, y: 0, z: 0 });
      near(wall.height, 3);
      near(wall.z0, 0);
      near(wall.z1, 3);
      near(wall.thickness, 0.14);
      near(wall.fullThickness, 0.184);
      near(wall.area, 12);
      expect(wall.materialId).toBe('mat_bloco14');
      expect(wall.mechanical.moduloElasticidade).toBe(8000);
    }

    const slab = m.plates.find((pl) => pl.elementId === 's1')!;
    expect(slab.kind).toBe('slab');
    if (slab.kind !== 'wall') {
      near(slab.thickness, 0.12);
      near(slab.fullThickness, 0.12);
      near(slab.area, 12);
      near(slab.z1, 0.3);
      near(slab.z0, 0.18);
      expect(slab.boundary).toHaveLength(4);
      expect(slab.slope).toBeNull();
      expect(slab.materialId).toBe('mat_concreto');
    }

    const f1 = m.footings[0]!;
    expect(f1).toMatchObject({ id: 'f1', kind: 'footing', columnId: 'c1', materialId: 'mat_concreto' });
    near(f1.x, 1.2);
    near(f1.y, 2.1);
    near(f1.z0, -0.4);
    near(f1.z1, 0);
    near(f1.props.area, 1);
    near(f1.props.volume, 0.4);
    expect(f1.mechanical.densidade).toBe(2400);
  });

  it('projeto vazio devolve listas vazias e tipos de material opcionais continuam sem fisico', () => {
    const m = collectStructuralModel(createEmptyProject());
    expect(m).toMatchObject({ counts: { nodes: 0, bars: 0, plates: 0, footings: 0 } });
    const semFisico: Material = {
      id: 'mat_antigo', name: 'Antigo', color: '#ffffff', hatch: 'none', gloss: 0.1, opacity: 1, cost: 0, unit: 'm2',
    };
    expect(semFisico.fisico).toBeUndefined();
    expect(materialMechanical(semFisico).informado).toBe(false);
  });

  it('expõe a flag `estrutural` em barras, placas e sapatas (elemento ou tipo)', () => {
    const p = createEmptyProject();
    p.wallTypes['wt_alv14'] = { ...p.wallTypes['wt_alv14']!, estrutural: true };
    p.slabTypes['ls_mac12'] = { ...p.slabTypes['ls_mac12']!, estrutural: true };
    p.floorTypes['ft_laje12'] = { ...p.floorTypes['ft_laje12']!, estrutural: true };
    Object.assign(p.elements, {
      c: { ...makeColumn({ id: 'c', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1, estrutural: true },
      b: { ...makeBeam({ id: 'b', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }), order: 2 },
      f: { ...makeFooting({ id: 'f', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 3, estrutural: true },
      w: { ...makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }), order: 4 },
      s: { ...makeSlab({ id: 's', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }] }), order: 5 },
      fl: { ...makeFloor({ id: 'fl', typeId: 'ft_laje12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }] }), order: 6 },
    });
    const m = collectStructuralModel(p);
    expect(m.bars.find((x) => x.id === 'c')?.estrutural).toBe(true);
    expect(m.bars.find((x) => x.id === 'b')?.estrutural).toBe(false);
    expect(m.footings.find((x) => x.id === 'f')?.estrutural).toBe(true);
    expect(m.plates.find((x) => x.elementId === 'w')?.estrutural).toBe(true);
    expect(m.plates.find((x) => x.elementId === 's')?.estrutural).toBe(true);
    expect(m.plates.find((x) => x.elementId === 'fl')?.estrutural).toBe(true);
  });
});
