import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  chamadasDoElemento,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makePile,
  projectSheets,
  sheetDimsMm,
  sheetInnerBox,
  sheetOf,
  stampBoxOf,
  viewportIssue,
  type ArmaduraDef,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { addSheetAction, sheetsPdfOf } from './sheetActions.ts';
import { insertViewsWithMode } from './sheetInsertPreview.ts';
import { naturalScaleOf } from './sheetInsert.ts';
import { chaveDaFonteDeVista, gruposDeVistas } from './sheetInsertSources.ts';
import { criarPranchaDetalhamento } from './pranchaDetalhamento.ts';
import { sheetDxf } from './dxfSheet.ts';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (bitolaMm = 5): ArmaduraDef => ({ papel: 'estribo', bitolaMm, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });
const malha = (dir: 'x' | 'y', bitolaMm = 10): ArmaduraDef => ({ papel: 'malha', direcao: dir, face: 'inferior', bitolaMm, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' });

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Casa detalhada'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [long(10, 2), estribo()] } });
  s.exec({ type: 'upsertFootingType', footingType: { ...s.project.footingTypes!['ft_iso_100x100']!, armadura: [malha('x'), malha('y')] } });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, marca: 'V1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'S1' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'e1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 6, y: 0 }, length: 4, marca: 'E1' }) });
  return s;
}

const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean =>
  a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;
const boxOf = (v: SheetViewport) => ({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h });

function textoPdf(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}

describe('Adicionar vista → Detalhe de armadura', () => {
  it('lista marca/elemento no grupo próprio e usa as escalas de convenção', () => {
    const s = projeto();
    const grupos = gruposDeVistas(s.project, 'pt');
    const grupo = grupos.find((g) => g.tipo === 'armadura');
    expect(grupo?.titulo).toBe('Detalhe de armadura');
    const fontes = grupo?.fontes ?? [];
    expect(fontes.some((f) => f.key === 'armadura:m:beam:V1')).toBe(true);
    expect(fontes.some((f) => f.key === 'armadura:m:column:P1')).toBe(true);
    expect(fontes.some((f) => f.key === 'armadura:m:pile:E1')).toBe(true);
    const v1 = fontes.find((f) => f.key === 'armadura:m:beam:V1')!;
    expect(chaveDaFonteDeVista(v1.view)).toBe(v1.key);
    expect(naturalScaleOf(s.project, { kind: 'armaduraDetail', marca: 'V1', elementKind: 'beam', part: 'elevation' })).toBe(50);
    expect(naturalScaleOf(s.project, { kind: 'armaduraDetail', marca: 'V1', elementKind: 'beam', part: 'section' })).toBe(25);
    expect(naturalScaleOf(s.project, { kind: 'armaduraDetail', marca: 'P1', elementKind: 'column', part: 'section' })).toBe(20);
    expect(naturalScaleOf(s.project, { kind: 'armaduraDetail', marca: 'P1', elementKind: 'column', part: 'elevation' })).toBe(35);
    expect(naturalScaleOf(s.project, { kind: 'armaduraDetail', marca: 'S1', elementKind: 'footing', part: 'plan' })).toBe(25);
    expect(naturalScaleOf(s.project, { kind: 'armaduraDetail', marca: 'E1', elementKind: 'pile', part: 'elevation' })).toBe(25);
    // Resumo de aço também aparece nas tabelas do projeto com armadura.
    const tabelas = grupos.flatMap((g) => g.fontes).flatMap((f) => (f.view.kind === 'scheduleTable' ? [f.view.table] : []));
    expect(tabelas).toContain('resumoAco');
  });

  it('insere as partes da viga (1:50 + corte 1:25) com as barras visíveis na prancha', () => {
    const s = projeto();
    const sheetId = addSheetAction(s);
    const ids = insertViewsWithMode(s, sheetId, [{ kind: 'armaduraDetail', marca: 'V1', elementKind: 'beam' }], 'natural');
    expect(ids).toHaveLength(2);
    const sheet = sheetOf(s.project, sheetId)!;
    const vps = sheet.viewports;
    expect(vps.map((v) => v.scale)).toEqual([50, 25]);
    expect(vps.map((v) => (v.view.kind === 'armaduraDetail' ? v.view.part : null))).toEqual(['elevation', 'section']);
    const list = buildSheetDrawList(s.project, sheetId, 'pt')!;
    const detailGroups = list.groups.slice(0, 2);
    expect(detailGroups.every((g) => g.paths.length > 0 && g.texts.length > 0)).toBe(true);
    expect(detailGroups.some((g) => g.fills.length > 0)).toBe(true);
    const callout = chamadasDoElemento(s.project, 'b1')[0]!.chamada;
    expect(list.groups.flatMap((g) => g.texts.map((t) => t.text))).toContain(callout);
    // Legenda: nome do elemento/marca + parte e escala.
    expect(list.groups.at(-1)!.texts.some((t) => t.text.includes('V1') && t.text.includes('Elevação'))).toBe(true);
    expect(list.groups.at(-1)!.texts.map((t) => t.text)).toContain('1:50');
  });
});

