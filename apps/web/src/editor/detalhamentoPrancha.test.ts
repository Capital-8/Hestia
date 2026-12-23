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
  const conferirFolha = (s: ProjectStore, sheetId: string): void => {
    const sheet = sheetOf(s.project, sheetId)!;
    const inner = sheetInnerBox(sheet);
    const stamp = stampBoxOf(s.project, sheet);
    for (const vp of sheet.viewports) {
      expect(viewportIssue(sheet, vp), JSON.stringify(vp.view)).toBeNull();
      expect(overlap(boxOf(vp), stamp), `carimbo ${vp.id}`).toBe(false);
      expect(vp.at.x).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
      expect(vp.at.y).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
      expect(vp.at.x + vp.size.w).toBeLessThanOrEqual(inner.x1 + 1e-6);
      expect(vp.at.y + vp.size.h).toBeLessThanOrEqual(inner.y1 + 1e-6);
    }
    for (let i = 0; i < sheet.viewports.length; i++) {
      for (let j = i + 1; j < sheet.viewports.length; j++) {
        expect(overlap(boxOf(sheet.viewports[i]!), boxOf(sheet.viewports[j]!)), `${i}×${j}`).toBe(false);
      }
    }
  };
  const elementosDaFolha = (s: ProjectStore, sheetId: string): string[] =>
    [...new Set(sheetOf(s.project, sheetId)!.viewports.flatMap((v) => (v.view.kind === 'armaduraDetail' && v.view.elementId !== undefined ? [v.view.elementId] : [])))].sort();

  it('cria uma folha por tipo e pavimento, com a composição da aba e o resumo no canto superior direito', () => {
    const s = projeto();
    const r = criarPranchaDetalhamento(s, { ids: ['b1', 'c1', 'f1'] });
    expect(r.grupos).toBe(3);
    expect(r.elementos).toBe(3);
    expect(r.sheetIds).toHaveLength(3);
    const sheets = r.sheetIds.map((id) => sheetOf(s.project, id)!);
    const nivel = s.project.levels.find((n) => n.id === 'lv_0')!.name;
    expect(sheets.map((x) => x.name)).toEqual(['Fundação', `Pilares – ${nivel}`, `Vigas – ${nivel}`]);
    expect(r.sheetIds.map((id) => elementosDaFolha(s, id))).toEqual([['f1'], ['c1'], ['b1']]);
    let total = 0;
    for (const sheet of sheets) {
      total += sheet.viewports.length;
      // a folha é o menor formato em que as peças cabem (nada de A1 quase vazia)
      expect(['A3', 'A2', 'A1']).toContain(sheet.size);
      expect(sheetDimsMm(sheet).w).toBeLessThanOrEqual(841);
      expect(sheet.titleBlock.project).toBe('Casa detalhada');
      conferirFolha(s, sheet.id);
      const inner = sheetInnerBox(sheet);
      const resumoVp = sheet.viewports.find((v) => v.view.kind === 'scheduleTable' && v.view.table === 'resumoAco')!;
      expect(resumoVp.at.x + resumoVp.size.w).toBeCloseTo(inner.x1, 6);
      expect(resumoVp.at.y + resumoVp.size.h).toBeCloseTo(inner.y1, 6);
    }
    expect(r.viewports).toBe(total);
    expect(sheets.some((x) => x.size !== 'A1')).toBe(true);

    // Pedir de novo não duplica nada.
    const de_novo = criarPranchaDetalhamento(s, { ids: ['b1', 'c1', 'f1'] });
    expect(de_novo.viewports).toBe(0);
    expect(projectSheets(s.project)).toHaveLength(3);

    const sheet = sheets[2]!;
    const inner = sheetInnerBox(sheet);
    const list = buildSheetDrawList(s.project, sheet.id, 'pt')!;
    const textos = list.groups.flatMap((g) => g.texts.map((t) => t.text));
    // O título traz o escopo da soma e não se repete na legenda da vista.
    expect(textos.filter((t) => t.startsWith('Resumo de aço'))).toEqual([expect.stringMatching(/^Resumo de aço - .*\)$/)]);
    expect(textos).toContain('TABELA DE FERROS');
    expect(textos).toContain(chamadasDoElemento(s.project, 'b1')[0]!.chamada);

    const pdf = textoPdf(sheetsPdfOf(s.project, 'pt')!);
    expect(pdf).toContain('TABELA DE FERROS');
    expect(pdf).toContain('Resumo de a');
    expect(pdf).toContain('PESO');
    expect(pdf).toContain('C. UNIT');
    // O PDF codifica o símbolo de diâmetro em octal e escapa parênteses; confere a chamada e os números da tabela.
    expect(pdf).toContain('2 N1');
    expect(pdf).toContain('C=494');
    expect(pdf).toContain('494');
    const dxf = sheetDxf(s.project, sheet.id, { units: 'mm', lang: 'pt' });
    expect(dxf).toContain('TABELA DE FERROS');
    expect(dxf).toContain('Resumo de a');
    expect(dxf).toContain('PESO');
    expect(dxf).toContain('C. UNIT');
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


  it('com 25 vigas de vãos diferentes divide em folhas seguidas, mantendo cada viga inteira na sua folha', () => {
    const s = projeto();
    for (let i = 0; i < 24; i++) {
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `bv${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: i }, b: { x: 8 + i * 0.1, y: i }, marca: `V${i + 2}` }) });
    }
    const ids = ['b1', ...Array.from({ length: 24 }, (_, i) => `bv${i}`)];
    const r = criarPranchaDetalhamento(s, { ids });
    expect(r.grupos).toBe(25);
    expect(r.sheetIds.length).toBeGreaterThanOrEqual(2);
    const sheets = r.sheetIds.map((id) => sheetOf(s.project, id)!);
    expect(sheets.map((x) => x.number)).toEqual(r.sheetIds.map((_, i) => `E-${101 + i}`));
    for (const sheet of sheets) conferirFolha(s, sheet.id);
    for (const id of ids) {
      const folhas = r.sheetIds.filter((sh) => elementosDaFolha(s, sh).includes(id));
      expect(folhas.length, id).toBe(1);
    }
  });

  it('vigas iguais viram um desenho só', () => {
    const s = projeto();
    for (let i = 0; i < 4; i++) {
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `bv${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 3 + i * 2 }, b: { x: 7, y: 3 + i * 2 }, marca: `V${i + 2}` }) });
    }
    const r = criarPranchaDetalhamento(s, { ids: ['bv0', 'bv1', 'bv2', 'bv3'] });
    expect(r.grupos).toBe(1);
    expect(r.elementos).toBe(4);
    expect(elementosDaFolha(s, r.sheetId)).toEqual(['bv0']);
    const textos = buildSheetDrawList(s.project, r.sheetId, 'pt')!.groups.flatMap((g) => g.texts.map((t) => t.text));
    expect(textos.some((t) => t.includes('V2=V3=V4=V5'))).toBe(true);
  });

  it('sem seleção usa todos os elementos com armadura, inclusive estaca com tipo padrão', () => {
    const s = projeto();
    const r = criarPranchaDetalhamento(s);
    expect(r.grupos).toBe(4);
    expect(r.elementos).toBe(4);
    expect([...new Set(r.sheetIds.flatMap((id) => elementosDaFolha(s, id)))].sort()).toEqual(['b1', 'c1', 'e1', 'f1']);
    for (const id of r.sheetIds) conferirFolha(s, id);
  });

  it('sem elemento com armadura recusa com mensagem; seleção sem armadura também', () => {
    const vazio = new ProjectStore(createEmptyProject('Vazio'));
    expect(() => criarPranchaDetalhamento(vazio)).toThrow(/Nenhum elemento estrutural/);
    const s = projeto();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c_sem', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 3, y: 3 }, height: 3, armadura: [] }) });
    expect(() => criarPranchaDetalhamento(s, { ids: ['c_sem'] })).toThrow(/Nenhum elemento estrutural/);
  });
});
