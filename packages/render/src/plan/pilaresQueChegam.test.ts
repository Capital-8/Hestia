import { columnsOnLevel, createEmptyProject, makeColumn } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { structuralPlanParts } from './structural.ts';
import { LIGHT } from './types.ts';

describe('planta de formas: pilares que chegam ao piso', () => {
  const projeto = () => {
    const p = createEmptyProject();
    const tipo = Object.values(p.columnTypes!)[0]!.id;
    const [terreo, superior] = [...p.levels].sort((a, b) => a.elevation - b.elevation);
    const pilar = (id: string, x: number) => ({ ...makeColumn({ id, typeId: tipo, levelId: terreo!.id, at: { x, y: 0 }, topLevelId: superior!.id }), order: 1 });
    p.elements.a = pilar('a', 0);
    p.elements.b = pilar('b', 4);
    return { p, superior: superior!.id };
  };

  it('na planta de estrutura, desenha o pilar do pavimento de baixo; nas demais, não', () => {
    const { p, superior } = projeto();
    expect(columnsOnLevel(p, superior)).toHaveLength(0);
    const parts = (chegam: boolean) => structuralPlanParts(p, superior, LIGHT, false, 'medium', undefined, undefined, 50, chegam).columns;
    expect(parts(false).fills).toHaveLength(0);
    expect(parts(true).fills).toHaveLength(2);
  });
});
