import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { makeBeam } from './beam.ts';
import { elementTagValues } from './tagText.ts';

describe('etiqueta de peça estrutural', () => {
  it('{width}×{height} de viga é a seção (largura × altura)', () => {
    const p = createEmptyProject();
    const tipo = Object.values(p.beamTypes!)[0]!;
    p.elements.v1 = { ...makeBeam({ id: 'v1', typeId: tipo.id, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    const v = elementTagValues(p, 'v1');
    expect(v.width).not.toBe('');
    expect(v.height).not.toBe('');
  });
});
