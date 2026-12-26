import { describe, expect, it } from 'vitest';
import { ProjectStore, cloneStampTemplate, CLASSIC_STAMP, createEmptyProject, sheetOf, stampBoxOf, viewportIssue } from '@hestia/model';
import { addSheetAction, addViewAction } from './sheetActions.ts';
import {
  addFreeImageAction, addFreeTextAction, addSheetFromTemplateAction, applySheetTemplateAction, newGuide, removeStampTemplateAction,
  saveSheetTemplateAction, saveStampTemplateAction, setGuidesAction, setSheetStampAction, sheetTemplateFromSheet, updateFreeTextAction,
} from './stampActions.ts';
import { clearDecodedImages, pdfSheetOf, prepareSheetImages, registerDecodedImage, sheetImageSources } from './sheetImages.ts';
import { sheetsPdfOf } from './sheetActions.ts';
import { sheetDxf } from './dxfSheet.ts';
import { buildSheetDrawList } from '@hestia/render';

const PNG = `data:image/png;base64,${Buffer.from(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 20])).toString('base64')}`;
const text = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('modelos de prancha', () => {
  it('cria prancha de um modelo embutido, com papel, margem e carimbo, e desfaz', () => {
    const s = new ProjectStore(createEmptyProject());
    const r = addSheetFromTemplateAction(s, 'builtin:a1-side');
    expect('id' in r).toBe(true);
    const sh = sheetOf(s.project, (r as { id: string }).id)!;
    expect(sh).toMatchObject({ size: 'A1', orientation: 'landscape', margin: 10, stamp: { templateId: 'builtin:side', anchor: 'bottom-right' } });
    s.undo();
    expect(s.project.sheets ?? []).toHaveLength(0);
    expect('error' in addSheetFromTemplateAction(s, 'nao-existe')).toBe(true);
  });

  it('trocar o modelo mantém as vistas e reencaixa o que não cabe mais', () => {
    const s = new ProjectStore(createEmptyProject());
    const id = addSheetAction(s);
    const vp = addViewAction(s, id, { kind: 'plan', levelId: 'lv_0' }, 100);
    expect(applySheetTemplateAction(s, id, 'builtin:a4-compact')).toBeNull();
    const sh = sheetOf(s.project, id)!;
    expect(sh.size).toBe('A4');
    expect(sh.orientation).toBe('portrait');
    expect(sh.stamp?.templateId).toBe('builtin:compact');
    expect(sh.viewports.map((v) => v.id)).toEqual([vp]);
    expect(viewportIssue(sh, sh.viewports[0]!)).toBeNull();
    s.undo();
    expect(sheetOf(s.project, id)!.size).toBe('A3');
    expect(sheetOf(s.project, id)!.viewports).toHaveLength(1);
  });

  it('modelo do projeto vindo de uma prancha, com papel personalizado', () => {
    const s = new ProjectStore(createEmptyProject());
    const id = addSheetAction(s);
    s.exec({ type: 'updateSheet', id, patch: { paperMm: { w: 500, h: 700 } } }, 'x');
    const tpl = sheetTemplateFromSheet(sheetOf(s.project, id)!, 'Meu papel', 'stt_1');
    expect(saveSheetTemplateAction(s, tpl)).toBeNull();
    const r = addSheetFromTemplateAction(s, 'stt_1') as { id: string };
    expect(sheetOf(s.project, r.id)!.paperMm).toEqual({ w: 500, h: 700 });
  });

  it('carimbo do projeto: gravar, usar, e recusar excluir em uso', () => {
    const s = new ProjectStore(createEmptyProject());
    const id = addSheetAction(s);
    expect(saveStampTemplateAction(s, cloneStampTemplate(CLASSIC_STAMP, 'stp_1', 'Meu'))).toBeNull();
    expect(setSheetStampAction(s, id, { templateId: 'stp_1', anchor: 'top-left' })).toBeNull();
    expect(removeStampTemplateAction(s, 'stp_1')).not.toBeNull();
    expect(setSheetStampAction(s, id, { templateId: 'nao' })).not.toBeNull();
    const box = stampBoxOf(s.project, sheetOf(s.project, id)!);
    expect(box.y).toBeGreaterThan(200);
    expect(box.x).toBe(25);
  });
});

describe('layout livre', () => {
  it('texto e imagem livres: entram fora do carimbo, editam, travam e desfazem', () => {
    const s = new ProjectStore(createEmptyProject());
    const id = addSheetAction(s);
    const t = addFreeTextAction(s, id, 'Nota');
    const i = addFreeImageAction(s, id, PNG);
    const sh = sheetOf(s.project, id)!;
    const stamp = stampBoxOf(s.project, sh);
    for (const v of sh.viewports) {
      const overlap = v.at.x < stamp.x + stamp.w && stamp.x < v.at.x + v.size.w && v.at.y < stamp.y + stamp.h && stamp.y < v.at.y + v.size.h;
      expect(overlap).toBe(false);
      expect(v.frame).toBe(false);
    }
    expect(updateFreeTextAction(s, id, t, { text: 'Outra', sizeMm: 5 })).toBeNull();
    expect(sheetOf(s.project, id)!.viewports.find((v) => v.id === t)!.view).toMatchObject({ text: 'Outra', sizeMm: 5 });
    expect(updateFreeTextAction(s, id, i, { text: 'x' })).not.toBeNull();
    s.undo();
    expect(sheetOf(s.project, id)!.viewports.find((v) => v.id === t)!.view).toMatchObject({ text: 'Nota' });
  });

  it('guias gravam com desfazer e a lista de desenho não as leva', () => {
    const s = new ProjectStore(createEmptyProject());
    const id = addSheetAction(s);
    expect(setGuidesAction(s, id, [newGuide('x', 100), newGuide('y', 50)])).toBeNull();
    expect(sheetOf(s.project, id)!.guides).toHaveLength(2);
    expect(setGuidesAction(s, id, [{ id: 'g', axis: 'x', at: NaN }])).not.toBeNull();
    const n = buildSheetDrawList(s.project, id, 'pt')!.groups.reduce((a, g) => a + g.paths.length, 0);
    s.undo();
    expect(sheetOf(s.project, id)!.guides).toBeUndefined();
    expect(buildSheetDrawList(s.project, id, 'pt')!.groups.reduce((a, g) => a + g.paths.length, 0)).toBe(n);
  });
});

