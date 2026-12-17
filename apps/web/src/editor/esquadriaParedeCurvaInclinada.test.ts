import { describe, expect, it } from 'vitest';
import { computeSection, levelFrames, openingGeometry, resolveLevel } from '@hestia/engine';
import { exportIfc } from '@hestia/io';
import { ProjectStore, createEmptyProject, makeWall, type Layer, type Opening, type Project } from '@hestia/model';
import { ifcGeometryOf } from './ifcExport.ts';

/*
 * 0.3.0: porta e janela em parede curva E inclinada. Vão (geometria do furo), corte e IFC (vazio, preenchimento e peças).
 * Parede de 6 m, sag 1,5 (R = 3,75), inclinação 15°; a janela fica no centro e a porta a 1,2 m da ponta.
 */
const camada: Layer = { function: 'structure', materialId: 'mat_concreto', thickness: 0.2, wraps: false };

function projeto(sag: number, tilt: number): Project {
  const base = createEmptyProject();
  base.wallTypes.wt_t = { ...base.wallTypes.wt_alv14!, id: 'wt_t', name: 'T', code: 'T', layers: [camada] };
  base.openingTypes.ot_jan = { ...base.openingTypes.ot_j120!, id: 'ot_jan', width: 1.2, height: 1.0, sill: 1.0 };
  base.openingTypes.ot_por = { ...base.openingTypes.ot_p80!, id: 'ot_por', width: 0.9, height: 2.1, sill: 0 };
  const s = new ProjectStore(base);
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_t', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, ...(sag ? { sag } : {}), ...(tilt ? { tilt } : {}) }) });
  const o = (id: string, kind: 'door' | 'window', typeId: string, offset: number): Opening => ({ id, kind, typeId, hostId: 'w1', offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' });
  s.exec({ type: 'addOpening', opening: o('j1', 'window', 'ot_jan', 3.6) });
  s.exec({ type: 'addOpening', opening: o('p1', 'door', 'ot_por', 1.2) });
  return s.project;
}

describe('geometria do vão em parede curva e inclinada', () => {
  it('o furo de cada esquadria tem a largura do tipo e fica sobre a parede, no arco', () => {
    const p = projeto(1.5, 15);
    const f = levelFrames(p, 'lv_0').find((x) => x.wall.id === 'w1')!;
    expect(f.arc).toBeDefined();
    const j = openingGeometry(p, p.elements.j1 as Opening, f);
    const d = openingGeometry(p, p.elements.p1 as Opening, f);
    expect(j.roughWidth).toBeGreaterThanOrEqual(1.2);
    expect(j.roughWidth).toBeLessThan(1.4);
    expect(d.roughWidth).toBeGreaterThanOrEqual(0.9);
    expect(d.roughWidth).toBeLessThan(1.1);
    // O centro do vão cai no eixo curvo: distância ao centro do arco igual ao raio.
    for (const g of [j, d]) expect(Math.hypot(g.center.x - f.arc!.center.x, g.center.y - f.arc!.center.y)).toBeCloseTo(f.arc!.radius, 1);
    // Os dois vãos entram no corte do sólido (plano inclinado) e não se sobrepõem.
    const rw = resolveLevel(p, 'lv_0').walls.w1!;
    expect(rw.tiltCuts).toHaveLength(2);
    expect(j.offset - j.roughWidth / 2).toBeGreaterThan(d.offset + d.roughWidth / 2);
  });

  it('a área do vão no corte é a do tipo: janela 1,2 x 1,0 e porta 0,9 x 2,1 na parede curva e inclinada', () => {
    const p = projeto(1.5, 15);
    const rw = resolveLevel(p, 'lv_0').walls.w1!;
    const areas = rw.tiltCuts!.map((c) => (2 * c.halfW) * (c.z1 - c.z0));
    const larguras = rw.tiltCuts!.map((c) => 2 * c.halfW).sort();
    expect(larguras[0]!).toBeGreaterThanOrEqual(0.9 - 1e-9);
    expect(larguras[1]!).toBeGreaterThanOrEqual(1.2 - 1e-9);
    for (const a of areas) expect(a).toBeGreaterThan(0.9);
    const soma = areas.reduce((x, y) => x + y, 0);
    expect(soma).toBeGreaterThanOrEqual(1.2 + 1.89 - 1e-9);
    expect(soma).toBeLessThan((1.2 + 1.89) * 1.25);
  });
});

describe('corte de parede curva e inclinada', () => {
  const vaosDoCorte = (sag: number, tilt: number) => {
    const p = projeto(sag, tilt);
    const f = levelFrames(p, 'lv_0').find((x) => x.wall.id === 'w1')!;
    const g = openingGeometry(p, p.elements.j1 as Opening, f);
    const r = computeSection(p, { a: { x: g.center.x, y: g.center.y - 4 }, b: { x: g.center.x, y: g.center.y + 4 }, depth: 4 });
    return r.openings.filter((o) => Math.abs(o.z0 - 1) < 1e-6);
  };

  it('o corte transversal pelo vão lista a esquadria com as cotas do tipo, como na parede só curva', () => {
    const ci = vaosDoCorte(1.5, 15);
    const curva = vaosDoCorte(1.5, 0);
    expect(curva.length).toBeGreaterThan(0);
    expect(ci.length).toBe(curva.length);
    expect(ci[0]!.z0).toBeCloseTo(1.0, 6);
    // 15°: o topo do vão sobe 1,0·cosθ + deslocamento do corte inclinado (≈ 1,9659), como na parede só inclinada.
    expect(ci[0]!.z1).toBeCloseTo(1.9659, 3);
    expect(curva[0]!.z1).toBeCloseTo(2.0, 6);
  });
});

describe('IFC de parede curva e inclinada', () => {
  const texto = (p: Project): string => exportIfc(p, ifcGeometryOf(p), { timestamp: '2026-01-01T00:00:00' });
  const conta = (t: string, tipo: string): number => (t.match(new RegExp(`=${tipo}\\(`, 'g')) ?? []).length;

  it('cada esquadria gera vazio, relação de vazio, preenchimento e a peça (porta e janela)', () => {
    const t = texto(projeto(1.5, 15));
    expect(conta(t, 'IFCOPENINGELEMENT')).toBe(2);
    expect(conta(t, 'IFCRELVOIDSELEMENT')).toBe(2);
    expect(conta(t, 'IFCRELFILLSELEMENT')).toBe(2);
    expect(conta(t, 'IFCDOOR')).toBe(1);
    expect(conta(t, 'IFCWINDOW')).toBe(1);
  });

  it('a parede curva e inclinada sai em Brep e a mesma esquadria gera o mesmo número de entidades que em parede só curva', () => {
    const ci = texto(projeto(1.5, 15));
    const curva = texto(projeto(1.5, 0));
    expect(ci).toContain('IFCFACETEDBREP');
    for (const tipo of ['IFCOPENINGELEMENT', 'IFCRELVOIDSELEMENT', 'IFCRELFILLSELEMENT', 'IFCDOOR', 'IFCWINDOW']) expect(conta(ci, tipo), tipo).toBe(conta(curva, tipo));
  });
});
