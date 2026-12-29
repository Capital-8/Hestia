import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  PREVENTIVE_STAMP,
  STAMP_PREVENTIVO_ID,
  createEmptyProject,
  emptyTitleBlock,
  makeRoom,
  makeWall,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList, buildSheetLayers } from './build.ts';
import { furnitureParts } from './frame.ts';
import { areaTableLevelsSizeMm, areaTablePartsOf } from './viewports.ts';
import { sheetCacheStats } from './partsCache.ts';
import { stampFieldLabel } from './stamp.ts';
import { t } from '../i18n.ts';

const sheet = (over: Partial<Sheet> = {}): Sheet => ({
  id: 'sh_prev',
  number: 'A-101',
  name: 'Preventivo — Térreo',
  size: 'A1',
  orientation: 'landscape',
  margin: 10,
  titleBlock: emptyTitleBlock(),
  viewports: [],
  stamp: { templateId: STAMP_PREVENTIVO_ID, anchor: 'bottom-right' },
  ...over,
});

const projectWith = (s: Sheet): Project => ({ ...createEmptyProject('Casa'), sheets: [s] });

describe('prancha do preventivo: carimbo próprio', () => {
  it('mostra título, número, situação da análise, responsáveis com registro, endereço, escala, data e revisões', () => {
    const s = sheet({
      titleBlock: {
        ...emptyTitleBlock(),
        project: 'Casa',
        preventiveTitle: 'Preventivo da Casa',
        analysisStatus: 'Em análise',
        responsible: 'Responsável A',
        responsibleRegistration: 'Registro 1',
        responsible2: 'Responsável B',
        responsible2Registration: 'Registro 2',
        address: 'Rua A, 10',
        date: '17/12/2026',
        revision: 'R1',
        scaleNote: '1:100',
      },
      revisions: [{ tag: 'R1', date: '17/12/2026', description: 'Primeira emissão' }],
    });
    const parts = furnitureParts(projectWith(s), s, 'pt');
    const texts = parts.texts.map((x) => x.text);
    expect(texts).toEqual(expect.arrayContaining([
      'Título do projeto preventivo', 'Preventivo da Casa',
      'Nº da prancha', 'A-101',
      'Situação da análise', 'Em análise',
      'Responsável técnico', 'Responsável A',
      'Registro do responsável técnico', 'Registro 1',
      'Segundo responsável técnico', 'Responsável B',
      'Registro do segundo responsável', 'Registro 2',
      'Endereço', 'Rua A, 10',
      'Escala', '1:100',
      'Data', '17/12/2026',
      'Revisão', 'R1',
      'Rev. R1',
      'Primeira emissão',
    ]));
    // O quadro de revisões cresce o bloco em uma linha de 6 mm.
    const semRev = sheet({ titleBlock: s.titleBlock });
    expect(furnitureParts(projectWith(s), s, 'pt').fills[0]!.polygons[0]![0]![2]!.y - furnitureParts(projectWith(semRev), semRev, 'pt').fills[0]!.polygons[0]![0]![2]!.y).toBeCloseTo(6, 9);
  });

  it('campos de pessoas nascem vazios e não aparecem dados de exemplo', () => {
    const s = sheet({ titleBlock: { ...emptyTitleBlock(), project: 'Casa', preventiveTitle: 'Casa', date: '17/12/2026' } });
    const texts = furnitureParts(projectWith(s), s, 'pt').texts.map((x) => x.text);
    expect(texts).toEqual(expect.arrayContaining(['Título do projeto preventivo', 'Casa', 'Data', '17/12/2026']));
    // Os rótulos aparecem com o valor vazio; nenhum nome ou registro de exemplo é preenchido.
    expect(texts.filter((x) => x.startsWith('Responsável técnico'))).toEqual(['Responsável técnico']);
    expect(texts.filter((x) => x.startsWith('Segundo responsável'))).toEqual(['Segundo responsável técnico']);
    expect(texts.filter((x) => x.startsWith('Registro'))).toEqual(['Registro do responsável técnico', 'Registro do segundo responsável']);
    // Fora os rótulos, só o que foi preenchido: título, data e número (o nome da prancha vem dela).
    const labels = ['Título do projeto preventivo', 'Nº da prancha', 'Situação da análise', 'Escala', 'Endereço', 'Responsável técnico', 'Registro do responsável técnico', 'Segundo responsável técnico', 'Registro do segundo responsável', 'Data', 'Revisão', 'Prancha'];
    expect(texts.filter((x) => !labels.includes(x) && ![s.number, s.name, 'Casa', '17/12/2026'].includes(x) && !/^(sem escala|1:\d+)$/i.test(x))).toEqual([]);
    expect(texts.some((x) => /exemplo|sample/i.test(x))).toBe(false);
  });

  it('os rótulos novos existem nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const key of ['preventiveTitle', 'analysisStatus', 'responsibleRegistration', 'responsible2', 'responsible2Registration'] as const) {
        expect(stampFieldLabel(key, lang).trim().length, `${lang}.${key}`).toBeGreaterThan(0);
      }
    }
    expect(stampFieldLabel('preventiveTitle', 'en')).toBe('Preventive project title');
    expect(stampFieldLabel('analysisStatus', 'es')).toBe('Situación del análisis');
    expect(stampFieldLabel('responsible2', 'de')).toBe('Zweiter Fachverantwortlicher');
    expect(stampFieldLabel('responsibleRegistration', 'fr')).toBe('Numéro d’inscription du responsable technique');
    expect(stampFieldLabel('analysisStatus', 'it')).toBe('Stato dell’analisi');
    expect(stampFieldLabel('responsible2Registration', 'pl')).toBe('Rejestr drugiej osoby odpowiedzialnej');
  });

  it('o modelo embutido desenha dentro do bloco e o PDF/DXF recebem o mesmo carimbo', () => {
    const s = sheet({ titleBlock: { ...emptyTitleBlock(), project: 'Casa', preventiveTitle: 'Preventivo da Casa', responsible: '', date: '17/12/2026' } });
    const p = projectWith(s);
    const f = furnitureParts(p, s, 'pt');
    expect(f.texts.length).toBeGreaterThan(0);
    for (const t of f.texts) {
      expect(t.at.x).toBeGreaterThanOrEqual(10);
      expect(t.at.y).toBeGreaterThanOrEqual(10);
    }
    const list = buildSheetDrawList(p, s.id, 'pt')!;
    expect(list.groups.at(-1)!.texts).toEqual(f.texts);
    expect(PREVENTIVE_STAMP.elements.flatMap((e) => (e.kind === 'grid' ? e.cells.filter((c) => c.field) : [])).length).toBeGreaterThanOrEqual(12);
  });
});

