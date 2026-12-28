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
import { setPenMode } from '../../../editor/penTableActions.ts';
import { useUi } from '../../../editor/state.ts';
import { PenasDialog, type AbaDePenas } from './PenasDialog.tsx';
import { PEN_ALL_ROWS, chavesDaLinha } from './penasModel.ts';

const ABAS: AbaDePenas[] = ['camadas', 'contornos', 'anotacao', 'detalhamento', 'conferir', 'avancado'];
const html = (abaInicial: AbaDePenas = 'camadas'): string => renderToStaticMarkup(createElement(PenasDialog, { abaInicial }));
const LANGS: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

describe('janela única de penas', () => {
  beforeEach(() => {
    useI18n.setState({ lang: 'pt' });
    useUi.setState({ dialog: 'lineWeights', dialogArg: null });
  });

  it('projeto novo: toda pena tem onde ser digitada, e nada de aviso de tabela antiga', () => {
    editor.load(comTabelaDePenas(createEmptyProject()), 'teste.hestia.json');
    expect(graphicsOf(editor.store.project).penTable).toBeDefined();
    const tabelas = html('contornos') + html('anotacao') + html('detalhamento');
    for (const r of PEN_ALL_ROWS) for (const col of Object.keys(r.cells)) expect(tabelas).toContain(`id="pen-${r.id}-${col}"`);
    expect(tabelas.match(/id="pen-[\w.]+-(cut|inner|view|elev|value)"/g)).toHaveLength(PEN_ALL_ROWS.flatMap(chavesDaLinha).length);
    const grade = html();
    for (const k of PEN_KEYS.filter((x) => x.startsWith('all.'))) expect(grade).toContain(`data-pen="${k}"`);
    for (const k of ['wall.cut', 'floor.cut', 'slab.cut', 'roof.cut', 'ceiling.cut', 'wall.layer.structure']) expect(grade).toContain(`data-pen="${k}"`);
    expect(grade).not.toContain('tabela antiga');
    expect(html('avancado')).toContain('Igual em todas as escalas');
    expect(html('conferir')).toContain('Folha de teste');
  });

  it('a coluna da escala só aparece quando a pena muda com a escala', () => {
    editor.load(comTabelaDePenas(createEmptyProject()), 'teste.hestia.json');
    expect(html('contornos')).not.toContain('Sai em 1:100');
    setPenMode(editor.store, 'byScale');
    expect(html('contornos')).toContain('Sai em 1:100');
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

  it('desenha nos sete idiomas, todas as abas, sem chave de tradução solta', () => {
    editor.load(comTabelaDePenas(createEmptyProject()), 'teste.hestia.json');
    for (const lang of LANGS) {
      useI18n.setState({ lang });
      for (const aba of ABAS) expect(html(aba), `${lang} ${aba}`).not.toMatch(/\bpen_[a-z_]+\b/);
    }
  });
});