describe('PDF e DXF com o carimbo do modelo', () => {
  it('PDF leva os textos do carimbo personalizado e a imagem decodificada', async () => {
    clearDecodedImages();
    const s = new ProjectStore(createEmptyProject());
    const id = addSheetAction(s);
    const tpl = cloneStampTemplate(CLASSIC_STAMP, 'stp_1', 'Meu');
    tpl.elements.push({ id: 'g', kind: 'logo', x: 0, y: 0, w: 10, h: 10, src: PNG }, { id: 'ad', kind: 'field', field: 'address', x: 3, y: 36, w: 50, h: 4, sizeMm: 2, label: '' });
    saveStampTemplateAction(s, tpl);
    setSheetStampAction(s, id, { templateId: 'stp_1' });
    s.exec({ type: 'updateSheet', id, patch: { titleBlock: { ...sheetOf(s.project, id)!.titleBlock, address: 'Rua Azul 7' } } }, 'x');
    addFreeImageAction(s, id, PNG);
    expect(sheetImageSources(s.project)).toEqual([PNG]);
    // Sem preparo, a imagem fica fora do PDF; com preparo entra.
    expect(text(sheetsPdfOf(s.project)!)).not.toContain('/Subtype /Image');
    await prepareSheetImages(s.project, async () => ({ pixelsW: 2, pixelsH: 1, rgb: new Uint8Array(6) }));
    const pdf = text(sheetsPdfOf(s.project)!);
    expect(pdf).toContain('(Rua Azul 7)');
    expect(pdf).toContain('/Subtype /Image');
    expect((pdf.match(/ Do/g) ?? []).length).toBe(2);
    registerDecodedImage('x', { pixelsW: 1, pixelsH: 1, rgb: new Uint8Array(3) });
    const list = buildSheetDrawList(s.project, id, 'pt')!;
    expect(pdfSheetOf(list).groups.flatMap((g) => g.images ?? []).every((im) => im.pixels)).toBe(true);
    clearDecodedImages();
  });

  it('leva todas as imagens, mesmo com dezenas delas, e solta as que o projeto deixou de usar', async () => {
    clearDecodedImages();
    const s = new ProjectStore(createEmptyProject());
    const id = addSheetAction(s);
    for (let i = 0; i < 40; i++) addFreeImageAction(s, id, `${PNG.slice(0, PNG.indexOf(',') + 1)}${Buffer.concat([Buffer.from(PNG.split(',')[1]!, 'base64'), Buffer.from([i])]).toString('base64')}`);
    expect(sheetImageSources(s.project)).toHaveLength(40);
    let decodificadas = 0;
    const decode = async () => { decodificadas++; return { pixelsW: 1, pixelsH: 1, rgb: new Uint8Array(3) }; };
    await prepareSheetImages(s.project, decode);
    const prontas = () => pdfSheetOf(buildSheetDrawList(s.project, id, 'pt')!).groups.flatMap((g) => g.images ?? []).length;
    expect(prontas()).toBe(40);
    await prepareSheetImages(s.project, decode);
    expect(decodificadas).toBe(40);
    // Outro projeto, sem imagens, solta as anteriores: voltar ao primeiro exige decodificar de novo.
    await prepareSheetImages(createEmptyProject(), decode);
    expect(prontas()).toBe(0);
    clearDecodedImages();
  });

  it('DXF leva os textos do carimbo e o contorno das imagens', () => {
    const s = new ProjectStore(createEmptyProject());
    const id = addSheetAction(s);
    const tpl = cloneStampTemplate(CLASSIC_STAMP, 'stp_1', 'Meu');
    tpl.elements.push({ id: 'g', kind: 'logo', x: 0, y: 0, w: 10, h: 10, src: PNG });
    saveStampTemplateAction(s, tpl);
    setSheetStampAction(s, id, { templateId: 'stp_1' });
    const base = sheetDxf(s.project, id, { units: 'mm', lang: 'pt' });
    expect(base).toContain('Projeto: ');
    // 4 vértices do contorno do logotipo a mais que sem ele.
    setSheetStampAction(s, id, { templateId: 'builtin:classic' });
    const sem = sheetDxf(s.project, id, { units: 'mm', lang: 'pt' });
    expect(base.length).toBeGreaterThan(sem.length);
  });
});
