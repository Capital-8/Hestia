import { describe, expect, it } from 'vitest';
import { exportSheetsPdf } from './sheetsPdf.ts';
import type { PdfSheet, PdfText } from './types.ts';

const sheet = (texts: PdfText[]): PdfSheet => ({
  widthMm: 420,
  heightMm: 297,
  groups: [{ clip: null, fills: [], paths: [], texts }],
});

const textOf = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
};

const t = (text: string, x = 30, rotation = 0): PdfText => ({
  at: { x, y: 80 }, text, sizeMm: 3.5, rotation, center: false, color: '#16181c',
});

describe('PDF: setas como desenho vetorial e acentos preservados', () => {
  it('SAÍDA → sai sem "?", com o acento em WinAnsi e a seta desenhada em traço vetorial', () => {
    const pdf = textOf(exportSheetsPdf([sheet([t('SAÍDA →'), t('Revisão')])]));
    expect(pdf).not.toContain('(SA\\315DA ?)');
    expect(pdf).not.toMatch(/SA\\315DA[^)]*\?/);
    expect(pdf).toContain('(SA\\315DA ) Tj');
    expect(pdf).toContain('(Revis\\343o) Tj');
    // A seta vira um caminho de traço com ponta (duas retas no mesmo S), não um caractere de fonte.
    expect(pdf).toContain('1 J 1 j');
    expect(pdf).toContain(' S Q');
  });

  it('as oito setas saem como vetores, inclusive giradas, sem interpolar texto com "?"', () => {
    const setas = '→←↑↓↗↖↘↙';
    const pdf = textOf(exportSheetsPdf([sheet([t(setas), t('→', 100, 90), t('Ação → fim')])]));
    expect(pdf).not.toContain('?');
    expect(pdf).toContain('(A\\347\\343o ) Tj');
    expect(pdf).toContain('( fim) Tj');
    expect((pdf.match(/1 J 1 j/g) ?? []).length).toBe(10);
  });
});
