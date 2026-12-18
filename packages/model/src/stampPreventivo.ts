import type { StampFieldEl, StampFieldKey, StampLineEl, StampTemplate, StampTextEl } from './stamp.ts';

export const STAMP_PREVENTIVO_ID = 'builtin:preventive';
export const SHEET_TEMPLATE_PREVENTIVO_ID = 'builtin:a1-preventive';

const line = (id: string, x1: number, y1: number, x2: number, y2: number, widthMm = 0.25): StampLineEl => ({ id, kind: 'line', x1, y1, x2, y2, widthMm });
const text = (id: string, x: number, y: number, w: number, h: number, key: StampFieldKey, sizeMm = 2.5, extra: Partial<StampTextEl> = {}): StampTextEl => ({ id, kind: 'text', x, y, w, h, text: '', textKey: key, sizeMm, ...extra });
const field = (id: string, f: StampFieldKey, x: number, y: number, w: number, h: number, sizeMm = 2.5, extra: Partial<StampFieldEl> = {}): StampFieldEl => ({ id, kind: 'field', field: f, x, y, w, h, sizeMm, ...extra });

/**
 * Carimbo do projeto preventivo (186 × 78 mm): título do projeto preventivo, número da prancha, situação da análise,
 * escala, endereço, dois responsáveis técnicos com registro, data, revisão e nome da prancha, com quadro de revisões.
 * Os campos de pessoas nascem vazios: o modelo não traz nome nem registro de exemplo.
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
    line('h1', 0, 68, 186, 68),
    line('h2', 0, 58, 186, 58),
    line('h3', 0, 48, 186, 48),
    line('h4', 0, 38, 186, 38),
    line('h5', 0, 28, 186, 28),
    line('h6', 0, 16, 186, 16),
    line('v1', 120, 68, 120, 78),
    line('v2', 122, 58, 122, 68),
    line('v3', 93, 28, 93, 48),
    line('v4', 63, 16, 63, 28),
    line('v5', 119, 16, 119, 28),
    field('title', 'preventiveTitle', 3, 68, 114, 10, 3.1, { fit: true, dy: 2.5 }),
    text('num-label', 123, 73.2, 60, 3.6, 'sheetNumber', 1.7),
    field('number', 'sheetNumber', 123, 68, 60, 5.5, 4.2, { label: '', align: 'center', fit: true, dy: 1.4 }),
    field('status', 'analysisStatus', 3, 58, 116, 10, 2.4, { fit: true, dy: 2 }),
    field('scale', 'scale', 125, 58, 58, 10, 2.3, { fit: true, dy: 2 }),
    field('address', 'address', 3, 48, 180, 10, 2.4, { fit: true, dy: 2 }),
    field('responsible', 'responsible', 3, 38, 88, 10, 2.3, { fit: true, dy: 2 }),
    field('responsible-reg', 'responsibleRegistration', 95, 38, 88, 10, 2.2, { fit: true, dy: 2 }),
    field('responsible2', 'responsible2', 3, 28, 88, 10, 2.3, { fit: true, dy: 2 }),
    field('responsible2-reg', 'responsible2Registration', 95, 28, 88, 10, 2.2, { fit: true, dy: 2 }),
    field('date', 'date', 3, 16, 58, 12, 2.4, { fit: true, dy: 3 }),
    field('revision', 'revision', 65, 16, 52, 12, 2.4, { fit: true, dy: 3 }),
    field('sheet', 'sheetName', 121, 16, 62, 12, 2.2, { fit: true, dy: 3 }),
  ],
};
