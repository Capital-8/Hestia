import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pointInMulti, type Vec2 } from '@hestia/geom';
import { resolveLevel } from '@hestia/engine';
import {
  ProjectStore,
  createEmptyProject,
  emptyTitleBlock,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makePlanView,
  makeSlab,
  migrateProject,
  planOf,
  projectSheets,
  superficiePadraoDoMaterial,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import {
  LIGHT,
  buildPlanDrawList,
  buildPlanDrawListPapel,
  buildSheetDrawList,
  planPartsOf,
  viewportPartsCached,
  sheetCacheStats,
  type PlanDrawList,
  type PlanInput,
  type SheetDrawList,
} from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { tonsDaDisciplinaNoDesenho } from '../../../../packages/render/src/plan/disciplinaNoDesenho.ts';
import { planDxf } from './dxfExport.ts';
import { pdfSheetOf } from './sheetImages.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const RECT: Vec2[] = [P(0, 0), P(6, 0), P(6, 4), P(0, 4)];
const PX_POR_MM = 96 / 25.4;

type Disciplina = 'arquitetura' | 'estrutura' | 'eletrico' | 'hidrossanitario' | 'hvac' | 'preventivo';

function prancha(viewports: SheetViewport[], id = 'sh1'): Sheet {
  return {
    id,
    number: 'A-101',
    name: 'Plantas',
    size: 'A3',
    orientation: 'landscape',
    margin: 10,
    titleBlock: { ...emptyTitleBlock(), project: 'Teste' },
    viewports,
  };
}

function comPlanos(p: Project, disciplinas: readonly { id: string; discipline: Disciplina }[]): Project {
  return {
    ...p,
    disciplines: disciplinas.some((d) => d.discipline === 'preventivo') ? [{ id: 'preventivo', name: 'Preventivo' }] : p.disciplines,
    planViews: disciplinas.map((d) => makePlanView({ id: d.id, levelId: 'lv_0', name: d.id, discipline: d.discipline })),
  };
}

function projetoLaje(materialTopo: string): Project {
  const s = new ProjectStore(createEmptyProject('piso-disciplinas'));
  const base = s.project.slabTypes.ls_mac12!;
  s.exec({
    type: 'upsertSlabType',
    slabType: {
      ...base,
      id: 'ls_topo',
      code: 'LJ-T',
      layers: [
        { function: 'finish1', materialId: materialTopo, thickness: 0.02, wraps: false },
        { function: 'structure', materialId: 'mat_concreto', thickness: 0.12, wraps: false },
      ],
    },
  });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sj', typeId: 'ls_topo', levelId: 'lv_0', boundary: RECT }) });
  return s.project;
}

function projetoPisoDeck(): Project {
  const s = new ProjectStore(createEmptyProject('piso-deck'));
  s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale: 100, detail: 'byScale' } });
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'deck', typeId: 'ft_madeira', levelId: 'lv_0', boundary: RECT }) });
  return s.project;
}

function entrada(p: Project, zoom: number, planId?: string, apresentacoes?: PlanInput['apresentacoes'], levelId = 'lv_0'): PlanInput {
  return {
    project: p,
    levelId,
    ...(planId === undefined ? {} : { planId }),
    ...(apresentacoes === undefined ? {} : { apresentacoes }),
    resolved: resolveLevel(p, levelId, new Map()),
    below: null,
    viewport: { cx: 3, cy: 2, zoom, width: 900, height: 700 },
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    showGrid: false,
  };
}

function preenchimentoDaBase(lista: Pick<PlanDrawList, 'fills'>, ponto: Vec2 = P(3, 2)) {
  return lista.fills.find((f) => !f.contour && pointInMulti(ponto, f.polygons));
}

function textoDoPdf(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}

function tracosDoPdf(bytes: Uint8Array): number {
  return textoDoPdf(bytes).split('\n').filter((l) => l.endsWith(' S')).length;
}

