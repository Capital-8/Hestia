import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  STAMP_PREVENTIVO_ID,
  createEmptyProject,
  emptyTitleBlock,
  familiaDaBiblioteca,
  makeRoom,
  makeWall,
  projectSheets,
  sheetIssue,
  sheetOf,
  viewportIssue,
  type Component,
  type Project,
  type Sheet,
} from '@hestia/model';
import { buildSheetDrawList, buildSheetLayers, sheetCacheStats } from '@hestia/render';
import { addViewAction, moveViewportAction } from './sheetActions.ts';
import { contentSizeMm, preventivoSheetSetAction } from './sheetInsert.ts';
import { chaveDaFonteDeVista, gruposDeVistas } from './sheetInsertSources.ts';
import { buildBigProject } from './pranchasFixture.ts';
import {
  DE_MEP029_PREVENTIVO_PRANCHA,
  EN_MEP029_PREVENTIVO_PRANCHA,
  ES_MEP029_PREVENTIVO_PRANCHA,
  FR_MEP029_PREVENTIVO_PRANCHA,
  IT_MEP029_PREVENTIVO_PRANCHA,
  PL_MEP029_PREVENTIVO_PRANCHA,
  PT_MEP029_PREVENTIVO_PRANCHA,
} from './i18n/areas/mep029-preventivo-prancha.ts';

function projectWithRooms(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Casa Preventivo'));
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 0 }];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }) });
  });
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '101', point: { x: 2, y: 2.5 } }) });
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r2', levelId: 'lv_1', name: 'Sala superior', number: '201', point: { x: 2, y: 2.5 } }) });
  const familia = structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs')!);
  s.exec({ type: 'upsertFamily', family: familia });
  const extintor: Component = {
    id: 'ext1', kind: 'component', familyId: familia.id, typeId: 'pqs6', levelId: 'lv_0',
    x: 3, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'E1', order: 1, values: { hBase: 150 },
  };
  s.exec({ type: 'addComponent', component: extintor });
  return s;
}

