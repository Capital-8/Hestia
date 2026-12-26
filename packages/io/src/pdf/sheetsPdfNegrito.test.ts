import { describe, expect, it } from 'vitest';
import { writeDxf2000 } from '../dxfDoc.ts';
import { exportSheetsPdf } from './sheetsPdf.ts';

const text = (bold?: boolean) => ({ at: { x: 10, y: 10 }, text: 'A-01', sizeMm: 5, rotation: 0, center: true, color: '#000000', ...(bold ? { bold } : {}) });
const pdf = (...texts: ReturnType<typeof text>[]): string => Buffer.from(exportSheetsPdf([{ widthMm: 100, heightMm: 50, groups: [{ clip: null, fills: [], paths: [], texts }] }])).toString('latin1');

describe('negrito no PDF', () => {
  it('usa a fonte negrito só quando há texto em negrito', () => {
    const plain = pdf(text());
    expect(plain).not.toContain('Helvetica-Bold');
    expect(plain).not.toContain('/F3');
    const bold = pdf(text(true), text());
    expect(bold).toContain('/BaseFont /Helvetica-Bold');
    expect(bold).toMatch(/BT \/F3 [\d.]+ Tf/);
    expect(bold).toMatch(/BT \/F1 [\d.]+ Tf/);
    // Centralizado pela largura do negrito, que é maior: começa mais à esquerda.
    const x = (font: string): number => Number(new RegExp(`BT /${font} [\\s\\S]*?([\\d.]+) [\\d.]+ Tm`).exec(bold)![1]);
    expect(x('F3')).toBeLessThan(x('F1'));
  });
});

describe('negrito no DXF', () => {
  const dxf = (bold: boolean): string =>
    writeDxf2000({ layers: [{ name: 'T', color: 7, linetype: 'CONTINUOUS', lineWeight: 0 }], entities: [{ kind: 'text', layer: 'T', at: { x: 0, y: 0 }, height: 0.005, text: 'A-01', rotation: 0, ...(bold ? { bold } : {}) }] });
  it('grava o estilo Negrito só quando algum texto o pede', () => {
    expect(dxf(false)).not.toContain('Negrito');
    const out = dxf(true).replace(/\r/g, '');
    expect(out).toContain('\n2\nNegrito\n');
    expect(out).toContain('\n7\nNegrito\n');
  });
});
