import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  createEmptyProject,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { computeSection, resolveLevel } from '@hestia/engine';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { LIGHT } from './types.ts';
import { buildSectionDrawList } from '../section/build.ts';

/*
 * Estresse leve de desenho (CPU): 500 pontos elétricos + 300 etiquetas em 3 níveis. Mede o desenho da planta (os três
 * níveis), do corte e da elevação, com orçamento fixado em teste. O mesmo roteiro serve de comparação com o commit base.
 */

const FAMILIAS = [
  'fam_tomada_2p_t',
  'fam_interruptor_simples',
  'fam_luminaria_plafon_redondo',
  'fam_inc_placa_saida',
  'fam_inc_detector_fumaca',
  'fam_inc_extintor_pqs',
  'fam_caixa_4x2',
  'fam_tomada_piso',
] as const;
const NIVEIS = ['lv_0', 'lv_1', 'lv_2'] as const;
const VIEW = { cx: 7, cy: 6, zoom: 100, width: 1280, height: 800 };

function cenario(): Project {
  const p = createEmptyProject('estresse-eletrico');
  p.levels.push(makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 6.2 }));
  const fams: Record<string, Familia> = {};
  for (const id of FAMILIAS) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id);
    if (!f) throw new Error(`família ausente: ${id}`);
    fams[id] = structuredClone(f);
  }
  p.componentFamilies = fams;
  let order = 1;
  for (const lv of NIVEIS) {
    const anel = [{ x: 0, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 14 }, { x: 0, y: 14 }];
    anel.forEach((a, i) => {
      const w = makeWall({ id: `w_${lv}_${i}`, typeId: 'wt_alv14', levelId: lv, a, b: anel[(i + 1) % 4]!, height: 2.8 });
      p.elements[w.id] = { ...w, order: order++ };
    });
  }
  for (let i = 0; i < 500; i++) {
    const lv = NIVEIS[i % 3]!;
    const k = Math.floor(i / 3);
    const familyId = FAMILIAS[i % FAMILIAS.length]!;
    const f = fams[familyId]!;
    const c: Component = {
      id: `c${i}`, kind: 'component', familyId, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null, levelId: lv,
      order: order++, x: 1 + (k % 12) * 1.0, y: 1 + Math.floor(k / 12) * 1.0, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
    p.elements[c.id] = c;
  }
  for (const lv of NIVEIS) {
    const nivel = p.levels.find((l) => l.id === lv)!;
    nivel.texts = Array.from({ length: 100 }, (_, i) => ({
      id: `t_${lv}_${i}`, at: { x: 1 + (i % 10) * 1.2, y: 1 + Math.floor(i / 10) * 1.1 }, text: `E${i}`, height: 2.5, rotation: 0,
    }));
  }
  return p;
}

function inputPlanta(p: Project, levelId: string): PlanInput {
  return {
    project: p, levelId, resolved: resolveLevel(p, levelId), below: null, viewport: VIEW,
    theme: LIGHT, dark: false, selection: [], hover: null, preview: [], inference: null, showGrid: false,
  };
}

function desenharPlanta(p: Project): number {
  let total = 0;
  for (const lv of NIVEIS) total += buildPlanDrawList(inputPlanta(p, lv)).strokes.length;
  return total;
}

function desenharSecao(p: Project): number {
  const section = computeSection(p, { a: { x: 8, y: -2 }, b: { x: 8, y: 16 }, depth: 14 });
  return buildSectionDrawList({ project: p, section, viewport: VIEW, theme: LIGHT, dark: false, showGrid: false }).strokes.length;
}

function desenharElevacao(p: Project): number {
  const section = computeSection(p, { a: { x: -2, y: -2 }, b: { x: 18, y: -2 }, depth: 20 });
  return buildSectionDrawList({ project: p, section, viewport: VIEW, theme: LIGHT, dark: false, showGrid: false }).strokes.length;
}

describe('estresse de desenho: 500 pontos elétricos + 300 etiquetas em 3 níveis', () => {
  it('planta, corte e elevação dentro do orçamento de CPU', () => {
    const p = cenario();
    expect(Object.values(p.elements).filter((e) => e.kind === 'component')).toHaveLength(500);
    expect(NIVEIS.reduce((s, lv) => s + (p.levels.find((l) => l.id === lv)?.texts?.length ?? 0), 0)).toBe(300);

    const tPlanta = performance.now();
    const nPlanta = desenharPlanta(p);
    const msPlanta = performance.now() - tPlanta;
    expect(nPlanta).toBeGreaterThan(1000);

    const tCorte = performance.now();
    const nCorte = desenharSecao(p);
    const msCorte = performance.now() - tCorte;
    expect(nCorte).toBeGreaterThan(0);

    const tElev = performance.now();
    const nElev = desenharElevacao(p);
    const msElev = performance.now() - tElev;
    expect(nElev).toBeGreaterThan(0);

    const tPlanta2 = performance.now();
    desenharPlanta(p);
    const msPlanta2 = performance.now() - tPlanta2;

    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse] planta(3 níveis) ${msPlanta.toFixed(1)} ms (2ª ${msPlanta2.toFixed(1)} ms), corte ${msCorte.toFixed(1)} ms, elevação ${msElev.toFixed(1)} ms`);
    expect(msPlanta).toBeLessThan(15_000);
    expect(msPlanta2).toBeLessThan(8_000);
    expect(msCorte).toBeLessThan(15_000);
    expect(msElev).toBeLessThan(15_000);
  }, 120_000);
});
