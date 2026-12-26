import type { StampTemplate } from './stamp.ts';
import { blockGrid, fieldCell as f } from './stampBuild.ts';

export const STAMP_PREVENTIVO_ID = 'builtin:preventive';
export const SHEET_TEMPLATE_PREVENTIVO_ID = 'builtin:a1-preventive';

/**
 * Carimbo do projeto preventivo (186 × 78 mm), em Quadro: título do projeto preventivo, número da prancha, situação da
 * análise, escala, endereço, dois responsáveis técnicos com registro, data, revisão e nome da prancha, com quadro de
 * revisões acima. A última linha fica em branco para carimbos de aprovação. Os campos de pessoas nascem vazios.
 */
export const PREVENTIVE_STAMP: StampTemplate = {
  id: STAMP_PREVENTIVO_ID,
  name: 'Preventive',
  w: 186,
  h: 78,
  frameMm: 0.5,
  fill: true,
  revisions: { rowMm: 6, sizeMm: 2.2, cols: [3, 24, 52] },
  elements: [
    blockGrid([63, 30, 28, 65], [10, 10, 10, 10, 10, 12, 16], [
      f(0, 0, 'preventiveTitle', { cs: 3, sizeMm: 3.1, bold: true }),
      f(0, 3, 'sheetNumber', { sizeMm: 4.2, align: 'center', bold: true }),
      f(1, 0, 'analysisStatus', { sizeMm: 3, cs: 3 }),
      f(1, 3, 'scale', { sizeMm: 3 }),
      f(2, 0, 'address', { sizeMm: 3, cs: 4 }),
      f(3, 0, 'responsible', { sizeMm: 3, cs: 2 }),
      f(3, 2, 'responsibleRegistration', { sizeMm: 3, cs: 2 }),
      f(4, 0, 'responsible2', { sizeMm: 3, cs: 2 }),
      f(4, 2, 'responsible2Registration', { sizeMm: 3, cs: 2 }),
      f(5, 0, 'date', { sizeMm: 3 }),
      f(5, 1, 'revision', { sizeMm: 3, cs: 2 }),
      f(5, 3, 'sheetName', { sizeMm: 3, bold: true }),
      { r: 6, c: 0, cs: 4 },
    ]),
  ],
};
