import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('../../../editor/controller.ts', async () => {
  const { ProjectStore } = await import('@hestia/model');
  const { projetoDeTeste } = await import('./projetoTeste.ts');
  const store = new ProjectStore(projetoDeTeste());
  return { editor: { store }, useProject: () => store.project, useProjectVersion: () => store.version };
});
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

import { editor } from '../../../editor/controller.ts';
import { WallScheduleDialog } from '../WallScheduleDialog.tsx';
import { PADRAO, chaveDaTabela, gravarPreferencias, lerPreferencias, type Preferencias } from './preferencias.ts';

const guardado = new Map<string, string>();
beforeEach(() => {
  guardado.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => void guardado.set(k, v),
    removeItem: (k: string) => void guardado.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const ESCOLHA: Preferencias = { levelId: '', typeId: '', sort: { key: 'length', dir: -1 }, ocultas: ['volume'], agrupar: 'tipo', extra: {} };

const abrir = (): string => renderToStaticMarkup(createElement(WallScheduleDialog));
const tabela = (html: string): string => html.slice(html.indexOf('<table'), html.indexOf('</table>'));

describe('preferências das tabelas', () => {
  it('grava por categoria e lê de volta; o padrão não deixa nada guardado', () => {
    gravarPreferencias('walls', ESCOLHA);
    expect(lerPreferencias('walls')).toEqual(ESCOLHA);
    expect(lerPreferencias('floors')).toEqual(PADRAO);
    gravarPreferencias('walls', PADRAO);
    expect(guardado.size).toBe(0);
  });

  it('conteúdo estragado ou de formato errado vira padrão, campo a campo', () => {
    for (const ruim of ['{', '"x"', '[1]', 'null']) {
      guardado.set(chaveDaTabela('walls'), ruim);
      expect(lerPreferencias('walls'), ruim).toEqual(PADRAO);
    }
    guardado.set(chaveDaTabela('walls'), JSON.stringify({ levelId: 3, sort: { key: 'a', dir: 2 }, ocultas: ['mark', 7], agrupar: 'cor', extra: { x: 1, y: 'sim' } }));
    expect(lerPreferencias('walls')).toEqual({ ...PADRAO, ocultas: ['mark'], extra: { y: 'sim' } });
  });

  it('armazenamento que lança não quebra a leitura, a gravação nem a janela', () => {
    const falha = (): never => {
      throw new Error('bloqueado');
    };
    vi.stubGlobal('localStorage', { getItem: falha, setItem: falha, removeItem: falha });
    expect(lerPreferencias('walls')).toEqual(PADRAO);
    expect(() => gravarPreferencias('walls', ESCOLHA)).not.toThrow();
    expect(() => gravarPreferencias('walls', PADRAO)).not.toThrow();
    expect(abrir()).toContain('<table');
  });
});

describe('janela de paredes ao reabrir', () => {
  it('sem nada guardado não mostra "Restaurar padrão"', () => {
    expect(abrir()).not.toContain('Restaurar padrão');
  });

  it('volta com coluna escondida, ordem, agrupamento e filtro', () => {
    const padrao = tabela(abrir());
    gravarPreferencias('walls', ESCOLHA);
    const html = abrir();
    expect(padrao).toContain('Volume (m³)');
    expect(tabela(html)).not.toContain('Volume (m³)');
    expect(tabela(html)).toContain('aria-sort="descending"');
    expect(tabela(html)).toContain('wsched-grupo');
    expect(html).toContain('Restaurar padrão');
    const [terreo, superior] = editor.store.project.levels;
    gravarPreferencias('walls', { ...PADRAO, levelId: superior!.id });
    expect(padrao).toContain(`<td>${terreo!.name}</td>`);
    expect(tabela(abrir())).toContain(`<td>${superior!.name}</td>`);
    expect(tabela(abrir())).not.toContain(`<td>${terreo!.name}</td>`);
  });

  it('nível, tipo e coluna que o projeto não tem são ignorados', () => {
    const padrao = tabela(abrir());
    gravarPreferencias('walls', { ...PADRAO, levelId: 'lv_nao_existe', typeId: 'wt_nao_existe', sort: { key: 'coluna_velha', dir: 1 }, ocultas: ['coluna_velha'] });
    expect(tabela(abrir())).toBe(padrao);
  });
});