function pdfDoGrupo(lista: SheetDrawList, indice: number): Uint8Array {
  return exportSheetsPdf([pdfSheetOf({ widthMm: lista.widthMm, heightMm: lista.heightMm, groups: [lista.groups[indice]!] })], 'Teste');
}

const PADRAO_DXF: Record<string, string> = {
  mat_madeira: 'HESTIA_PLANKS',
  mat_ceramica: 'HESTIA_TILEGRID',
  mat_brita: 'GRAVEL',
};

describe('disciplina da planta decide o acabamento de piso e laje', () => {
  for (const [material, kind] of [['mat_madeira', 'planks'], ['mat_ceramica', 'tileGrid'], ['mat_brita', 'gravel']] as const) {
    it(`laje com ${kind} no topo: arquitetura mostra o padrão; estrutura fica na camada estrutural em tela, prancha, PDF e DXF`, () => {
      const base = projetoLaje(material);
      const p = comPlanos(base, [
        { id: 'pv_arq', discipline: 'arquitetura' },
        { id: 'pv_est', discipline: 'estrutura' },
      ]);
      const zoom = material === 'mat_brita' ? 1000 : 100;
      const arq = buildPlanDrawList(entrada(p, zoom, 'pv_arq'));
      const est = buildPlanDrawList(entrada(p, zoom, 'pv_est'));
      expect(preenchimentoDaBase(arq)!.hatch?.kind).toBe(kind);
      expect(preenchimentoDaBase(est)!.hatch).toBeUndefined();

      const sheet = prancha([
        { id: 'v_arq', view: { kind: 'plan', levelId: 'lv_0', planId: 'pv_arq' }, at: { x: 20, y: 20 }, size: { w: 180, h: 120 }, scale: 100 },
        { id: 'v_est', view: { kind: 'plan', levelId: 'lv_0', planId: 'pv_est' }, at: { x: 220, y: 20 }, size: { w: 180, h: 120 }, scale: 100 },
      ]);
      const comPrancha = { ...p, sheets: [sheet] };
      const lista = buildSheetDrawList(comPrancha, 'sh1', 'pt')!;
      if (material !== 'mat_brita') {
        // A brita tem passo real abaixo do mínimo de papel (0,8 mm) e é omitida pela regra de legibilidade.
        expect(lista.groups[0]!.paths.filter((x) => x.role === 'hatch').length).toBeGreaterThan(0);
        expect(tracosDoPdf(pdfDoGrupo(lista, 0))).toBeGreaterThan(tracosDoPdf(pdfDoGrupo(lista, 1)));
      }
      expect(lista.groups[1]!.paths.filter((x) => x.role === 'hatch')).toHaveLength(0);

      const dxfArq = planDxf(comPrancha, 'lv_0', true, undefined, 'pt', 'pv_arq');
      const dxfEst = planDxf(comPrancha, 'lv_0', true, undefined, 'pt', 'pv_est');
      expect(dxfArq).toContain(PADRAO_DXF[material]!);
      expect(dxfEst).not.toContain('HESTIA_PLANKS');
      expect(dxfEst).not.toContain('HESTIA_TILEGRID');
      expect(dxfEst).not.toContain('GRAVEL');
    });
  }

  it('plantas de elétrica, hidráulica, climatização e preventivo: piso é fundo sem padrão de acabamento e com opacidade baixa', () => {
    const base = projetoPisoDeck();
    const p = comPlanos(base, [
      { id: 'pv_arq', discipline: 'arquitetura' },
      { id: 'pv_el', discipline: 'eletrico' },
      { id: 'pv_hid', discipline: 'hidrossanitario' },
      { id: 'pv_hvac', discipline: 'hvac' },
      { id: 'pv_prev', discipline: 'preventivo' },
    ]);
    const desenho = (id: string) => {
      const plano = planOf(p, 'lv_0', id);
      const tons = tonsDaDisciplinaNoDesenho(p, plano.discipline, plano);
      return buildPlanDrawListPapel(entrada(p, 100, id, tons.apresentacoes));
    };
    const arq = desenho('pv_arq');
    expect(preenchimentoDaBase(arq)!.hatch?.kind).toBe('planks');
    expect(preenchimentoDaBase(arq)!.alpha).toBe(1);
    for (const id of ['pv_el', 'pv_hid', 'pv_hvac', 'pv_prev']) {
      const dl = desenho(id);
      const f = preenchimentoDaBase(dl)!;
      expect(f.hatch, id).toBeUndefined();
      expect(f.alpha, id).toBeCloseTo(0.12, 6);
      expect(dl.fills.every((x) => x.hatch === undefined), id).toBe(true);
    }
  });

  it('cache de desenho guarda separado o resultado de duas disciplinas do mesmo nível, abertas uma depois da outra', () => {
    const p = comPlanos(projetoPisoDeck(), [
      { id: 'pv_arq', discipline: 'arquitetura' },
      { id: 'pv_est', discipline: 'estrutura' },
    ]);
    const vp = (planId: string): SheetViewport => ({
      id: `v_${planId}`,
      view: { kind: 'plan', levelId: 'lv_0', planId },
      at: { x: 20, y: 20 },
      size: { w: 180, h: 120 },
      scale: 100,
    });
    sheetCacheStats.clear();
    const arq = viewportPartsCached(p, vp('pv_arq'), 'pt').parts;
    const est = viewportPartsCached(p, vp('pv_est'), 'pt').parts;
    const arqDeNovo = viewportPartsCached(p, vp('pv_arq'), 'pt').parts;
    expect(arq.paths.filter((x) => x.role === 'hatch').length).toBeGreaterThan(0);
    expect(est.paths.filter((x) => x.role === 'hatch')).toHaveLength(0);
    expect(arqDeNovo.paths.filter((x) => x.role === 'hatch').length).toBeGreaterThan(0);
    expect(est.paths.filter((x) => x.role === 'hatch')).toHaveLength(0);
  });
});