describe('quadro de áreas por pavimento', () => {
  const ring = (pts: Array<[number, number]>): Vec2[] => pts.map(([x, y]) => ({ x, y }));
  function casa(): Project {
    const p = createEmptyProject('Casa');
    const pts = ring([[0, 0], [0, 8], [10, 8], [10, 0]]);
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length]!;
      p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i + 1 };
    });
    // Pátio interno de 2 × 2 m (vazio descontado da área fechada).
    const patio = ring([[4, 3], [4, 5], [6, 5], [6, 3]]);
    patio.forEach((a, i) => {
      const b = patio[(i + 1) % patio.length]!;
      p.elements[`p${i}`] = { ...makeWall({ id: `p${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: 10 + i };
    });
    p.elements.r1 = { ...makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '101', point: { x: 2, y: 2 } }), order: 20 };
    p.nextOrder = 21;
    return p;
  }

  it('mostra uma linha por pavimento com área fechada, externas computadas, área construída e total', () => {
    const p = casa();
    const vp: SheetViewport = { id: 'v', view: { kind: 'areaTable', scope: 'levels' }, at: { x: 20, y: 20 }, size: { w: 180, h: 80 }, scale: 100 };
    const parts = areaTablePartsOf(p, vp, 'pt');
    const texts = parts.texts.map((x) => x.text);
    expect(texts).toContain(t('pt', 'rn_sheet_area_table_levels'));
    expect(texts).toContain(t('pt', 'rn_col_floor'));
    expect(texts).toContain(t('pt', 'rn_col_closed_area'));
    expect(texts).toContain(t('pt', 'rn_col_external_area'));
    expect(texts).toContain(t('pt', 'rn_col_built_area'));
    expect(texts).toContain('Térreo');
    expect(texts).toContain('Pavimento 2');
    // 10,368 × 8,368 − 4,000 = 82,759424 m² → 82,76; segundo pavimento sem paredes = 0,00; total = 82,76.
    // O térreo tem 82,76 na área fechada e na construída; o total repete as duas → quatro células.
    expect(texts.filter((x) => x === '82,76')).toHaveLength(4);
    expect(texts.filter((x) => x === '0,00').length).toBeGreaterThanOrEqual(2);
    expect(texts).toContain(t('pt', 'rn_sheet_schedule_total'));
  });

  it('filtra um pavimento e calcula o tamanho pelas linhas (pavimentos + total)', () => {
    const p = casa();
    expect(areaTableLevelsSizeMm(p, { kind: 'areaTable', scope: 'levels' })).toEqual({ w: 180, h: 37.8 });
    expect(areaTableLevelsSizeMm(p, { kind: 'areaTable', scope: 'levels', levelId: 'lv_1' })).toEqual({ w: 180, h: 33.2 });
    const vp: SheetViewport = { id: 'v', view: { kind: 'areaTable', scope: 'levels', levelId: 'lv_1' }, at: { x: 20, y: 20 }, size: { w: 180, h: 80 }, scale: 100 };
    const texts = areaTablePartsOf(p, vp, 'pt').texts.map((x) => x.text);
    expect(texts).toContain('Pavimento 2');
    expect(texts).not.toContain('Térreo');
  });

  it('mover a vista no papel não recalcula o quadro nem as outras vistas (cache por vista)', () => {
    const p = casa();
    const plan: SheetViewport = { id: 'vp_plan', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 100 };
    const table: SheetViewport = { id: 'vp_area', view: { kind: 'areaTable', scope: 'levels' }, at: { x: 240, y: 20 }, size: { w: 180, h: 80 }, scale: 100 };
    const s1 = sheet({ viewports: [plan, table] });
    const p1 = { ...p, sheets: [s1] };
    sheetCacheStats.clear();
    const l1 = buildSheetLayers(p1, s1.id, 'pt')!;
    expect(sheetCacheStats.parts()).toMatchObject({ misses: 2, hits: 0 });
    const moved: SheetViewport = { ...table, at: { x: 300, y: 120 } };
    const s2 = sheet({ viewports: [plan, moved] });
    const p2 = { ...p, sheets: [s2] };
    const l2 = buildSheetLayers(p2, s2.id, 'pt')!;
    expect(sheetCacheStats.parts().misses).toBe(2);
    expect(l2.layers[0]!.parts).toBe(l1.layers[0]!.parts);
    expect(l2.layers[1]!.parts).toBe(l1.layers[1]!.parts);
    expect(l2.layers[1]!.shift).toEqual({ x: 60, y: 100 });
  });
});
