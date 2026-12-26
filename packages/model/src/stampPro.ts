import type { StampTemplate } from './stamp.ts';
import { blockGrid, fieldCell as f, specialCell as sp } from './stampBuild.ts';

/**
 * Selos completos (canto de 180 mm, lateral e faixa): logotipo, obra, cliente, endereço, responsáveis com assinatura,
 * revisões com cabeçalho e autor, escala, data e número com "folha X de Y". Cada um é um Quadro (linhas e colunas em
 * mm): mudar a altura de uma linha leva o conteúdo junto.
 */
export const STAMP_PRO_CORNER_ID = 'builtin:corner-full';
export const STAMP_PRO_SIDE_ID = 'builtin:side-full';
export const STAMP_PRO_STRIP_ID = 'builtin:strip-full';

/** Todos os índices de 0 a n−1, menos os dados: as faixas travadas de um selo que estica. */
const allBut = (n: number, ...free: number[]): number[] => Array.from({ length: n }, (_, i) => i).filter((i) => !free.includes(i));

/** Nome da obra, título da prancha e número saem em negrito. */
const B = { bold: true } as const;
const NUMBER = { bold: true, sizeMm: 10, align: 'center' } as const;

const CORNER: StampTemplate = {
  id: STAMP_PRO_CORNER_ID,
  name: 'Corner',
  w: 180,
  h: 88,
  frameMm: 0.7,
  shrink: true,
  revisions: { rowMm: 5, sizeMm: 2, cols: [2, 14, 34], byCol: 158, header: true },
  elements: [
    blockGrid([34, 26, 30, 10, 28, 26, 26], [13, 10, 10, 19, 15, 10, 11], [
      sp(0, 0, 'logo', { rs: 2, cs: 2 }),
      f(2, 0, 'officeContact', { cs: 2, label: '', sizeMm: 2, align: 'center' }),
      f(0, 2, 'project', { cs: 5, sizeMm: 4, ...B }),
      f(1, 2, 'address', { sizeMm: 3, cs: 5 }),
      f(2, 2, 'client', { sizeMm: 3, cs: 5 }),
      sp(3, 0, 'signature', { sizeMm: 3, cs: 3, field: 'responsible' }),
      sp(3, 3, 'signature', { sizeMm: 3, cs: 4, field: 'responsible2' }),
      f(4, 0, 'sheetName', { cs: 5, sizeMm: 5, ...B }),
      f(4, 5, 'sheetNumber', { rs: 2, cs: 2, ...NUMBER }),
      f(5, 0, 'discipline', { sizeMm: 3, cs: 2 }),
      f(5, 2, 'status', { sizeMm: 3, cs: 3 }),
      f(6, 0, 'scale', { sizeMm: 3 }),
      f(6, 1, 'date', { sizeMm: 3 }),
      f(6, 2, 'author', { sizeMm: 3, cs: 2 }),
      f(6, 4, 'builtArea', { sizeMm: 3 }),
      f(6, 5, 'sheetOf', { sizeMm: 3.5 }),
      f(6, 6, 'revision', { sizeMm: 3.5 }),
    ]),
  ],
};

const SIDE: StampTemplate = {
  id: STAMP_PRO_SIDE_ID,
  name: 'Full side',
  w: 80,
  h: 277,
  frameMm: 0.7,
  stretch: 'height',
  revisions: { rowMm: 5, sizeMm: 2, cols: [2, 11, 28], byCol: 68, header: true },
  elements: [
    // A linha das revisões (6) é a única livre: recebe toda a sobra de papel.
    blockGrid([40, 16, 24], [26, 10, 21, 16, 13, 11, 58, 20, 20, 24, 11, 11, 11, 13, 12], [
      sp(0, 0, 'logo', { cs: 3 }),
      f(1, 0, 'officeContact', { cs: 3, label: '', sizeMm: 2.2, align: 'center' }),
      f(2, 0, 'project', { cs: 3, sizeMm: 4, ...B }),
      f(3, 0, 'address', { sizeMm: 3, cs: 3 }),
      f(4, 0, 'client', { sizeMm: 3, cs: 3 }),
      f(5, 0, 'builtArea', { sizeMm: 3, cs: 3 }),
      sp(6, 0, 'revisions', { cs: 3 }),
      sp(7, 0, 'signature', { sizeMm: 3, cs: 3, field: 'responsible' }),
      sp(8, 0, 'signature', { sizeMm: 3, cs: 3, field: 'responsible2' }),
      f(9, 0, 'sheetName', { cs: 3, sizeMm: 5, ...B }),
      f(10, 0, 'discipline', { sizeMm: 3 }),
      f(10, 1, 'status', { sizeMm: 3, cs: 2 }),
      f(11, 0, 'scale', { sizeMm: 3 }),
      f(11, 1, 'date', { sizeMm: 3, cs: 2 }),
      f(12, 0, 'author', { sizeMm: 3, cs: 3 }),
      f(13, 0, 'sheetNumber', { rs: 2, cs: 2, ...NUMBER }),
      f(13, 2, 'sheetOf', { sizeMm: 3.5 }),
      f(14, 2, 'revision', { sizeMm: 3.5 }),
    ], { lockedRows: allBut(15, 6) }),
  ],
};

const STRIP: StampTemplate = {
  id: STAMP_PRO_STRIP_ID,
  name: 'Full strip',
  w: 385,
  h: 42,
  frameMm: 0.7,
  stretch: 'width',
  revisions: { rowMm: 5, sizeMm: 2, cols: [2, 10, 27], byCol: 84, header: true },
  elements: [
    // Livres (repartem a sobra): obra (1), responsáveis (2) e prancha (4 e 5). Logotipo, revisões e número são fixos.
    blockGrid([40, 82, 56, 92, 40, 32, 22, 21], [14, 7, 7, 14], [
      sp(0, 0, 'logo', { rs: 3 }),
      f(3, 0, 'officeContact', { label: '', sizeMm: 2, align: 'center' }),
      f(0, 1, 'project', { sizeMm: 3.5, ...B }),
      f(1, 1, 'address', { sizeMm: 3, rs: 2 }),
      f(3, 1, 'client', { sizeMm: 3 }),
      sp(0, 2, 'signature', { sizeMm: 3, rs: 2, field: 'responsible' }),
      sp(2, 2, 'signature', { sizeMm: 3, rs: 2, field: 'responsible2' }),
      sp(0, 3, 'revisions', { rs: 4 }),
      f(0, 4, 'sheetName', { cs: 2, sizeMm: 4.5, ...B }),
      f(1, 4, 'scale', { sizeMm: 3, rs: 2 }),
      f(1, 5, 'date', { sizeMm: 3, rs: 2 }),
      f(3, 4, 'author', { sizeMm: 3 }),
      f(3, 5, 'status', { sizeMm: 3 }),
      f(0, 6, 'sheetNumber', { rs: 2, cs: 2, ...NUMBER }),
      f(2, 6, 'discipline', { sizeMm: 3, cs: 2, label: '', align: 'center' }),
      f(3, 6, 'sheetOf', { sizeMm: 3.5 }),
      f(3, 7, 'revision', { sizeMm: 3.5 }),
    ], { lockedCols: [0, 3, 6, 7] }),
  ],
};

export const PRO_STAMPS: readonly StampTemplate[] = [CORNER, SIDE, STRIP];