describe('Criar prancha de detalhamento', () => {
  it('monta A1 paisagem em grade com vistas, tabelas, resumo no canto superior direito e carimbo, sem sobreposição', () => {
    const s = projeto();
    const r = criarPranchaDetalhamento(s, { ids: ['b1', 'c1', 'f1'] });
    expect(r.grupos).toBe(3);
    expect(r.elementos).toBe(3);
    const sheet = sheetOf(s.project, r.sheetId)!;
    expect(sheet.size).toBe('A1');
    expect(sheet.orientation).toBe('landscape');
    expect(sheetDimsMm(sheet)).toEqual({ w: 841, h: 594 });
    expect(sheet.name).toBe('Detalhamento estrutural');
    expect(sheet.titleBlock.project).toBe('Casa detalhada');
    // 3 elementos × (2 vistas de armadura + 1 tabela de ferros) + 1 resumo de aço = 10 vistas.
    expect(sheet.viewports).toHaveLength(10);
    expect(r.viewports).toBe(10);
    const inner = sheetInnerBox(sheet);
    const stamp = stampBoxOf(s.project, sheet);
    for (const vp of sheet.viewports) expect(viewportIssue(sheet, vp), JSON.stringify(vp.view)).toBeNull();
    for (let i = 0; i < sheet.viewports.length; i++) {
      expect(overlap(boxOf(sheet.viewports[i]!), stamp), `carimbo ${i}`).toBe(false);
      for (let j = i + 1; j < sheet.viewports.length; j++) {
        expect(overlap(boxOf(sheet.viewports[i]!), boxOf(sheet.viewports[j]!)), `${i}×${j}`).toBe(false);
      }
    }
    const resumoVp = sheet.viewports.find((v) => v.view.kind === 'scheduleTable' && v.view.table === 'resumoAco')!;
    expect(resumoVp).toBeDefined();
    expect(resumoVp.at.x + resumoVp.size.w).toBeCloseTo(inner.x1, 6);
    expect(resumoVp.at.y + resumoVp.size.h).toBeCloseTo(inner.y1, 6);
    const ferros = sheet.viewports.filter((v) => v.view.kind === 'scheduleTable' && v.view.table === 'ferros');
    expect(ferros).toHaveLength(3);
    expect(ferros.map((v) => (v.view.kind === 'scheduleTable' ? `${v.view.elementKind}:${v.view.marca}` : '')).sort()).toEqual(['beam:V1', 'column:P1', 'footing:S1']);
    const detalhes = sheet.viewports.filter((v) => v.view.kind === 'armaduraDetail');
    expect(detalhes).toHaveLength(6);
    expect(detalhes.map((v) => v.scale)).toEqual([10, 10, 10, 10, 10, 10]);

    const list = buildSheetDrawList(s.project, sheet.id, 'pt')!;
    const textos = list.groups.flatMap((g) => g.texts.map((t) => t.text));
    expect(textos).toContain('Resumo de aço');
    expect(textos).toContain('Tabela de ferros');
    expect(textos).toContain(chamadasDoElemento(s.project, 'b1')[0]!.chamada);
    expect(textos).toContain(chamadasDoElemento(s.project, 'c1')[0]!.chamada);
    const pdf = textoPdf(sheetsPdfOf(s.project, 'pt')!);
    expect(pdf).toContain('Tabela de ferros');
    expect(pdf).toContain('Resumo de a');
    expect(pdf).toContain('PESO');
    expect(pdf).toContain('COMP. UNIT.');
    // O PDF codifica o símbolo de diâmetro em octal e escapa parênteses; confere a chamada e os números da tabela.
    expect(pdf).toContain('2 N1');
    expect(pdf).toContain('C=494');
    expect(pdf).toContain('494');
    const dxf = sheetDxf(s.project, sheet.id, { units: 'mm', lang: 'pt' });
    expect(dxf).toContain('Tabela de ferros');
    expect(dxf).toContain('Resumo de a');
    expect(dxf).toContain('PESO');
    expect(dxf).toContain('COMP. UNIT.');
    expect(dxf).toContain('N1');
    expect(dxf).toContain('C=494');
    expect(dxf).toContain('494');
    // No DXF as barras saem como polilinhas (o escritor não leva preenchimentos; os pontos também têm contorno fechado).
    expect((dxf.match(/POLYLINE/g) ?? []).length).toBeGreaterThan(20);

    // Editável depois como qualquer prancha: mover e redimensionar uma vista com desfazer.
    const vp0 = sheet.viewports.find((v) => v.view.kind === 'armaduraDetail')!;
    const beforeMove = { ...vp0.at };
    const afterMove = { x: inner.x0 + 2, y: inner.y0 + 2 };
    s.exec({ type: 'updateViewport', sheetId: sheet.id, id: vp0.id, patch: { at: afterMove } }, 'Mover vista');
    expect(sheetOf(s.project, sheet.id)!.viewports.find((v) => v.id === vp0.id)!.at).toEqual(afterMove);
    s.undo();
    expect(sheetOf(s.project, sheet.id)!.viewports.find((v) => v.id === vp0.id)!.at).toEqual(beforeMove);

    // Um único desfazer cria/remove a prancha inteira; refazer devolve.
    s.undo();
    expect(projectSheets(s.project).some((x) => x.id === sheet.id)).toBe(false);
    s.redo();
    expect(projectSheets(s.project).some((x) => x.id === sheet.id)).toBe(true);
  });


  it('com 25 vigas longas divide em folhas A-101, A-102... mantendo cada elemento inteiro na sua folha', () => {
    const s = projeto();
    for (let i = 0; i < 24; i++) {
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `bv${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: i }, b: { x: 12, y: i }, marca: `V${i + 2}` }) });
    }
    const ids = ['b1', ...Array.from({ length: 24 }, (_, i) => `bv${i}`)];
    const r = criarPranchaDetalhamento(s, { ids });
    expect(r.grupos).toBe(25);
    const sheetIds = r.sheetIds ?? [r.sheetId];
    expect(sheetIds.length).toBeGreaterThanOrEqual(2);
    const sheets = sheetIds.map((id) => sheetOf(s.project, id)!);
    expect(sheets.map((x) => x.number)).toEqual(sheetIds.map((_, i) => `A-${101 + i}`));
    for (const sheet of sheets) {
      const inner = sheetInnerBox(sheet);
      const stamp = stampBoxOf(s.project, sheet);
      for (const vp of sheet.viewports) {
        expect(viewportIssue(sheet, vp)).toBeNull();
        expect(overlap(boxOf(vp), stamp)).toBe(false);
        expect(vp.at.x).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
        expect(vp.at.y).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
        expect(vp.at.x + vp.size.w).toBeLessThanOrEqual(inner.x1 + 1e-6);
        expect(vp.at.y + vp.size.h).toBeLessThanOrEqual(inner.y1 + 1e-6);
      }
      for (let i = 0; i < sheet.viewports.length; i++) {
        for (let j = i + 1; j < sheet.viewports.length; j++) {
          expect(overlap(boxOf(sheet.viewports[i]!), boxOf(sheet.viewports[j]!))).toBe(false);
        }
      }
    }
    for (const id of ids) {
      const marca = (s.project.elements[id] as { marca: string }).marca;
      const folhasComMarca = new Set<number>();
      for (const [i, sheet] of sheets.entries()) {
        if (sheet.viewports.some((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === id)) folhasComMarca.add(i);
        if (sheet.viewports.some((v) => v.view.kind === 'scheduleTable' && v.view.table === 'ferros' && v.view.marca === marca)) folhasComMarca.add(i);
      }
      expect(folhasComMarca.size, marca).toBe(1);
    }
  });

  it('sem seleção usa todos os elementos com armadura, inclusive estaca com tipo padrão', () => {
    const s = projeto();
    const r = criarPranchaDetalhamento(s);
    expect(r.grupos).toBe(4);
    expect(r.elementos).toBe(4);
    const sheet = sheetOf(s.project, r.sheetId)!;
    expect(sheet.viewports.filter((v) => v.view.kind === 'armaduraDetail')).toHaveLength(8);
    for (const vp of sheet.viewports) expect(viewportIssue(sheet, vp)).toBeNull();
  });

  it('sem elemento com armadura recusa com mensagem; seleção sem armadura também', () => {
    const vazio = new ProjectStore(createEmptyProject('Vazio'));
    expect(() => criarPranchaDetalhamento(vazio)).toThrow(/Nenhum elemento estrutural/);
    const s = projeto();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_sem', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 3, y: 3 }, height: 3, armadura: [] }) });
    expect(() => criarPranchaDetalhamento(s, { ids: ['c_sem'] })).toThrow(/Nenhum elemento estrutural/);
  });
});