describe('mesmo piso em vistas com e sem estrutura, em 1:50, 1:75 e 1:100', () => {
  function comEstrutura(p: Project): Project {
    const s = new ProjectStore(p);
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'col1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: P(1, 1) }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'viga1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: P(0, 0), b: P(6, 0) }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 'sap1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: P(1, 1) }) });
    return s.project;
  }

  for (const comEstrut of [false, true] as const) {
    for (const scale of [50, 75, 100] as const) {
      it(`${comEstrut ? 'com' : 'sem'} estrutura, 1:${scale}: o piso mantém o padrão`, () => {
        const p = comEstrut ? comEstrutura(projetoPisoDeck()) : projetoPisoDeck();
        const vp: SheetViewport = {
          id: 'v1',
          view: { kind: 'plan', levelId: 'lv_0' },
          at: { x: 20, y: 20 },
          size: { w: 300, h: 200 },
          scale,
        };
        const partes = planPartsOf(p, 'lv_0', vp, 'pt');
        expect(partes.paths.filter((x) => x.role === 'hatch').length).toBeGreaterThan(0);
        const dl = buildPlanDrawList(entrada(p, (1000 / scale) * PX_POR_MM));
        expect(preenchimentoDaBase(dl)!.hatch?.kind).toBe('planks');
        expect(planDxf(p, 'lv_0')).toContain('HESTIA_PLANKS');
      });
    }
  }
});

