import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STAMPS,
  CLASSIC_STAMP,
  cloneStampTemplate,
  createEmptyProject,
  emptyTitleBlock,
  sheetInnerBox,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList, buildSheetLayers, drawListOfLayers } from './build.ts';
import { furnitureParts } from './frame.ts';
import { stampPreviewParts } from './stamp.ts';
import { dataUrlImageSize, wrapFreeText } from './freeItems.ts';
import { t as translate } from '../i18n.ts';
import type { SheetPath, SheetText } from './types.ts';

const PNG_1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PNG_40x20 = (() => {
  const head = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 20]);
  return `data:image/png;base64,${Buffer.from(head).toString('base64')}`;
})();

const sheet = (over: Partial<Sheet> = {}): Sheet => ({
  id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
  titleBlock: { ...emptyTitleBlock(), project: 'Casa', client: 'Cliente', author: 'Autor', date: '2026-10-22', revision: 'R0' },
  viewports: [], ...over,
});
const projectWith = (s: Sheet): Project => ({ ...createEmptyProject(), sheets: [s] });

/** Referência: o carimbo fixo das versões anteriores, copiado literalmente (STAMP_W 120, linhas de 8 mm, cabeçalho de 12 mm). */
function legacyStamp(s: Sheet, scales: string): { paths: SheetPath[]; texts: SheetText[]; fillBox: number[] } {
  const box = sheetInnerBox(s);
  const x0 = box.x1 - 120;
  const y0 = box.y0;
  const H = 44 + (s.revisions?.length ?? 0) * 8;
  const top = y0 + H;
  const stampTop = y0 + 44;
  const ink = '#16181c';
  const paths: SheetPath[] = [{ pts: [{ x: x0, y: y0 }, { x: box.x1, y: y0 }, { x: box.x1, y: top }, { x: x0, y: top }], closed: true, widthMm: 0.5, color: ink }];
  for (let i = 1; i <= 4; i++) {
    const y = stampTop - 12 - (i - 1) * 8;
    paths.push({ pts: [{ x: x0, y }, { x: box.x1, y }], closed: false, widthMm: 0.25, color: ink });
  }
  const texts: SheetText[] = [];
  const text = (x: number, y: number, value: string, size = 2.5): number => texts.push({ at: { x, y }, text: value, sizeMm: size, rotation: 0, center: false, color: ink });
  const tb = s.titleBlock;
  text(x0 + 3, stampTop - 8, s.discipline?.trim() ? `${s.number}  ${s.name}  ·  ${s.discipline.trim()}` : `${s.number}  ${s.name}`, 4.5);
  const row = (i: number): number => stampTop - 12 - (i - 1) * 8 - 5;
  text(x0 + 3, row(1), `Projeto: ${tb.project}`);
  text(x0 + 3, row(2), `Cliente: ${tb.client}`);
  text(x0 + 3, row(3), `Autor: ${tb.author}`);
  text(x0 + 62, row(3), `Data: ${tb.date}`);
  text(x0 + 3, row(4), `Revisão: ${tb.revision}`);
  text(x0 + 62, row(4), `Escala: ${tb.scaleNote?.trim() ? tb.scaleNote : scales}`);
  (s.revisions ?? []).forEach((r, i) => {
    const bottom = top - (i + 1) * 8;
    text(x0 + 3, bottom + 3, `Rev. ${r.tag}`, 2.2);
    text(x0 + 22, bottom + 3, r.date, 2.2);
    text(x0 + 48, bottom + 3, r.description, 2.2);
    paths.push({ pts: [{ x: x0, y: bottom }, { x: box.x1, y: bottom }], closed: false, widthMm: 0.25, color: ink });
  });
  return { paths, texts, fillBox: [x0, y0, box.x1, top] };
}

const round = <T,>(v: T): T => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'number' ? Math.round(x * 1e6) / 1e6 : x))) as T;

