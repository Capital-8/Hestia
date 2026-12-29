import { resolveLevel, resolverComponente, resolverFamilia } from '@hestia/engine';
import {
  FAMILIA_ARMARIO,
  corpoEstofadoInflado,
  createEmptyProject,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { corDoCorpo } from '../familia/corposVisual.ts';
import { buildPlanGeometry, type PlanInput } from '../plan/build.ts';
import { LIGHT } from '../plan/types.ts';
import type { Viewport } from '../viewport.ts';
import { buildComponentSolids } from './componentSolids.ts';

const OPCOES = {
  contorno: 'retangulo' as const,
  larguraM: 0.5,
  profundidadeM: 0.5,
  espessuraBordaM: 0.12,
  pressaoM: 0.04,
  pressaoBaseM: 0,
  vincoBorda: 0.8,
  divisoes: 12,
  raioCantoM: 0.06,
  vivo: true,
  vivoDiametroM: 0.008,
  vivoMaterial: 'comp_tecido_linho',
};

function familiaEstofado(material: string): Familia {
  const f = structuredClone(FAMILIA_ARMARIO);
  f.id = 'fam_estofado_teste';
  f.nome = 'Almofada';
  f.categoria = 'mobiliario';
  f.pecas = [];
  f.aninhados = [];
  f.ferragens = [];
  f.conectores = [];
  f.planos = [];
  f.corpos = [corpoEstofadoInflado('estofado', 'Almofada', OPCOES, { material })];
  f.corposSubstituemPecas3d = true;
  return f;
}

function projeto(familia: Familia): Project {
  const p = createEmptyProject('estofado-material');
  const levelId = p.levels[0]!.id;
  const c: Component = {
    id: 'c1', kind: 'component', familyId: familia.id, typeId: null, levelId,
    order: 0, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'almofada',
  };
  return { ...p, componentFamilies: { [familia.id]: familia }, elements: { ...p.elements, c1: c } };
}

const VIEW: Viewport = { cx: 3, cy: 2, zoom: 100, width: 800, height: 600 };

describe('material do corpo de estofado no editor, na planta e no 3D do projeto', () => {
  it('o 3D do projeto usa o material escolhido no corpo e o material próprio do vivo', () => {
    const p = projeto(familiaEstofado('comp_tecido_couro'));
    const lotes = buildComponentSolids(p, p.levels[0]!.id);
    const materiais = lotes.map((l) => l.materialId).sort();
    expect(materiais).toContain('comp_tecido_couro');
    expect(materiais).toContain('comp_tecido_linho');
    expect(materiais).not.toContain('comp_corpo');
    expect(lotes.reduce((s, l) => s + l.indices.length / 3, 0)).toBeGreaterThan(100);
  });

  it('a silhueta na planta recebe a cor do material do corpo, não a cor genérica de peça', () => {
    const base = projeto(familiaEstofado('comp_tecido_couro'));
    const levelId = base.levels[0]!.id;
    const p = {
      ...base,
      levels: base.levels.map((l) => (l.id === levelId ? { ...l, graphics: { scale: 100, detail: 'byScale', style: 'shaded', partialStructure: 'entire' } } : l)),
    } as Project;
    const input: PlanInput = {
      project: p, levelId, resolved: resolveLevel(p, levelId, new Map()), below: null,
      viewport: VIEW, theme: LIGHT, dark: false, selection: [], hover: null, preview: [],
      inference: null, showGrid: false,
    };
    const g = buildPlanGeometry(input);
    expect(g.fills.some((f) => f.color.toLowerCase() === '#6b4a35')).toBe(true);
    expect(g.fills.some((f) => f.color === '#f2f3f2')).toBe(false);
  });

  it('o corpo da família resolve com o material escolhido; mat_estofado cai no estofado claro do catálogo', () => {
    const fam = familiaEstofado('comp_tecido_couro');
    const res = resolverFamilia(fam, {});
    const corpos = res.corpos ?? [];
    const principal = corpos.find((c) => c.material === 'comp_tecido_couro');
    expect(principal).toBeDefined();
    expect(corpos.some((c) => c.material === 'comp_tecido_linho')).toBe(true);
    expect(corDoCorpo(principal!, { comp_tecido_couro: '#6b4a35' })).toBe(0x6b4a35);

    const p = projeto(fam);
    expect(resolverComponente(p, p.elements.c1 as Component).corpos?.length).toBe(corpos.length);
    const padrao = resolverFamilia(familiaEstofado('mat_estofado'), {}).corpos ?? [];
    expect(padrao.length).toBeGreaterThan(0);
    expect(corDoCorpo(padrao[0]!, {})).toBe(0xe6dfd3);
  });
});
