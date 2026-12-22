import { describe, expect, it } from 'vitest';
import { FILLED_REGION_TYPES_DEFAULT, createEmptyProject, type DetailRegion } from '@hestia/model';
import { dxfHatchPatterns, dxfPatternLines } from './dxfHatch.ts';
import { regionsDxfOf } from './dxfNotes.ts';
import { writeDxf2000, type DxfDoc } from './dxfDoc.ts';

const sq = (a: number, b: number) => [{ x: a, y: a }, { x: b, y: a }, { x: b, y: b }, { x: a, y: b }];

describe('região preenchida no DXF', () => {
  it('padrão diagonal vira uma família a 45° com o passo pedido', () => {
    const l = dxfPatternLines('diagonal', 0.3);
    expect(l).toHaveLength(1);
    expect(l[0]!.angle).toBe(45);
  });

  it('o tipo vira HATCH com o ângulo; contorno e furo entram nos laços', () => {
    const p = createEmptyProject();
    p.filledRegionTypes = [...FILLED_REGION_TYPES_DEFAULT, { ...FILLED_REGION_TYPES_DEFAULT.find((t) => t.id === 'frt_grama')!, id: 'frt_x', hatch: 'diagonal', hatchAngleDeg: 30, background: null }];
    const region: DetailRegion = { id: 'dr_1', typeId: 'frt_x', boundary: sq(0, 10), holes: [sq(3, 6)] };
    const out = regionsDxfOf(p, [region], 100);
    expect(out.hatches).toHaveLength(1);
    expect(out.hatches![0]).toMatchObject({ kind: 'hatch', angle: 30 });
    expect(out.hatches![0]!.loops).toHaveLength(2);
  });

  it('o escritor grava a entidade HATCH com laços e linhas do padrão', () => {
    const doc: DxfDoc = {
      layers: [{ name: 'REG', color: 7 }],
      entities: [{ kind: 'hatch', layer: 'REG', loops: [sq(0, 10), sq(3, 6)], pattern: 'HESTIA_DIAGONAL', angle: 30, lines: dxfPatternLines('diagonal', 0.3), rgb: '#336699' }],
      extents: { min: { x: 0, y: 0 }, max: { x: 10, y: 10 } },
      unit: 'm',
    } as unknown as DxfDoc;
    const txt = writeDxf2000(doc);
    expect(txt).toContain('HATCH');
    expect(txt).toContain('HESTIA_DIAGONAL');
    const lines = txt.split('\r\n');
    const i = lines.indexOf('91');
    expect(lines[i + 1]).toBe('2');
  });

  it('os padrões de linhas saem com o nome do formato, a escala e as linhas reais (armado = duas HATCH)', () => {
    const armado = dxfHatchPatterns('rcConcrete', 0.3);
    expect(armado.map((h) => h.pattern)).toEqual(['AR-CONC', 'ANSI31']);
    expect(armado[0]!.lines).toHaveLength(13);
    // Passo normal da diagonal do armado: 24/11 do passo base, no vetor do mundo (códigos 45/46).
    const d = armado[1]!.lines[0]!;
    expect(Math.hypot(d.offset.x, d.offset.y)).toBeCloseTo((0.3 * 24) / 11, 4);
    expect(dxfHatchPatterns('aluminum', 0.3)[0]!.pattern).toBe('ANSI38');
    expect(dxfHatchPatterns('solid', 0.3)).toEqual([]);
    // O giro do tipo vai nas linhas gravadas.
    expect(dxfPatternLines('diagonal', 0.3, 30)[0]!.angle).toBe(75);
  });
});
