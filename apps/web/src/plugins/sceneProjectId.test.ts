import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, pluginProjectUid } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { hostPorts } from './appPorts.ts';

beforeEach(() => {
  editor.store.load(createEmptyProject('pt'));
});

describe('porta de cena: identificação do projeto para suplementos', () => {
  it('cria o id sem passo de desfazer, sem marcar modificado e sem mudar a cada leitura', () => {
    expect(storeLimpo()).toBe(true);
    expect(pluginProjectUid(editor.project)).toBeUndefined();
    const versao = editor.store.version;
    const id = hostPorts.scene.projectId();
    expect(id).toMatch(/^prj_/);
    expect(pluginProjectUid(editor.project)).toBe(id);
    expect(editor.store.version).toBe(versao);
    expect(editor.store.dirty).toBe(false);
    expect(editor.store.canUndo).toBe(false);
    expect(editor.store.undoLabel).toBeNull();

    expect(hostPorts.scene.projectId()).toBe(id);
    expect(editor.store.canUndo).toBe(false);
    expect(editor.store.undoLabel).not.toBe('Identificar projeto para plugins');
  });
});

function storeLimpo(): boolean {
  return !editor.store.canUndo && !editor.store.dirty;
}
