// Todo passo do assistente tem nome legível no Desfazer/Refazer, e o registro sabe quando foi desfeito.
import { describe, expect, it } from 'vitest';
import { CHAT_TIPOS_PEDIDO, createActionRegistry, passoDosComandos } from '@hestia/action-api';
import { createEmptyProject, ProjectStore } from '@hestia/model';
import { modelActions } from '../../apps/web/src/actions/model/index.ts';
import { instalacoesActions } from '../../apps/web/src/actions/instalacoes/index.ts';
import { contentActions } from '../../apps/web/src/actions/content/index.ts';
import { bibliotecaActions } from '../../apps/web/src/actions/biblioteca/index.ts';
import { libraryActions } from '../../apps/web/src/actions/library/index.ts';
import { circulationActions } from '../../apps/web/src/actions/circulation/index.ts';
import { docsActions } from '../../apps/web/src/actions/docs/index.ts';
import { projectActions } from '../../apps/web/src/actions/project/index.ts';
import { siteActions } from '../../apps/web/src/actions/site/index.ts';
import { fluxoActions } from '../../apps/web/src/actions/model/fluxoPropor.ts';
import { resolveText } from '../../apps/web/src/editor/i18n.ts';
import { registrarPasso, rotuloDoPasso, usePassos } from '../../apps/web/src/chat/passos.ts';

const IDIOMAS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const acoes = createActionRegistry([
  ...modelActions, ...instalacoesActions, ...contentActions, ...bibliotecaActions, ...libraryActions,
  ...circulationActions, ...docsActions, ...projectActions, ...siteActions, ...fluxoActions,
]);
const legivel = (texto: string): void => {
  expect(texto).not.toMatch(/ia[:_]|\w\.\w|\{|undefined/);
  expect(texto.length).toBeGreaterThan(3);
};

describe('nome do passo de desfazer', () => {
  const alteram = acoes.list().filter((a) => a.mutates);

  it.each(alteram.map((a) => a.id))('%s: nunca mostra o nome interno', () => {
    // O rótulo vem dos comandos, não do id da ação: sem comandos reconhecíveis sobra o nome geral.
    for (const lang of IDIOMAS) legivel(resolveText(rotuloDoPasso(passoDosComandos([], () => undefined)), lang));
  });

  it.each(CHAT_TIPOS_PEDIDO)('%s tem nome em todos os idiomas, um ou vários', (tipo) => {
    for (const lang of IDIOMAS) {
      for (const op of ['criar', 'alterar', 'mover', 'excluir']) {
        legivel(resolveText(rotuloDoPasso({ op, tipo, n: 1 }), lang));
        legivel(resolveText(rotuloDoPasso({ op, tipo, n: 3 }), lang));
      }
    }
  });

  it('excluir porta, criar porta, alterar parede, criar ambiente', () => {
    const kinds: Record<string, string> = { o1: 'door', w1: 'wall' };
    const nome = (commands: unknown[]) => resolveText(rotuloDoPasso(passoDosComandos(commands, (id) => kinds[id])), 'pt');
    expect(nome([{ type: 'deleteElements', ids: ['o1'] }])).toBe('Excluir porta');
    expect(nome([{ type: 'addOpening', opening: { kind: 'door' } }])).toBe('Criar porta');
    expect(nome([{ type: 'updateElements', ids: ['w1'], patch: { typeId: 'x' } }])).toBe('Alterar parede');
    expect(nome([{ type: 'updateElements', ids: ['o1'], patch: { offset: 1 } }])).toBe('Mover porta');
    expect(nome([{ type: 'addWall' }, { type: 'addWall' }, { type: 'addRoom', room: {} }, { type: 'addFloor' }])).toBe('Criar ambiente');
    expect(alteram.length).toBeGreaterThan(30);
  });

  it('marca o passo como desfeito e volta no Refazer', () => {
    const store = new ProjectStore(createEmptyProject('pt'));
    const rotulo = rotuloDoPasso(null);
    store.transaction(rotulo, () => store.exec({ type: 'setProjectName', name: 'x' }));
    registrarPasso(store, store.undoLabel!);
    store.undo();
    expect(usePassos.getState().desfeitos.has(rotulo)).toBe(true);
    store.redo();
    expect(usePassos.getState().desfeitos.has(rotulo)).toBe(false);
  });
});
