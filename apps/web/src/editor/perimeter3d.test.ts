import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { editor } from './controller.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';

/*
 * Onda 2 (0.2.9): no 3D, piso, laje, forro e telhado desenham direto; na planta, a faixa continua abrindo o perímetro.
 */

const iniciar = (): void => {
  useUi.setState({ options: DEFAULT_OPTIONS, view: 'plan' });
  editor.load(createEmptyProject(), 'teste.hestia.json');
};

describe('ferramentas de contorno no 3D', () => {
  beforeEach(iniciar);

  it('Piso, Laje, Forro e Telhado ativam a própria ferramenta no 3D e não abrem o perímetro', () => {
    editor.setView('3d');
    for (const id of ['floor', 'slab', 'ceiling', 'roof'] as const) {
      editor.setTool(id);
      expect(useUi.getState().tool, id).toBe(id);
      expect(editor.activeTool.id, id).toBe(id);
      expect(editor.perimetro.ativo, id).toBe(false);
    }
  });

  it('na planta, o Piso continua abrindo o modo de perímetro', () => {
    editor.setTool('floor');
    expect(editor.perimetro.ativo).toBe(true);
    expect(editor.activeTool.id).toBe('perimeter');
  });
});
