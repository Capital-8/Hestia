import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import {
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  sectionLineOf,
  type ArmaduraDef,
  type Project,
  type SectionView,
} from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList } from '../section/build.ts';
import { COMPRIMENTO_MIN_PONTA_GANCHO_MM, opsDeArmadurasDaSecao } from '../section/armaduras.ts';
import { sectionPartsOf } from '../sheet/viewports.ts';
import { projetarArmaduras, type PlanoDeVista } from './index.ts';

function projetoVigaPele(): { p: Project; view: SectionView } {
  const p = createEmptyProject('Corte detalhado');
  p.beamTypes!['bt_conc_15x40'] = {
    ...p.beamTypes!['bt_conc_15x40']!,
    armadura: [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, recobrimentoMm: 25 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2, recobrimentoMm: 25 },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25 },
      { papel: 'pele', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20, recobrimentoMm: 25 },
    ] as ArmaduraDef[],
  };
  p.elements.b1 = {
    ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, zOffset: 3 }),
    order: 1,
  };
  const view: SectionView = { id: 'sv_viga', name: 'Corte da viga', kind: 'section', a: { x: 2, y: -2 }, b: { x: 2, y: 2 }, depth: 4 };
  p.views = [view];
  return { p, view };
}

function projetoSapataArranque(): Project {
  const p = createEmptyProject('Sapata com arranque');
  p.columnTypes!['ct_conc_20x40'] = {
    ...p.columnTypes!['ct_conc_20x40']!,
    armadura: [
      { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25 },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25 },
    ],
  };
  p.footingTypes!['ft_iso_150x150'] = {
    ...p.footingTypes!['ft_iso_150x150']!,
    armadura: [
      { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25 },
      { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25 },
      { papel: 'arranque', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, gancho: 90 },
    ],
  };
  p.elements.c1 = {
    ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }),
    order: 1,
  };
  p.elements.f1 = {
    ...makeFooting({ id: 'f1', typeId: 'ft_iso_150x150', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c1' }),
    order: 2,
  };
  return p;
}

describe('acabamento do desenho das armaduras nos cortes', () => {
  it('arranque da sapata aparece no corte longitudinal (plano no eixo) com pé, dobra e trecho vertical', () => {
    const p = projetoSapataArranque();
    const plano: PlanoDeVista = {
      origem: [0, 0, 0],
      direcao: [1, 0, 0],
      normal: [0, 1, 0],
      janela: { uMin: -1, uMax: 1, vMin: -0.6, vMax: 3.2 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    const arranques = r.linhas.filter((l) => l.papel === 'arranque' && l.estado === 'visivel');
    expect(arranques.length).toBeGreaterThanOrEqual(6);
    expect(arranques.every((l) => l.elementoKind === 'footing')).toBe(true);
    // Há trecho vertical (subida) e trechos do gancho/dobra no pé.
    const verticais = arranques.filter((l) => Math.abs(l.a.u - l.b.u) < 1e-6);
    const dobras = arranques.filter((l) => Math.abs(l.a.v - l.b.v) > 1e-4 || Math.abs(l.a.u - l.b.u) > 1e-4);
    expect(verticais.length).toBeGreaterThanOrEqual(1);
    expect(dobras.length).toBeGreaterThanOrEqual(2);
    for (const l of verticais) {
      expect(Math.min(l.a.v, l.b.v)).toBeLessThan(-0.4);
      expect(Math.max(l.a.v, l.b.v)).toBeCloseTo(2.96875, 4);
    }
    // O pé do arranque fica na cota da base da sapata com a malha (literal -0,44875 m).
    const vs = arranques.flatMap((l) => [l.a.v, l.b.v]);
    expect(Math.min(...vs)).toBeCloseTo(-0.44875, 4);
    expect(arranques.some((l) => Math.abs(l.a.v - l.b.v) > 1e-4 && Math.abs(l.a.u - l.b.u) > 1e-4)).toBe(true);
  });

  it('gancho do estribo a 135° no corte tem ponta reta com comprimento mínimo legível em papel', () => {
    const { p } = projetoVigaPele();
    // Mesmo referencial da vista de seção (a = (x=2, y=−2), b = (x=2, y=2)): u = y + 2.
    const plano: PlanoDeVista = {
      origem: [2, -2, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: 1.5, uMax: 2.5, vMin: 2.3, vMax: 3.2 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    const pontas = r.linhas.filter((l) => l.gancho?.ponta === true && l.gancho.anguloGraus === 135 && l.papel === 'estribo');
    expect(pontas).toHaveLength(2);
    // escala 1:50: a ponta real (5 cm) fica abaixo do mínimo legível em papel (7,5 cm) e é esticada
    const escala = 50;
    const minM = (COMPRIMENTO_MIN_PONTA_GANCHO_MM * escala) / 1000;
    expect(minM).toBeCloseTo(0.075, 9);
    const secao = computeSection(p, sectionLineOf(p, p.views[0]!));
    const ops = opsDeArmadurasDaSecao({
      project: p,
      section: secao,
      view: p.views[0],
      opts: { modo: 'sobrepor' },
      scale: escala,
      zoom: 300,
    });
    const estribos = ops.strokes.filter((s) => s.role === 'armadura:estribo');
    for (const prim of pontas) {
      const original = Math.hypot(prim.b.u - prim.a.u, prim.b.v - prim.a.v);
      expect(original).toBeCloseTo(0.05, 6);
      // Uma ponta do segmento original é mantida e a outra recua/avança para 0,075 m (comprimento literal em papel 1,5 mm × 50).
      const achada = estribos.some((s) => {
        if (s.pts.length !== 2) return false;
        const [q0, q1] = s.pts;
        const comp = Math.hypot(q1!.x - q0!.x, q1!.y - q0!.y);
        if (Math.abs(comp - minM) > 1e-6) return false;
        const perto = (q: { x: number; y: number }, px: number, py: number): boolean => Math.hypot(q.x - px, q.y - py) < 1e-6;
        const ancorada =
          perto(q0!, prim.a.u, prim.a.v) || perto(q0!, prim.b.u, prim.b.v) || perto(q1!, prim.a.u, prim.a.v) || perto(q1!, prim.b.u, prim.b.v);
        const dx = q1!.x - q0!.x;
        const dy = q1!.y - q0!.y;
        const colinear = Math.abs(dx * (prim.b.v - prim.a.v) - dy * (prim.b.u - prim.a.u)) < 1e-5;
        return ancorada && colinear;
      });
      expect(achada).toBe(true);
    }
  });

  it('pele em níveis separados é coerente no corte transversal (pontos) e no longitudinal (linhas)', () => {
    const { p } = projetoVigaPele();
    const transversal: PlanoDeVista = {
      origem: [2.5, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: -0.5, uMax: 0.5, vMin: 2.3, vMax: 3.2 },
      modo: 'corte',
    };
    const longitudinal: PlanoDeVista = {
      origem: [0, 0, 0],
      direcao: [1, 0, 0],
      normal: [0, 1, 0],
      janela: { uMin: -0.1, uMax: 4.1, vMin: 2.3, vMax: 3.2 },
      modo: 'corte',
    };
    const rt = projetarArmaduras(p, transversal);
    const rl = projetarArmaduras(p, longitudinal);
    const pontos = rt.dots.filter((d) => d.papel === 'pele');
    const linhas = rl.linhas.filter((l) => l.papel === 'pele' && l.estado === 'visivel');
    expect(pontos).toHaveLength(2);
    expect(linhas).toHaveLength(1);
    const niveisPontos = [...new Set(pontos.map((d) => Number(d.v.toFixed(6))))].sort((a, b) => a - b);
    const niveisLinhas = [...new Set(linhas.map((l) => Number(l.a.v.toFixed(6))))].sort((a, b) => a - b);
    // Um nível por lateral, centrado entre os longitudinais (passos de 16,5 cm, dentro do espaçamento de 20 cm).
    expect(niveisPontos).toEqual([2.8]);
    expect(niveisLinhas).toEqual([2.8]);
    for (const l of linhas) {
      expect(l.a.v).toBeCloseTo(l.b.v, 9);
      expect(Math.min(l.a.u, l.b.u)).toBeCloseTo(0.02815, 4);
      expect(Math.max(l.a.u, l.b.u)).toBeCloseTo(3.97185, 4);
    }
    // Dois lados no transversal (u = ±0,04185) e nenhum ponto em cima dos longitudinais (2,635 e 2,965).
    expect(new Set(pontos.map((d) => Number(d.u.toFixed(6)))).size).toBe(2);
    for (const d of pontos) {
      expect(Math.abs(Math.abs(d.u) - 0.04185)).toBeLessThan(1e-4);
      expect(Math.abs(d.v - 2.635)).toBeGreaterThan(0.02);
      expect(Math.abs(d.v - 2.965)).toBeGreaterThan(0.02);
    }
  });

  it('corte com armadura: hachura mais clara/fina, halo claro atrás das barras e pontos por cima da hachura', () => {
    const { p, view } = projetoVigaPele();
    const section = computeSection(p, sectionLineOf(p, view));
    const dl = buildSectionDrawList({
      project: p,
      view,
      section,
      viewport: { cx: 2, cy: 2.8, zoom: 120, width: 800, height: 600 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
      armaduras: { modo: 'sobrepor' },
    });
    const hachuras = dl.fills.filter((f) => f.hatch);
    expect(hachuras.length).toBeGreaterThan(0);
    const armada = hachuras.find((f) => f.hatch?.kind === 'concrete')!;
    expect(armada.hatch!.alpha).toBeCloseTo(0.6, 9);
    if (armada.hatch!.papel) {
      expect(armada.hatch!.papel.lineMm).toBeLessThan(0.09);
      expect(armada.hatch!.papel.pitchMm).toBeGreaterThan(1.5);
    }
    const halos = dl.strokes.filter((s) => s.role === 'armaduraHalo');
    expect(halos.length).toBeGreaterThan(0);
    for (const h of halos) {
      expect(h.color).toBe('#ffffff');
      expect(h.alpha).toBeCloseTo(0.85, 9);
      if (h.papel) expect(h.papel.mm).toBeGreaterThanOrEqual(0.12 - 1e-9);
    }
    expect(halos.some((h) => h.papel !== undefined && h.papel.mm > 0.25)).toBe(true);
    const idxHachura = dl.fills.findIndex((f) => f === armada);
    const idxDot = dl.fills.findIndex((f) => f.role === 'armadura:dot');
    expect(idxHachura).toBeGreaterThanOrEqual(0);
    expect(idxDot).toBeGreaterThan(idxHachura);
    // Na prancha/PDF os pontos de armadura levam papel próprio e a hachura leva `hatch` para ficar por baixo.
    const vp = {
      id: 'vp1',
      view: { kind: 'section' as const, sectionId: view.id },
      at: { x: 0, y: 0 },
      size: { w: 200, h: 150 },
      scale: 50,
    };
    const parts = sectionPartsOf(p, view.id, vp, 'pt', { modo: 'sobrepor' });
    expect(parts.fills.some((f) => f.role === 'armadura:dot')).toBe(true);
    expect(parts.paths.some((s) => s.role === 'hatch')).toBe(true);
  });
});
