import type { StampElement, StampFieldEl, StampFieldKey, StampTemplate, StampTextEl } from './stamp.ts';

/**
 * Selos completos (canto de 180 mm, lateral e faixa): logotipo, obra, cliente, endereço, responsáveis com assinatura,
 * revisões com cabeçalho e autor, escala, data e número com "folha X de Y". Medidas em mm de papel, y para cima.
 */
export const STAMP_PRO_CORNER_ID = 'builtin:corner-full';
export const STAMP_PRO_SIDE_ID = 'builtin:side-full';
export const STAMP_PRO_STRIP_ID = 'builtin:strip-full';

/** Altura dos rótulos de célula. */
const LABEL = 2;

const line = (id: string, x1: number, y1: number, x2: number, y2: number, widthMm = 0.25): StampElement => ({ id, kind: 'line', x1, y1, x2, y2, widthMm });

const value = (id: string, f: StampFieldKey, x: number, y: number, w: number, h: number, sizeMm: number, extra: Partial<StampFieldEl> = {}): StampFieldEl => ({
  id, kind: 'field', field: f, x, y, w, h, sizeMm, label: '', fit: true, wrap: true, ...extra,
});

const label = (id: string, key: StampFieldKey, x: number, y: number, w: number): StampTextEl => ({
  id, kind: 'text', x, y, w, h: 3, text: '', textKey: key, sizeMm: LABEL, fit: true,
});

/** Célula com o rótulo no alto e o valor ocupando o resto. */
const cell = (key: StampFieldKey, x: number, y: number, w: number, h: number, sizeMm = 2.5, extra: Partial<StampFieldEl> = {}): StampElement[] => [
  label(`l-${key}`, key, x + 1.5, y + h - 3.2, w - 3),
  value(key, key, x + 1.5, y + 0.4, w - 3, h - 3.8, sizeMm, extra),
];

/** Responsável: nome, registro e linha de assinatura. */
const signer = (key: 'responsible' | 'responsible2', x: number, y: number, w: number): StampElement[] => [
  label(`l-${key}`, key, x + 1.5, y + 14.8, w - 3),
  value(key, key, x + 1.5, y + 10.4, w - 3, 4.2, 2.5),
  value(`${key}Registration`, `${key}Registration` as StampFieldKey, x + 1.5, y + 7, w - 3, 3.2, 2),
  line(`sig-${key}`, x + 5, y + 2.4, x + w - 5, y + 2.4, 0.13),
];

const CORNER: StampTemplate = {
  id: STAMP_PRO_CORNER_ID,
  name: 'Corner',
  w: 180,
  h: 80,
  frameMm: 0.7,
  shrink: true,
  revisions: { rowMm: 5, sizeMm: 2, cols: [2, 14, 34], byCol: 158, header: true },
  elements: [
    { id: 'logo', kind: 'logo', x: 3, y: 63, w: 56, h: 15, fallback: true },
    value('officeContact', 'officeContact', 3, 56.8, 56, 5.4, 2, { align: 'center' }),
    line('v-logo', 62, 56, 62, 80),
    label('l-project', 'project', 64, 76.6, 114),
    value('project', 'project', 64, 70, 114, 6.4, 3.5),
    label('l-address', 'address', 64, 67, 114),
    value('address', 'address', 64, 63.6, 114, 3.4, 2.5),
    label('l-client', 'client', 64, 60.4, 114),
    value('client', 'client', 64, 56.9, 114, 3.4, 2.5),
    line('h1', 0, 56, 180, 56, 0.5),
    ...signer('responsible', 0, 38, 90),
    ...signer('responsible2', 90, 38, 90),
    line('v-resp', 90, 38, 90, 56),
    line('h2', 0, 38, 180, 38, 0.5),
    ...cell('sheetName', 0, 22, 128, 16, 5),
    line('h3', 0, 22, 128, 22),
    ...cell('discipline', 0, 12, 64, 10),
    ...cell('status', 64, 12, 64, 10),
    line('v-disc', 64, 12, 64, 22),
    line('h4', 0, 12, 128, 12),
    ...cell('scale', 0, 0, 34, 12),
    ...cell('date', 34, 0, 30, 12),
    ...cell('author', 64, 0, 36, 12),
    ...cell('builtArea', 100, 0, 28, 12),
    line('v1', 34, 0, 34, 12),
    line('v2', 64, 0, 64, 12),
    line('v3', 100, 0, 100, 12),
    line('v-num', 128, 0, 128, 38, 0.5),
    label('l-number', 'sheetNumber', 129.5, 34.8, 49),
    value('sheetNumber', 'sheetNumber', 130, 18, 48, 14, 10, { align: 'center' }),
    line('h5', 128, 12, 180, 12),
    ...cell('sheetOf', 128, 0, 26, 12, 3.5),
    ...cell('revision', 154, 0, 26, 12, 3.5),
    line('v4', 154, 0, 154, 12),
  ],
};