describe('migração: carimbo antigo = modelo clássico, aparência idêntica', () => {
  const cases: Array<[string, Partial<Sheet>]> = [
    ['simples', {}],
    ['com disciplina e escala própria', { discipline: 'Arquitetura', titleBlock: { ...emptyTitleBlock(), project: 'P', client: 'C', author: 'A', date: 'd', revision: 'r', scaleNote: '1:75' } }],
    ['com revisões', { revisions: [{ tag: 'A', date: '01/01', description: 'Primeira' }, { tag: 'B', date: '02/01', description: 'Segunda', by: 'x' }] }],
    ['A1 retrato, margem 15', { size: 'A1', orientation: 'portrait', margin: 15 }],
  ];
  for (const [name, over] of cases) {
    it(name, () => {
      const s = sheet(over);
      const p = projectWith(s);
      const f = furnitureParts(p, s, 'pt');
      const ref = legacyStamp(s, 'Sem escala');
      // O resto da mobília (moldura da folha) vem antes; o carimbo é o fim da lista.
      expect(round(f.paths.slice(-ref.paths.length))).toEqual(round(ref.paths));
      expect(round(f.texts)).toEqual(round(ref.texts));
      const fill = f.fills[f.fills.length - 1]!;
      expect(fill.color).toBe('#ffffff');
      const ring = fill.polygons[0]![0]!;
      expect([ring[0]!.x, ring[0]!.y, ring[2]!.x, ring[2]!.y].map((n) => Math.round(n * 1e6) / 1e6)).toEqual(ref.fillBox.map((n) => Math.round(n * 1e6) / 1e6));
    });
  }

  it('escalas das vistas aparecem no campo Escala', () => {
    const vp: SheetViewport = { id: 'v', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 100, h: 80 }, scale: 50 };
    const s = sheet({ viewports: [vp] });
    const f = furnitureParts(projectWith(s), s, 'pt');
    expect(f.texts.some((t) => t.text === 'Escala: 1:50')).toBe(true);
  });
});

describe('modelos embutidos desenham dentro do próprio bloco', () => {
  for (const tpl of BUILTIN_STAMPS) {
    it(tpl.id, () => {
      const s = sheet({ stamp: { templateId: tpl.id }, discipline: 'Arq' });
      const p = projectWith(s);
      const f = furnitureParts(p, s, 'pt');
      const inner = sheetInnerBox(s);
      for (const t of f.texts) {
        expect(t.at.x).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
        expect(t.at.y).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
        expect(t.at.y).toBeLessThanOrEqual(inner.y1 + 1e-6);
      }
      expect(f.texts.some((t) => t.text.includes('Casa'))).toBe(true);
    });
  }

  it('faixa e lateral esticam; texto com fit nunca passa da caixa', () => {
    const s = sheet({ stamp: { templateId: 'builtin:compact' }, titleBlock: { ...emptyTitleBlock(), project: 'Um nome de projeto absurdamente comprido para a caixa pequena' } });
    const f = furnitureParts(projectWith(s), s, 'pt');
    // Quebra em linhas antes de reduzir a letra; o nome sai inteiro e cada linha cabe na caixa.
    const lines = f.texts.filter((x) => 'Um nome de projeto absurdamente comprido para a caixa pequena'.includes(x.text) && x.text.length > 5);
    expect(lines.map((x) => x.text).join(' ')).toBe(s.titleBlock.project);
    for (const t of lines) expect(t.text.length * t.sizeMm * 0.6).toBeLessThanOrEqual(58 + 1e-6);
  });

  it('rótulos mudam com o idioma', () => {
    const tpl = cloneStampTemplate(CLASSIC_STAMP, 'stp_1', 'X');
    const s = sheet({ stamp: { templateId: 'stp_1' } });
    const p = { ...projectWith(s), stampTemplates: [tpl] };
    expect(furnitureParts(p, s, 'en').texts.some((t) => t.text === 'Project: Casa')).toBe(true);
    expect(furnitureParts(p, s, 'es').texts.some((t) => t.text === 'Proyecto: Casa')).toBe(true);
  });
});

