import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CLASSIC_STAMP, COMPACT_STAMP, SHEET_BINDING_MARGINS, SIDE_STAMP, STRIP_STAMP, createEmptyProject, emptyTitleBlock, type Sheet, type SheetSize } from '@hestia/model';
import { stampParts } from './stamp.ts';
import { emptyParts } from './types.ts';

/**
 * Os selos já publicados (clássico, faixa, lateral e compacto) não podem mudar: folhas existentes os usam. As somas
 * abaixo foram tiradas do desenho anterior à troca dos selos completos por Quadro.
 */
const sheet = (templateId: string, size: SheetSize): Sheet => ({
  id: 'sh1', number: 'A-101', name: 'Planta baixa do pavimento superior', discipline: 'Arquitetura', size, orientation: 'landscape', margin: 10, margins: { ...SHEET_BINDING_MARGINS },
  titleBlock: {
    ...emptyTitleBlock(), project: 'Residência de exemplo com ampliação do pavimento superior e garagem coberta', client: 'Cliente de Exemplo', address: 'Rua Modelo, 100',
    author: 'Projetista', date: '22/12/2026', revision: '2', responsible: 'Responsável A', responsibleRegistration: 'REG 1', officeName: 'Escritório Exemplo',
  },
  revisions: [{ tag: 'R1', date: '01/12/2026', description: 'Emissão inicial' }, { tag: 'R2', date: '10/12/2026', description: 'Ajuste das esquadrias' }],
  stamp: { templateId }, viewports: [],
});

const digest = (templateId: string, size: SheetSize): string => {
  const s = sheet(templateId, size);
  const out = emptyParts();
  stampParts(out, { ...createEmptyProject(), name: 'Exemplo', sheets: [s] }, s, '1:50', 'pt');
  return createHash('sha256').update(JSON.stringify(out)).digest('hex').slice(0, 16);
};

const ANTES: Record<string, string> = {
  'builtin:classic A1': '0b39ef487c31b57a',
  'builtin:classic A3': 'f3870b03d531bdc3',
  'builtin:classic A4': 'b8b67ccdc2073a9d',
  'builtin:compact A1': '31a2082e3a323cb9',
  'builtin:compact A3': 'd407f7f0ed15e8ce',
  'builtin:compact A4': '269f22c495429f5d',
  'builtin:side A1': 'df0c50c031397ca1',
  'builtin:side A3': 'a4e08d8a92514a8f',
  'builtin:side A4': '1ff19b8527caa646',
  'builtin:strip A1': '323a41dec8a116df',
  'builtin:strip A3': '7d3373b4681b5fcd',
  'builtin:strip A4': '2cb2c4b30928c478',
};

describe('selos publicados continuam idênticos', () => {
  for (const tpl of [CLASSIC_STAMP, STRIP_STAMP, SIDE_STAMP, COMPACT_STAMP]) {
    for (const size of ['A1', 'A3', 'A4'] as const) {
      it(`${tpl.id} em ${size}`, () => {
        expect(digest(tpl.id, size)).toBe(ANTES[`${tpl.id} ${size}`]);
      });
    }
  }
});