describe('conjunto assistido de pranchas do preventivo', () => {
  it('cria uma prancha por pavimento, mais legenda e detalhes, com carimbo próprio e campos de pessoas vazios', () => {
    const s = projectWithRooms();
    const ids = preventivoSheetSetAction(s);
    const sheets = projectSheets(s.project);
    expect(ids).toHaveLength(sheets.length);
    expect(sheets.map((sh) => sh.number)).toEqual(sheets.map((_, i) => `A-${101 + i}`));
    const detalhes = sheets.filter((sh) => sh.name === 'Detalhes do preventivo');
    expect(sheets.slice(0, s.project.levels.length).map((sh) => sh.name)).toEqual([
      'Preventivo — Térreo',
      'Preventivo — Pavimento 2',
    ]);
    expect(sheets[s.project.levels.length]!.name).toBe('Legenda do preventivo');
    expect(detalhes.length).toBeGreaterThanOrEqual(1);
    expect(sheets).toHaveLength(s.project.levels.length + 1 + detalhes.length);
    expect(sheets.every((sh) => sh.viewports.length > 0)).toBe(true);
    for (const sh of sheets) {
      expect(sh.size).toBe('A1');
      expect(sh.orientation).toBe('landscape');
      expect(sh.margin).toBe(10);
      expect(sh.stamp).toEqual({ templateId: STAMP_PREVENTIVO_ID, anchor: 'bottom-right' });
      expect(sh.discipline).toBe('Preventivo de incêndio');
      expect(sh.titleBlock.project).toBe('Casa Preventivo');
      expect(sh.titleBlock.preventiveTitle).toBe('Casa Preventivo');
      expect(sh.titleBlock.date).not.toBe('');
      expect(sh.titleBlock.revision).toBe('0');
      expect(sh.titleBlock.responsible).toBe('');
      expect(sh.titleBlock.responsibleRegistration).toBe('');
      expect(sh.titleBlock.responsible2).toBe('');
      expect(sh.titleBlock.responsible2Registration).toBe('');
      expect(sh.titleBlock.analysisStatus).toBe('');
      expect(sh.titleBlock.address).toBe('');
      expect(sheetIssue(sh)).toBeNull();
      for (const vp of sh.viewports) expect(viewportIssue(sh, vp)).toBeNull();
    }

    for (const [i, level] of s.project.levels.entries()) {
      const floor = sheets[i]!;
      expect(floor.viewports.map((v) => v.view)).toEqual([
        { kind: 'plan', levelId: level.id },
        { kind: 'areaTable', scope: 'levels', levelId: level.id },
      ]);
    }

    const legend = sheets[s.project.levels.length]!;
    expect(legend.viewports.map((v) => v.view)).toEqual([
      { kind: 'mepLegend', part: 'fire' },
      { kind: 'areaTable', scope: 'levels' },
    ]);

    // A(s) prancha(s) de detalhes nascem preenchidas com os detalhes construtivos típicos (nada de folha vazia).
    const detalhesVps = detalhes.flatMap((sh) => sh.viewports);
    expect(detalhesVps).toHaveLength(7);
    expect(detalhesVps.every((v) => v.view.kind === 'detalhePreventivo')).toBe(true);
    for (const sh of detalhes) for (const vp of sh.viewports) expect(viewportIssue(sh, vp)).toBeNull();
  });

  it('um único desfazer remove o conjunto inteiro', () => {
    const s = projectWithRooms();
    const ids = preventivoSheetSetAction(s);
    expect(projectSheets(s.project)).toHaveLength(ids.length);
    s.undo();
    expect(projectSheets(s.project)).toHaveLength(0);
  });

  it('os campos novos do carimbo são editáveis e saem no desenho da prancha', () => {
    const s = projectWithRooms();
    const [floorId] = preventivoSheetSetAction(s);
    const sheet = sheetOf(s.project, floorId!)!;
    s.exec({
      type: 'updateSheet',
      id: floorId!,
      patch: {
        titleBlock: {
          ...sheet.titleBlock,
          preventiveTitle: 'Preventivo revisado',
          analysisStatus: 'Em análise',
          responsible: 'Responsável A',
          responsibleRegistration: 'Registro 1',
          responsible2: 'Responsável B',
          responsible2Registration: 'Registro 2',
          address: 'Rua A, 10',
          scaleNote: '1:100',
        },
      },
    });
    const texts = buildSheetDrawList(s.project, floorId!, 'pt')!.groups.flatMap((g) => g.texts.map((x) => x.text));
    expect(texts).toEqual(expect.arrayContaining([
      'Título do projeto preventivo', 'Preventivo revisado',
      'Situação da análise', 'Em análise',
      'Responsável técnico', 'Responsável A',
      'Registro do responsável técnico', 'Registro 1',
      'Segundo responsável técnico', 'Responsável B',
      'Registro do segundo responsável', 'Registro 2',
      'Endereço', 'Rua A, 10',
      'Data', sheet.titleBlock.date,
    ]));
    expect(texts).toEqual(expect.arrayContaining(['Escala', '1:100']));
  });

  it('o quadro de áreas por pavimento aparece como fonte manual quando o projeto tem preventivo', () => {
    const p = projectWithRooms().project;
    const fontes = gruposDeVistas(p, 'pt').flatMap((g) => g.fontes);
    const fonte = fontes.find((f) => f.view.kind === 'areaTable' && f.view.scope === 'levels');
    expect(fonte).toBeTruthy();
    expect(fonte!.label).toBe('Quadro de áreas por pavimento');
    expect(chaveDaFonteDeVista(fonte!.view)).toBe('sched:areas-levels');
    expect(contentSizeMm(p, fonte!.view, 100)).toEqual({ w: 180, h: 37.8 });
  });

  it('os textos novos existem nos sete idiomas', () => {
    const shards = [PT_MEP029_PREVENTIVO_PRANCHA, EN_MEP029_PREVENTIVO_PRANCHA, ES_MEP029_PREVENTIVO_PRANCHA, DE_MEP029_PREVENTIVO_PRANCHA, FR_MEP029_PREVENTIVO_PRANCHA, IT_MEP029_PREVENTIVO_PRANCHA, PL_MEP029_PREVENTIVO_PRANCHA];
    const keys = Object.keys(PT_MEP029_PREVENTIVO_PRANCHA).sort();
    for (const shard of shards) {
      expect(Object.keys(shard).sort()).toEqual(keys);
      for (const text of Object.values(shard)) expect(text.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(shards.map((shard) => shard.prevp_new_sheet_set)).size).toBe(7);
  });
});

function projetoDe60ItensDeLegenda(): Project {
  const p = createEmptyProject('legenda-60');
  for (let i = 0; i < 60; i++) {
    p.elements[`r${i}`] = {
      ...makeRoom({ id: `r${i}`, levelId: 'lv_0', name: `Sala ${i}`, number: String(i + 1), point: { x: i, y: 0 } }),
      order: i + 1,
      pisoAntiderrapante: `Classe ${i}`,
    };
  }
  return p;
}

describe('legenda do preventivo em 60 itens', () => {
  it('o tamanho de contentSizeMm cabe todos os 60 itens na vista', () => {
    const p = projetoDe60ItensDeLegenda();
    const view = { kind: 'mepLegend' as const, part: 'fire' as const };
    const tamanho = contentSizeMm(p, view, 100);
    expect(tamanho).toEqual({ w: 260, h: 250 });
    const sheet: Sheet = {
      id: 'sh_leg', number: 'A-110', name: 'Legenda', size: 'A1', orientation: 'landscape', margin: 10,
      titleBlock: emptyTitleBlock(),
      viewports: [{ id: 'vp_leg', view, at: { x: 20, y: 20 }, size: tamanho, scale: 100 }],
    };
    const g = buildSheetDrawList({ ...p, sheets: [sheet] }, sheet.id, 'pt')!.groups[0]!;
    expect(g.texts.filter((x) => x.text.startsWith('Piso antiderrapante · Classe ')).length).toBe(60);
    expect(g.texts.some((x) => x.text.includes('Faltam'))).toBe(false);
  });
});

describe('fluidez do conjunto do preventivo em projeto grande', () => {
  it('cria e desenha dentro de um teto folgado e mover/inserir vista não recalcula as outras', () => {
    const t0 = performance.now();
    const store = buildBigProject({ levels: 3, rooms: 6 });
    const elementos = Object.keys(store.project.elements).length;
    expect(elementos).toBeGreaterThan(400);
    const ids = preventivoSheetSetAction(store);
    const createMs = performance.now() - t0;
    expect(ids.length).toBeGreaterThanOrEqual(store.project.levels.length + 2);
    expect(ids).toHaveLength(store.project.sheets?.length ?? 0);

    sheetCacheStats.clear();
    const allLayers = (): number => ids.reduce((n, id) => n + (buildSheetLayers(store.project, id, 'pt')?.layers.length ?? 0), 0);
    const t1 = performance.now();
    expect(allLayers()).toBeGreaterThan(0);
    const drawMs = performance.now() - t1;
    const first = sheetCacheStats.parts();
    expect(first.misses).toBe(store.project.levels.length * 2 + 2 + 7);
    expect(first.hits).toBe(0);

    // Desenhar de novo (pan/zoom/re-render) só acerta o cache.
    expect(allLayers()).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(first.misses);

    // Mover uma vista muda só `sheets`: nenhuma outra vista é recalculada.
    const firstSheet = sheetOf(store.project, ids[0]!)!;
    const planVp = firstSheet.viewports[0]!;
    expect(moveViewportAction(store, ids[0]!, planVp.id, { x: planVp.at.x + 4, y: planVp.at.y + 3 })).toBeNull();
    const beforeMove = sheetCacheStats.parts();
    expect(allLayers()).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(beforeMove.misses);

    // Inserir a mesma vista de tabela de um pavimento reaproveita o desenho em cache.
    addViewAction(store, ids[0]!, { kind: 'areaTable', scope: 'levels', levelId: 'lv_0' }, 100);
    const beforeAdd = sheetCacheStats.parts();
    expect(allLayers()).toBeGreaterThan(0);
    expect(sheetCacheStats.parts().misses).toBe(beforeAdd.misses);

    // Teto de tempo folgado: a máquina de teste pode ser lenta, mas o cenário não pode explodir.
    const totalMs = createMs + drawMs;
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[preventivo-prancha] ${elementos} elementos · criar ${createMs.toFixed(0)} ms · desenhar ${drawMs.toFixed(0)} ms`);
    expect(createMs).toBeLessThan(5000);
    expect(drawMs).toBeLessThan(10000);
    expect(totalMs).toBeLessThan(15000);
    expect(store.project.sheets).toHaveLength(ids.length);
  }, 30000);
});
