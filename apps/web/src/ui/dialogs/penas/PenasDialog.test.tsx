import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// A renderização estática lê o projeto direto do store (useProject usa useSyncExternalStore, sem obtentor de servidor).
vi.mock('../../../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.store.project, useProjectVersion: () => 0 };
});

import { comTabelaDePenas, createEmptyProject, graphicsOf, PEN_KEYS } from '@hestia/model';
import { editor } from '../../../editor/controller.ts';
import { useI18n, type Lang } from '../../../editor/i18n.ts';
import { useUi } from '../../../editor/state.ts';
import { PenasDialog } from './PenasDialog.tsx';
import { PEN_ALL_ROWS } from './penasModel.ts';

const html = (): string => renderToStaticMarkup(createElement(PenasDialog));
const LANGS: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

describe('janela única de penas', () => {
  beforeEach(() => {
    useI18n.setState({ lang: 'pt' });
    useUi.setState({ dialog: 'lineWeights', dialogArg: null });
  });

  it('projeto novo: uma célula numérica por linha da tabela, nenhuma desligada, e nada de aviso de tabela antiga', () => {
    editor.load(comTabelaDePenas(createEmptyProject()), 'teste.hestia.json');
    expect(graphicsOf(editor.store.project).penTable).toBeDefined();
    const out = html();
    for (const r of PEN_ALL_ROWS) for (const [col] of Object.entries(r.cells)) expect(out).toContain(`id="pen-${r.id}-${col}"`);
    expect(out.match(/id="pen-[\w.]+-(cut|inner|view|value)"/g)).toHaveLength(PEN_KEYS.length);
    expect(out).not.toContain('tabela antiga');
    expect(out).toContain('Igual em todas as escalas');
    expect(out).toContain('Ajustar pela escala');
    expect(out).toContain('Folha de teste');
  });

  it('projeto antigo: avisa que o desenho não muda até aplicar a tabela nova e deixa as células desligadas', () => {
    editor.load(createEmptyProject(), 'teste.hestia.json');
    const out = html();
    expect(out).toContain('tabela antiga');
    expect(out).toContain('Usar a tabela nova');
    expect(out).toContain('disabled');
  });

  it('os comandos antigos da faixa abrem a mesma janela; o de estilos de linha abre a aba Avançado', () => {
    editor.load(comTabelaDePenas(createEmptyProject()), 'teste.hestia.json');
    const out = renderToStaticMarkup(createElement(PenasDialog, { abaInicial: 'avancado' }));
    expect(out).toContain('Estilos de linha do usuário');
    expect(out).toContain('Limite de detalhe por escala');
    expect(out).toContain('id="lw-fine"');
  });

  it('desenha nos sete idiomas, com a coluna da escala da vista e sem chave de tradução solta', () => {
    editor.load(comTabelaDePenas(createEmptyProject()), 'teste.hestia.json');
    for (const lang of LANGS) {
      useI18n.setState({ lang });
      const out = html();
      expect(out, lang).toContain('1:100');
      expect(out, lang).not.toMatch(/\bpen_[a-z_]+\b/);
    }
  });
});