describe('garagem e varanda na A-02: regra de superfície e legibilidade no papel', () => {
  function projetoGaragemEVaranda(): Project {
    const s = new ProjectStore(createEmptyProject('piso-garagem-varanda'));
    s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale: 100, detail: 'byScale' } });
    const base = s.project.floorTypes.ft_ceram!;
    s.exec({
      type: 'upsertFloorType',
      floorType: {
        ...base,
        id: 'ft_garagem_teste',
        code: 'PV-2',
        layers: [
          { function: 'finish1', materialId: 'mat_concreto_aparente', thickness: 0.02, wraps: false },
          { function: 'structure', materialId: 'mat_concreto', thickness: 0.12, wraps: false },
        ],
      },
    });
    s.exec({
      type: 'upsertFloorType',
      floorType: {
        ...base,
        id: 'ft_varanda_teste',
        code: 'PV-3',
        layers: [
          { function: 'finish1', materialId: 'mat_pedra', thickness: 0.03, wraps: false },
          { function: 'structure', materialId: 'mat_concreto', thickness: 0.1, wraps: false },
        ],
      },
    });
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'g', typeId: 'ft_garagem_teste', levelId: 'lv_0', boundary: [P(0, 0), P(4, 0), P(4, 4), P(0, 4)] }) });
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'v', typeId: 'ft_varanda_teste', levelId: 'lv_0', boundary: [P(5, 0), P(9, 0), P(9, 4), P(5, 4)] }) });
    return s.project;
  }

  it('concreto aparente não tem padrão de superfície (só no corte) e pedra tem stone 1 × 1 m', () => {
    const p = createEmptyProject('piso');
    expect(superficiePadraoDoMaterial(p.materials.mat_concreto_aparente!)).toEqual({ padrao: 'none' });
    expect(superficiePadraoDoMaterial(p.materials.mat_pedra!)).toEqual({ padrao: 'stone', tamanho: { larguraM: 1, alturaM: 1 } });
  });

  it('A-02 1:75: garagem e varanda ficam sem hachura (concreto liso e pedra abaixo do passo mínimo de 0,8 mm no papel)', () => {
    const p = projetoGaragemEVaranda();
    const vp: SheetViewport = {
      id: 'v1',
      view: { kind: 'plan', levelId: 'lv_0' },
      at: { x: 20, y: 20 },
      size: { w: 300, h: 200 },
      scale: 75,
    };
    const partes = planPartsOf(p, 'lv_0', vp, 'pt');
    expect(partes.paths.filter((x) => x.role === 'hatch')).toHaveLength(0);
    expect(partes.hachuras).toBeUndefined();
  });

  it('A-02 1:50: a pedra passa do mínimo no papel e sai hachurada; o concreto continua sem padrão', () => {
    const p = projetoGaragemEVaranda();
    const vp: SheetViewport = {
      id: 'v1',
      view: { kind: 'plan', levelId: 'lv_0' },
      at: { x: 20, y: 20 },
      size: { w: 300, h: 200 },
      scale: 50,
    };
    const partes = planPartsOf(p, 'lv_0', vp, 'pt');
    const hachuras = partes.hachuras ?? [];
    expect(hachuras).toHaveLength(1);
    expect(hachuras[0]!.pitchMm).toBeCloseTo(0.8863636363636362, 9);
    expect(hachuras[0]!.pathCount).toBeGreaterThan(0);
  });
});

describe('pranchas estruturais E-101 a E-103 do modelo de exemplo', () => {
  it('tela aberta, prancha/PDF e DXF não mostram padrão de acabamento de piso ou laje', () => {
    const p = migrateProject(
      JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')),
    ) as Project;
    for (const numero of ['E-101', 'E-102', 'E-103']) {
      const sheet = projectSheets(p).find((s) => s.number === numero)!;
      const vp = sheet.viewports[0]!;
      const view = vp.view as Extract<SheetViewport['view'], { kind: 'plan' }>;
      const tela = buildPlanDrawList(entrada(p, 100, view.planId, undefined, view.levelId));
      for (const f of tela.fills) expect(['planks', 'tileGrid', 'gravel'], numero).not.toContain(f.hatch?.kind);

      const lista = buildSheetDrawList(p, sheet.id, 'pt')!;
      expect(lista.groups[0]!.paths.filter((x) => x.role === 'hatch'), numero).toHaveLength(0);
      expect(tracosDoPdf(exportSheetsPdf([pdfSheetOf(lista)], 'Teste')), numero).toBeGreaterThan(0);

      const dxf = planDxf(p, view.levelId, true, undefined, 'pt', view.planId);
      expect(dxf, numero).not.toContain('HESTIA_PLANKS');
      expect(dxf, numero).not.toContain('HESTIA_TILEGRID');
      expect(dxf, numero).not.toContain('GRAVEL');
    }
  }, 120_000);
});