const SIDE: StampTemplate = {
  id: STAMP_PRO_SIDE_ID,
  name: 'Full side',
  w: 80,
  h: 277,
  frameMm: 0.7,
  stretch: 'height',
  stretchAt: 172,
  revisions: { rowMm: 5, sizeMm: 2, cols: [2, 11, 28], byCol: 68, header: true, area: { x: 0, y: 122, w: 80, h: 42 } },
  elements: [
    { id: 'logo', kind: 'logo', x: 4, y: 252, w: 72, h: 22, fallback: true },
    value('officeContact', 'officeContact', 3, 242.5, 74, 8, 2.2, { align: 'center' }),
    line('t1', 0, 241, 80, 241, 0.5),
    ...cell('project', 0, 220, 80, 21, 3.5),
    line('t2', 0, 220, 80, 220),
    ...cell('address', 0, 202, 80, 18),
    line('t3', 0, 202, 80, 202),
    ...cell('client', 0, 188, 80, 14),
    line('t4', 0, 188, 80, 188),
    ...cell('builtArea', 0, 176, 80, 12),
    line('t5', 0, 176, 80, 176),
    line('rev-top', 0, 164, 80, 164, 0.5),
    line('h1', 0, 122, 80, 122, 0.5),
    ...signer('responsible', 0, 103, 80),
    line('h2', 0, 103, 80, 103),
    ...signer('responsible2', 0, 84, 80),
    line('h3', 0, 84, 80, 84, 0.5),
    ...cell('sheetName', 0, 60, 80, 24, 5),
    line('h4', 0, 60, 80, 60),
    ...cell('discipline', 0, 49, 40, 11),
    ...cell('status', 40, 49, 40, 11),
    line('h5', 0, 49, 80, 49),
    ...cell('scale', 0, 38, 40, 11),
    ...cell('date', 40, 38, 40, 11),
    line('h6', 0, 38, 80, 38),
    ...cell('author', 0, 27, 80, 11),
    line('v1', 40, 38, 40, 60),
    line('h7', 0, 27, 80, 27, 0.5),
    label('l-number', 'sheetNumber', 1.5, 23.8, 50),
    value('sheetNumber', 'sheetNumber', 2, 7, 52, 15, 10, { align: 'center' }),
    line('v2', 56, 0, 56, 27),
    ...cell('sheetOf', 56, 13, 24, 14, 3.5),
    ...cell('revision', 56, 0, 24, 13, 3.5),
    line('h8', 56, 13, 80, 13),
  ],
};

const STRIP: StampTemplate = {
  id: STAMP_PRO_STRIP_ID,
  name: 'Full strip',
  w: 385,
  h: 42,
  frameMm: 0.7,
  stretch: 'width',
  // Em folha mais larga a sobra se reparte: obra, responsáveis, descrição das revisões e nome da prancha.
  stretchAt: [{ at: 90, share: 0.25 }, { at: 160, share: 0.2 }, { at: 240, share: 0.3 }, { at: 300, share: 0.25 }],
  revisions: { rowMm: 5, sizeMm: 2, cols: [2, 10, 27], byCol: 84, header: true, area: { x: 178, y: 0, w: 92, h: 42 } },
  elements: [
    { id: 'logo', kind: 'logo', x: 2, y: 10, w: 36, h: 30, fallback: true },
    value('officeContact', 'officeContact', 2, 0.8, 36, 8, 2, { align: 'center' }),
    line('v0', 40, 0, 40, 42, 0.5),
    ...cell('project', 40, 24, 82, 18, 3.5),
    line('p1', 40, 24, 122, 24),
    ...cell('address', 40, 12, 82, 12),
    line('p2', 40, 12, 122, 12),
    ...cell('client', 40, 0, 82, 12),
    line('v1', 122, 0, 122, 42, 0.5),
    ...signer('responsible', 122, 21, 56),
    line('r1', 122, 21, 178, 21),
    ...signer('responsible2', 122, 1, 56),
    line('v2', 178, 0, 178, 42, 0.5),
    line('v3', 270, 0, 270, 42, 0.5),
    ...cell('sheetName', 270, 24, 72, 18, 4.5),
    line('c1', 270, 24, 342, 24),
    ...cell('scale', 270, 12, 40, 12),
    ...cell('date', 310, 12, 32, 12),
    line('c2', 270, 12, 342, 12),
    ...cell('author', 270, 0, 40, 12),
    ...cell('status', 310, 0, 32, 12),
    line('c3', 310, 0, 310, 24),
    line('v4', 342, 0, 342, 42, 0.5),
    label('l-number', 'sheetNumber', 343.5, 38.8, 40),
    value('sheetNumber', 'sheetNumber', 344, 20, 39, 15, 10, { align: 'center' }),
    value('discipline', 'discipline', 344, 13, 39, 6, 2.5, { align: 'center' }),
    line('n1', 342, 12, 385, 12),
    ...cell('sheetOf', 342, 0, 22, 12, 3.5),
    ...cell('revision', 364, 0, 21, 12, 3.5),
    line('n2', 364, 0, 364, 12),
  ],
};

export const PRO_STAMPS: readonly StampTemplate[] = [CORNER, SIDE, STRIP];
