import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasLegendaPreventivo,
  familiaDaBiblioteca,
  makeRoom,
  makeWall,
  zerarEstatisticasLegendaPreventivo,
  type Component,
  type Familia,
  type Project,
  type Room,
  type Wall,
} from '@hestia/model';

const espiao = vi.hoisted(() => ({ caixas: 0, malhas: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => {
      espiao.caixas++;
      return m.caixaDoComponente(...a);
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => {
      espiao.malhas++;
      return m.malhaDoComponente(...a);
    },
  };
});

import { resolveLevel } from '@hestia/engine';
import { buildComponentSolids } from '../model3d/componentSolids.ts';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { planViewOf } from './view.ts';
import {
  estatisticasChamadaPreventivaPlanta,
  zerarEstatisticasChamadaPreventivaPlanta,
} from './planComponents.ts';
import {
  estatisticasSimboloPisoAntiderrapante,
  zerarEstatisticasSimboloPisoAntiderrapante,
} from './pisoAntiderrapante.ts';
import { LIGHT } from './types.ts';

const NOVOS = [
  ['fam_inc_abrigo_gas', 'gas2'],
  ['fam_inc_ventilacao_permanente', 'par'],
  ['fam_inc_suporte_extintor', 'parede'],
] as const;

const VIEW = { cx: 22, cy: 16, zoom: 100, width: 1280, height: 800 };

function cenario(n: number): Project {
  const p = createEmptyProject('preventivo-fluidez');
  const familias: Record<string, Familia> = {};
  for (const [id] of NOVOS) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  let order = 1;
  const largura = 45;
  const altura = 32;
  const anel = [{ x: 0, y: 0 }, { x: largura, y: 0 }, { x: largura, y: altura }, { x: 0, y: altura }];
  anel.forEach((a, i) => {
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: anel[(i + 1) % 4]!, locationLine: 'finishInterior' }), order: order++ } as Wall;
  });
  p.levels[0]!.roomSeparators = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `sv${i}`, a: { x: (i + 1) * 7.5, y: 0 }, b: { x: (i + 1) * 7.5, y: altura } })),
    { id: 'sh0', a: { x: 0, y: 16 }, b: { x: largura, y: 16 } },
  ];
  for (let i = 0; i < 12; i++) {
    const col = i % 6;
    const row = Math.floor(i / 6);
    p.elements[`r${i}`] = {
      ...makeRoom({ id: `r${i}`, levelId: 'lv_0', name: `Sala ${i}`, number: String(i), point: { x: col * 7.5 + 3.75, y: row * 16 + 8 } }),
      order: order++,
      pisoAntiderrapante: i % 2 === 0 ? 'Classe 2' : 'Classe 3',
    } as Room;
  }
  for (let i = 0; i < n; i++) {
    const [familiaId, tipoId] = NOVOS[i % NOVOS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    } as Component;
  }
  return p;
}

const input = (p: Project, viewport = VIEW): PlanInput => ({
  project: p,
  levelId: 'lv_0',
  resolved: resolveLevel(p, 'lv_0'),
  below: null,
  viewport,
  theme: LIGHT,
  dark: false,
  selection: [],
  hover: null,
  preview: [],
  inference: null,
  showGrid: false,
});

function desenhar(p: Project, viewport = VIEW): void {
  planViewOf(p, 'lv_0');
  buildPlanDrawList(input(p, viewport));
}

function zeraContadores(): void {
  espiao.caixas = 0;
  espiao.malhas = 0;
  zerarEstatisticasLegendaPreventivo();
  zerarEstatisticasChamadaPreventivaPlanta();
  zerarEstatisticasSimboloPisoAntiderrapante();
}

const comp = (p: Project, id: string): Component => p.elements[id] as Component;

