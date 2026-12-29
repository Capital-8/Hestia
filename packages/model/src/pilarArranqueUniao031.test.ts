import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento, createEmptyProject, gerarArmaduraEstrutural, isColumn, makeBeam, makeColumn, makeLevel, migrateProject,
  type ArmaduraDef, type Column, type Element, type Project,
} from './index.ts';

const ESTRIBO: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' };
type Eixo = [number, number, number, number];

/** Pilar 20 x 40 (40 em y) em `em`, sobre as vigas de 20 cm dadas por `eixos` (ax, ay, bx, by). */
function cenario(eixos: Eixo[], em: { x: number; y: number }, graus = 0): { p: Project; col: Column } {
  const p = createEmptyProject('união');
  p.levels = [makeLevel({ id: 'lv_0', name: 'T', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'S', elevation: 3 })];
  p.columnTypes!['ct_c'] = {
    ...p.columnTypes!['ct_conc_20x40']!, id: 'ct_c', width: 0.2, depth: 0.4, shape: 'rect', recobrimentoMm: 25,
    armadura: [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6, recobrimentoMm: 25, material: 'CA-50' }, ESTRIBO],
  };
  p.beamTypes!['bt_v'] = { id: 'bt_v', name: 'V 20x45', width: 0.2, depth: 0.45, materialId: 'mat_concreto', recobrimentoMm: 25 } as Project['beamTypes'] extends Record<string, infer T> | undefined ? T : never;
  const cos = Math.cos((graus * Math.PI) / 180);
  const sen = Math.sin((graus * Math.PI) / 180);
  const gira = (x: number, y: number) => ({ x: x * cos - y * sen, y: x * sen + y * cos });
  const els: Record<string, Element> = {};
  eixos.forEach(([ax, ay, bx, by], i) => {
    els[`v${i}`] = { ...makeBeam({ id: `v${i}`, typeId: 'bt_v', levelId: 'lv_0', a: gira(ax, ay), b: gira(bx, by), zOffset: 3 }), order: i + 1 } as Element;
  });
  const col = makeColumn({ id: 'c1', typeId: 'ct_c', levelId: 'lv_1', at: gira(em.x, em.y), height: 3, rotation: (graus * Math.PI) / 180 });
  els.c1 = { ...col, order: 9 } as Element;
  p.elements = els;
  return { p, col: els.c1 as Column };
}

const resumo = (p: Project, col: Column) => {
  const barras = barrasDoElemento(p, col.id);
  return {
    longs: barras.filter((b) => b.papel === 'longitudinal').length,
    arranques: barras.filter((b) => b.papel === 'arranque'),
    avisos: gerarArmaduraEstrutural(p, col).avisos.filter((a) => a.includes('arranque')),
  };
};

/** Nenhum par de pés na mesma cota se atravessa. */
function pesSeparados(arranques: ReturnType<typeof resumo>['arranques']): void {
  const pes = arranques.map((b) => ({ z: Math.min(...b.pontos.map((q) => q[2]!)), pts: b.pontos.filter((q, _i, a) => Math.abs(q[2]! - a[0]![2]!) < 1e-6) }));
  for (let i = 0; i < pes.length; i++) {
    for (let j = i + 1; j < pes.length; j++) {
      if (Math.abs(pes[i]!.z - pes[j]!.z) > 0.012) continue;
      for (const a of pes[i]!.pts) for (const b of pes[j]!.pts) expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeGreaterThan(0.0124);
    }
  }
}

describe('arranque do pilar sobre o encontro de vigas', () => {
  const casos: Array<[string, Eixo[], { x: number; y: number }]> = [
    ['viga única ao longo do lado maior', [[0, -2, 0, 2]], { x: 0, y: 0 }],
    ['em T', [[-2, 0, 2, 0], [0, 0, 0, 2]], { x: 0, y: 0.1 }],
    ['em cruz', [[-2, 0, 2, 0], [0, -2, 0, 2]], { x: 0, y: 0 }],
    ['em L com o canto preenchido', [[-2, 0, 0.1, 0], [0, 0, 0, 2]], { x: 0, y: 0.1 }],
  ];
  for (const [nome, eixos, em] of casos) {
    for (const graus of [0, 30]) {
      it(`${nome}, giro ${graus}°: todas as barras têm arranque, com os pés separados e sem aviso`, () => {
        const { p, col } = cenario(eixos, em, graus);
        const r = resumo(p, col);
        expect(r.longs).toBe(6);
        expect(r.arranques).toHaveLength(6);
        expect(r.avisos).toEqual([]);
        pesSeparados(r.arranques);
      });
    }
  }

  it('pilar que sobra para fora do concreto: só as barras apoiadas ganham arranque e o aviso diz quantas faltam', () => {
    const { p, col } = cenario([[-2, 0, 2, 0]], { x: 0, y: 0 });
    const r = resumo(p, col);
    expect(r.arranques).toHaveLength(2);
    expect(r.avisos).toEqual(['Elemento c1: 4 barra(s) do pilar sem concreto de viga embaixo (com cobrimento); arranque não gerado.']);
  });

  for (const modelo of ['casa-vitrine-estrutural']) {
    it(`${modelo}: todo pilar que nasce em viga tem arranque em todas as barras`, () => {
      const bruto = JSON.parse(readFileSync(new URL(`../../../modelos/${modelo}.hestia.json`, import.meta.url), 'utf8')) as { project?: Project };
      const p = migrateProject(bruto.project ?? bruto) as Project;
      let nascidos = 0;
      for (const col of Object.values(p.elements).filter((e): e is Column => !!e && isColumn(e))) {
        const r = resumo(p, col);
        if (r.arranques.length === 0 && r.avisos.length === 0) continue;
        nascidos++;
        expect(r.arranques.length, col.id).toBe(r.longs);
        expect(r.avisos, col.id).toEqual([]);
      }
      expect(nascidos).toBeGreaterThan(0);
    });
  }
});
