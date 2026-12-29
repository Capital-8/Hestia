import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import type { ToolId } from '@hestia/tools';
import { editor } from './controller.ts';
import { perimeterActions } from './perimeter.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';

const tecla = (key: string): KeyboardEvent => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }) as unknown as KeyboardEvent;

describe('Esc no meio do traçado (roteiro da auditoria)', () => {
  beforeEach(() => {
    useUi.setState({ options: DEFAULT_OPTIONS });
    editor.load(createEmptyProject(), 'teste.hestia.json');
  });

  it('não prende ferramentas: Esc cancela o passo do perímetro e Cancelar devolve Selecionar', () => {
    const lista: ToolId[] = ['wall', 'floor', 'slab', 'stair', 'tubo', 'move', 'rotate', 'mirror', 'array'];
    for (const tool of lista) {
      editor.setTool(tool);
      // Piso e Laje abrem o modo de perímetro (ferramenta ativa `perimeter`) por desenho.
      if (useUi.getState().tool === 'perimeter') {
        perimeterActions.setShape('rect');
        expect(editor.perimetro.view().selecting).toBe(false);
        expect(editor.key(tecla('Escape'))).toBe(true);
        // Esc volta à seleção de linhas e mantém o modo aberto, como os testes do modo exigem.
        expect(editor.perimetro.view().active).toBe(true);
        expect(editor.perimetro.view().selecting).toBe(true);
        // Com o modo aberto a troca de ferramenta é recusada com aviso (não é um estado preso sem saída).
        editor.setTool('wall');
        expect(useUi.getState().status).toContain('Concluir ou Cancelar');
        perimeterActions.cancel();
        expect(editor.perimetro.view().active).toBe(false);
        expect(useUi.getState().tool).toBe('select');
      } else {
        // Ferramentas de modificação sem seleção já voltam a Selecionar no próprio `start()`.
        expect(['select', tool]).toContain(useUi.getState().tool);
        // Sem passo em andamento, Esc cai no `done()` comum e volta a Selecionar.
        expect(editor.key(tecla('Escape'))).toBe(true);
        expect(useUi.getState().tool).toBe('select');
      }
      expect(useUi.getState().tool).toBe('select');
    }
  });
});