describe('fluidez dos elementos novos do preventivo na planta', () => {
  it('300 componentes + paredes/ambientes: redesenhar, pan/zoom, mover ou inserir um não recalcula os outros', () => {
    const p0 = cenario(300);
    zeraContadores();

    const primeira = buildPlanDrawList(input(p0));
    expect(primeira.labels.length).toBeGreaterThan(300);
    expect(espiao.caixas).toBe(300);
    expect(estatisticasLegendaPreventivo().calculos).toBe(1);
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(300);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(12);

    // Redesenhar o mesmo projeto (hover/pan na mesma escala) só reaproveita os caches.
    zeraContadores();
    desenhar(p0);
    expect(espiao.caixas).toBe(0);
    expect(estatisticasLegendaPreventivo()).toMatchObject({ calculos: 0, acertos: 1 });
    expect(estatisticasChamadaPreventivaPlanta()).toMatchObject({ calculos: 0, acertos: 300 });
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(0);

    // Zoom/pan diferentes: nada de componente nem de número é refeito.
    zeraContadores();
    desenhar(p0, { ...VIEW, cx: 10, cy: 10, zoom: 50 });
    expect(espiao.caixas).toBe(0);
    expect(estatisticasLegendaPreventivo().calculos).toBe(0);
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(0);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(0);

    // Mover um componente: só ele tem caixa/chamada refeita; os 299 outros continuam em cache.
    const s = new ProjectStore(p0);
    const antes = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`c${i}`, comp(s.project, `c${i}`)]));
    zeraContadores();
    s.exec({ type: 'updateComponent', id: 'c0', patch: { x: 1.4, y: 1.3 } });
    desenhar(s.project);
    expect(espiao.caixas).toBe(1);
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(1);
    expect(estatisticasLegendaPreventivo().calculos).toBe(1);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(0);
    for (let i = 1; i < 300; i++) expect(comp(s.project, `c${i}`)).toBe(antes[`c${i}`]);

    // Inserir um componente: só o novo é preparado; legenda recalcula uma vez (não por item).
    zeraContadores();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: 'fam_inc_abrigo_gas', typeId: 'gas2', levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      } as Component,
    });
    desenhar(s.project);
    expect(espiao.caixas).toBe(1);
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(1);
    expect(estatisticasLegendaPreventivo().calculos).toBe(1);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(0);

    // Mover um ambiente marcado refaz só o símbolo dele; os componentes não são tocados.
    zeraContadores();
    s.exec({ type: 'updateElements', ids: ['r0'], patch: { point: { x: 3.9, y: 8.2 } } });
    desenhar(s.project);
    expect(espiao.caixas).toBe(0);
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(0);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(1);
    expect(estatisticasLegendaPreventivo().calculos).toBe(1);
  }, 60_000);
});

describe('fluidez dos elementos novos do preventivo no 3D', () => {
  it('300 componentes: mover ou inserir um refaz só a malha dele; teto de tempo folgado', () => {
    // Aquece a biblioteca e as malhas locais compartilhadas.
    buildComponentSolids(cenario(4), 'lv_0');

    const s = new ProjectStore(cenario(300));
    zeraContadores();
    const inicial = buildComponentSolids(s.project, 'lv_0');
    expect(inicial.length).toBeGreaterThan(0);
    expect(espiao.malhas).toBe(300);

    zeraContadores();
    const t0 = performance.now();
    s.exec({ type: 'updateComponent', id: 'c0', patch: { x: 1.5, y: 1.5 } });
    buildComponentSolids(s.project, 'lv_0');
    const msMove = performance.now() - t0;
    expect(espiao.malhas).toBe(1);
    expect(msMove).toBeLessThan(5000);

    zeraContadores();
    const t1 = performance.now();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: 'fam_inc_abrigo_gas', typeId: 'gas2', levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      } as Component,
    });
    buildComponentSolids(s.project, 'lv_0');
    const msInsert = performance.now() - t1;
    expect(espiao.malhas).toBe(1);
    expect(msInsert).toBeLessThan(5000);

    zeraContadores();
    buildComponentSolids(s.project, 'lv_0');
    expect(espiao.malhas).toBe(0);
  }, 60_000);
});
