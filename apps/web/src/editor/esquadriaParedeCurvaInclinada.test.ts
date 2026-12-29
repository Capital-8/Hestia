import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { computeSection, frameOfWall, levelFrames, openingGeometry, resolveLevel } from '@hestia/engine';
import { caixasEPrismasDaAbertura } from '../../../../packages/render/src/model3d/aberturas3d.ts';
import { exportIfc } from '@hestia/io';
import { ifcGuid } from '../../../../packages/io/src/ifc/ifcGuid.ts';
import { ProjectStore, createEmptyProject, makeWall, view3dOf, type Layer, type Opening, type Project } from '@hestia/model';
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

  it('a parede curva e inclinada sai em malha triangulada e a mesma esquadria gera o mesmo número de entidades que em parede só curva', () => {
    const ci = texto(projeto(1.5, 15));
    const curva = texto(projeto(1.5, 0));
    expect(ci).toContain('IFCTRIANGULATEDFACESET');
    expect(ci).not.toContain('IFCFACETEDBREP');
    for (const tipo of ['IFCOPENINGELEMENT', 'IFCRELVOIDSELEMENT', 'IFCRELFILLSELEMENT', 'IFCDOOR', 'IFCWINDOW']) expect(conta(ci, tipo), tipo).toBe(conta(curva, tipo));
  });

  /** Pontos (x, y, z) dos sólidos do corpo da esquadria `guid`, no sistema local do vão. */
  function pontosDoCorpo(t: string, guid: string): number[][] {
    const mapa = new Map<string, string>();
    for (const m of t.matchAll(/^#(\d+)\s*=\s*(.*)$/gm)) mapa.set(m[1]!, m[2]!);
    const raiz = [...mapa].find(([, c]) => c.includes(`'${guid}'`))![1];
    const forma = [...raiz.matchAll(/#(\d+)/g)].map((m) => m[1]!).find((id) => mapa.get(id)?.startsWith('IFCPRODUCTDEFINITIONSHAPE'))!;
    const vistos = new Set<string>();
    const pilha = [forma];
    const pts: number[][] = [];
    while (pilha.length) {
      const id = pilha.pop()!;
      if (vistos.has(id)) continue;
      vistos.add(id);
      const corpo = mapa.get(id)!;
      if (corpo.startsWith('IFCGEOMETRICREPRESENTATIONCONTEXT')) continue;
      const pt = /^IFCCARTESIANPOINT\(\(([-\d.E+]+),([-\d.E+]+),([-\d.E+]+)\)\)/.exec(corpo);
      if (pt) pts.push([Number(pt[1]), Number(pt[2]), Number(pt[3])]);
      if (corpo.startsWith('IFCCARTESIANPOINTLIST3D(')) {
        for (const m of corpo.matchAll(/\(([-\d.E+]+),([-\d.E+]+),([-\d.E+]+)\)/g)) pts.push([Number(m[1]), Number(m[2]), Number(m[3])]);
      }
      for (const m of corpo.matchAll(/#(\d+)/g)) pilha.push(m[1]!);
    }
    return pts;
  }

  it('as peças da janela e o vazio saem como sólidos facetados curvos que acompanham o arco', () => {
    const t = texto(projeto(1.5, 0));
    const pts = pontosDoCorpo(t, ifcGuid('window:j1'));
    expect(pts.length).toBeGreaterThan(100);
    const ys = pts.map((q) => q[1]!);
    // Janela de 1,2 m em arco de 3,75 m de raio: a flecha entre o centro e as ombreiras passa de 3 cm (caixa reta seria 0).
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.2 + 0.03);
    const vazio = pontosDoCorpo(t, ifcGuid('void:j1'));
    const yv = vazio.map((q) => q[1]!);
    expect(Math.max(...yv) - Math.min(...yv)).toBeGreaterThan(0.22 + 0.03);
    expect(conta(t, 'IFCTRIANGULATEDFACESET')).toBeGreaterThan(conta(texto(projeto(0, 0)), 'IFCTRIANGULATEDFACESET'));
  });

  it('na parede curva e inclinada a peça também sai curva', () => {
    const t = texto(projeto(1.5, 15));
    const pts = pontosDoCorpo(t, ifcGuid('window:j1'));
    const ys = pts.map((q) => q[1]!);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.2 + 0.03);
    // A coincidência com o 3D (inclinação e arco) é conferida no teste de caixa envolvente abaixo.
  });

  /** Caixa envolvente (mundo) das peças da esquadria no 3D. */
  function caixa3d(p: Project, id: string): { min: number[]; max: number[] } {
    const o = p.elements[id] as Opening;
    const a = caixasEPrismasDaAbertura(p, o, frameOfWall(p, 'w1')!, 0, 3, view3dOf(p))!;
    const v: THREE.Vector3[] = [];
    const cubo = new THREE.BoxGeometry(1, 1, 1);
    for (const c of a.caixas) {
      const m = new THREE.Matrix4().fromArray(c.matriz);
      const pos = cubo.getAttribute('position');
      for (let i = 0; i < pos.count; i++) v.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
    }
    for (const pr of a.prismas) {
      const pos = pr.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) v.push(new THREE.Vector3().fromBufferAttribute(pos, i));
    }
    return { min: [Math.min(...v.map((q) => q.x)), Math.min(...v.map((q) => q.y)), Math.min(...v.map((q) => q.z))], max: [Math.max(...v.map((q) => q.x)), Math.max(...v.map((q) => q.y)), Math.max(...v.map((q) => q.z))] };
  }

  it.each([[1.5, 15], [1.5, 0], [0, 15], [-1.5, -10]])('sag %f / tilt %f: a janela do IFC coincide com a do 3D (caixa envolvente em mundo, 3 mm)', (sag, tilt) => {
    const p = projeto(sag, tilt);
    const f = levelFrames(p, 'lv_0').find((x) => x.wall.id === 'w1')!;
    const g = openingGeometry(p, p.elements.j1 as Opening, f);
    const loc = pontosDoCorpo(texto(p), ifcGuid('window:j1'));
    const ang = Math.atan2(g.u.y, g.u.x);
    const mundo = loc.map(([x, y, z]) => x === undefined || y === undefined || z === undefined ? [0, 0, 0] : [g.center.x + x * Math.cos(ang) - y * Math.sin(ang), g.center.y + x * Math.sin(ang) + y * Math.cos(ang), g.sill + z]);
    const b3 = caixa3d(p, 'j1');
    const eixos = [0, 1, 2];
    for (const e of eixos) {
      expect(Math.min(...mundo.map((q) => q[e]!)), `min ${e}`).toBeCloseTo(b3.min[e]!, 2);
      expect(Math.max(...mundo.map((q) => q[e]!)), `max ${e}`).toBeCloseTo(b3.max[e]!, 2);
    }
  });
});
