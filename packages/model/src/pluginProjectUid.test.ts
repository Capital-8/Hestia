import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { ProjectStore } from './history.ts';

describe('id do projeto para suplementos (gravação sem histórico)', () => {
  it('não cria passo de desfazer nem marca o projeto como modificado; id fica estável', () => {
    const store = new ProjectStore(createEmptyProject('pt'));
    expect(store.canUndo).toBe(false);
    expect(store.dirty).toBe(false);
    const versao = store.version;
    const salva = store.savedVersion;

    store.execWithoutHistory({ type: 'ensurePluginProjectUid', uid: 'prj_12345678' });
    expect(store.project.plugins?.projectUid).toBe('prj_12345678');
    expect(store.canUndo).toBe(false);
    expect(store.undoLabel).toBeNull();
    expect(store.dirty).toBe(false);
    expect(store.version).toBe(versao);
    expect(store.savedVersion).toBe(salva);

    // Chamada repetida (mesmo com outro id) não sobrescreve nem mexe no histórico/versão.
    store.execWithoutHistory({ type: 'ensurePluginProjectUid', uid: 'outro_87654321' });
    expect(store.project.plugins?.projectUid).toBe('prj_12345678');
    expect(store.canUndo).toBe(false);
    expect(store.dirty).toBe(false);
    expect(store.version).toBe(versao);
  });

  it('depois de salvar, a identificação continua sem sujar o projeto', () => {
    const store = new ProjectStore(createEmptyProject('pt'));
    store.exec({ type: 'setProjectName', name: 'Casa' });
    store.markSaved();
    expect(store.dirty).toBe(false);
    const versao = store.version;

    store.execWithoutHistory({ type: 'ensurePluginProjectUid', uid: 'prj_abcdefgh' });
    expect(store.dirty).toBe(false);
    expect(store.version).toBe(versao);
    expect(store.undoLabel).toBe('Renomear projeto');
  });
});