describe('modelo personalizado', () => {
  const custom = (): Project => {
    const tpl = {
      ...cloneStampTemplate(CLASSIC_STAMP, 'stp_1', 'Meu'),
      elements: [
        { id: 'r', kind: 'rect' as const, x: 0, y: 0, w: 50, h: 20, widthMm: 0.35, fill: '#eeeeee' },
        { id: 'l', kind: 'line' as const, x1: 0, y1: 10, x2: 50, y2: 10, widthMm: 0.2 },
        { id: 't', kind: 'text' as const, x: 2, y: 11, w: 40, h: 6, text: 'Prefeitura', sizeMm: 3, align: 'center' as const },
        { id: 'f', kind: 'field' as const, field: 'address' as const, x: 2, y: 1, w: 46, h: 8, sizeMm: 2.5, label: '' },
        { id: 'g', kind: 'logo' as const, x: 30, y: 11, w: 18, h: 8, src: PNG_40x20 },
      ],
      w: 50,
      h: 20,
      revisions: undefined,
    };
    const s = sheet({ stamp: { templateId: 'stp_1', anchor: 'bottom-left' }, titleBlock: { ...emptyTitleBlock(), address: 'Rua das Flores, 10' } });
    return { ...projectWith(s), stampTemplates: [tpl] };
  };

  it('desenha traços, textos, campo e logotipo na posição escolhida', () => {
    const p = custom();
    const s = p.sheets![0]!;
    const f = furnitureParts(p, s, 'pt');
    expect(f.texts.map((t) => t.text)).toEqual(expect.arrayContaining(['Prefeitura', 'Rua das Flores, 10']));
    const pref = f.texts.find((t) => t.text === 'Prefeitura')!;
    expect(pref.center).toBe(true);
    expect(pref.at.x).toBeCloseTo(10 + 2 + 20);
    expect(f.fills.some((x) => x.color === '#eeeeee')).toBe(true);
    expect(f.images).toHaveLength(1);
    // 40x20 px dentro de 18x8 mm sem deformar: 16x8 mm centrado.
    const im = f.images![0]!;
    expect(im.w).toBeCloseTo(16);
    expect(im.h).toBeCloseTo(8);
    expect(im.at.x).toBeCloseTo(10 + 30 + 1);
  });

  it('tela, PDF e DXF usam a mesma lista (mobília idêntica)', () => {
    const p = custom();
    const s = p.sheets![0]!;
    const list = buildSheetDrawList(p, s.id, 'pt')!;
    const layers = buildSheetLayers(p, s.id, 'pt')!;
    expect(round(drawListOfLayers(layers).groups.at(-1))).toEqual(round(list.groups.at(-1)));
  });

  it('prévia do editor ocupa a folha do tamanho do modelo', () => {
    const p = custom();
    const tpl = p.stampTemplates![0]!;
    const parts = stampPreviewParts(p, tpl, p.sheets![0]!, 'pt');
    const xs = parts.paths.flatMap((q) => q.pts.map((a) => a.x));
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(Math.max(...xs)).toBeCloseTo(50);
  });

  it('logotipo sem imagem própria usa a assinatura da prancha', () => {
    const p = custom();
    p.stampTemplates![0]!.elements = [{ id: 'g', kind: 'logo', x: 0, y: 0, w: 10, h: 10 }];
    expect(furnitureParts(p, p.sheets![0]!, 'pt').images).toBeUndefined();
    p.sheets![0]!.logo = PNG_1x1;
    expect(furnitureParts(p, p.sheets![0]!, 'pt').images).toHaveLength(1);
  });
});

describe('itens livres', () => {
  it('texto livre quebra linhas e respeita a caixa', () => {
    expect(wrapFreeText('um dois tres quatro', 3, 20)).toEqual(['um dois', 'tres quatro']);
    expect(wrapFreeText('a\nb', 3, 100)).toEqual(['a', 'b']);
    expect(wrapFreeText('abcdefghij', 3, 9)).toEqual(['abcde', 'fghij']);
  });

  it('texto e imagem livres entram na lista de desenho, sem legenda', () => {
    const txt: SheetViewport = { id: 'a', view: { kind: 'freeText', text: 'Nota geral', sizeMm: 3, align: 'center' }, at: { x: 20, y: 100 }, size: { w: 80, h: 20 }, scale: 1, frame: false, label: { show: false } };
    const img: SheetViewport = { id: 'b', view: { kind: 'freeImage', src: PNG_40x20 }, at: { x: 120, y: 100 }, size: { w: 40, h: 40 }, scale: 1, frame: false };
    const s = sheet({ viewports: [txt, img] });
    const p = projectWith(s);
    const list = buildSheetDrawList(p, s.id, 'pt')!;
    expect(list.groups[0]!.texts.map((t) => t.text)).toEqual(['Nota geral']);
    expect(list.groups[1]!.images![0]).toMatchObject({ w: 40, h: 20 });
    // Sem legenda de vista nem escala contada no carimbo.
    const f = list.groups.at(-1)!;
    expect(f.texts.some((t) => t.text === 'Nota geral' || t.text === 'Texto')).toBe(false);
    expect(f.texts.some((t) => t.text === 'Escala: Sem escala')).toBe(true);
  });

  it('lê o tamanho de PNG; dado inválido é null', () => {
    expect(dataUrlImageSize(PNG_40x20)).toEqual({ w: 40, h: 20 });
    expect(dataUrlImageSize('data:image/png;base64,@@@')).toBeNull();
    expect(translate('pt', 'rn_sheet_tb_rev', { tag: 'A' })).toBe('Rev. A');
  });
});
