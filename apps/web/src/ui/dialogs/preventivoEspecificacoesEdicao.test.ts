import { ProjectStore, createEmptyProject, notasGeraisPadraoPreventivo, notasGeraisPreventivo } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  adicionarNotaGeralPreventivo, alterarNotaGeralPreventivo, editarEspecificacaoPreventivo, removerNotaGeralPreventivo, restaurarNotasGeraisPreventivo,
} from './preventivoEspecificacoesEdicao.ts';

/* 0.3.0: edição das especificações e notas gerais do preventivo em comandos com desfazer. */

describe('edição das especificações do preventivo', () => {
  it('grava o campo no projeto e desfaz em um passo', () => {
    const store = new ProjectStore(createEmptyProject('prev'));
    editarEspecificacaoPreventivo(store, 'central', 'modelo', 'Central do projeto');
    expect(store.project.preventivoEspecificacoes?.central?.modelo).toBe('Central do projeto');
    store.undo();
    expect(store.project.preventivoEspecificacoes).toBeUndefined();
  });
});

describe('edição das notas gerais do preventivo', () => {
  it('altera uma linha sobre os padrões, acrescenta, remove e restaura os padrões', () => {
    const store = new ProjectStore(createEmptyProject('prev'));
    const padrao = notasGeraisPadraoPreventivo('pt');
    alterarNotaGeralPreventivo(store, 0, 'Primeira nota editada', 'pt');
    const editadas = notasGeraisPreventivo(store.project, 'pt');
    expect(editadas[0]).toBe('Primeira nota editada');
    expect(editadas.slice(1)).toEqual(padrao.slice(1));
    adicionarNotaGeralPreventivo(store, 'pt');
    expect(notasGeraisPreventivo(store.project, 'pt')).toHaveLength(padrao.length + 1);
    removerNotaGeralPreventivo(store, 0, 'pt');
    expect(notasGeraisPreventivo(store.project, 'pt')).toHaveLength(padrao.length);
    restaurarNotasGeraisPreventivo(store);
    expect(notasGeraisPreventivo(store.project, 'pt')).toEqual(padrao);
    expect('preventivoNotasGerais' in store.project).toBe(false);
  });

  it('índice fora da lista não altera nem cria o campo', () => {
    const store = new ProjectStore(createEmptyProject('prev'));
    alterarNotaGeralPreventivo(store, 99, 'x', 'pt');
    removerNotaGeralPreventivo(store, -1, 'pt');
    expect('preventivoNotasGerais' in store.project).toBe(false);
  });

  it('notas padrão mudam com o idioma', () => {
    const p = createEmptyProject('prev');
    expect(notasGeraisPreventivo(p, 'en')).not.toEqual(notasGeraisPreventivo(p, 'pt'));
    expect(notasGeraisPreventivo(p, 'de')).not.toEqual(notasGeraisPreventivo(p, 'en'));
  });
});
