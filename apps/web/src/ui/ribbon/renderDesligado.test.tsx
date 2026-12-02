import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject } from '@hestia/model';
import { definirRenderHabilitadoParaTeste } from '../../editor/recursos.ts';
import { useUi } from '../../editor/state.ts';
import { ACTIONS, type RibbonCtx } from './actions.ts';
import { searchCommands } from './commandSearch.ts';
import { act, txt } from './model.ts';
import { ItemView } from './parts.tsx';
import { TABS } from './tabs.ts';

/*
 * 0.2.7 sai com o Render desligado (`editor/recursos.ts`): os dois botões da faixa continuam lá, esmaecidos ("em breve"),
 * com o aviso de que ele volta na 0.2.8, e nenhum comando os abre.
 */

const ctx = (): RibbonCtx => ({ view: 'plan', tool: 'select', selection: [], options: useUi.getState().options, p: createEmptyProject() } as unknown as RibbonCtx);
const LANGS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;

afterEach(() => definirRenderHabilitadoParaTeste(null));

describe('faixa com o Render desligado', () => {
  beforeEach(() => definirRenderHabilitadoParaTeste(false));

  it('Renderizar e Galeria de renderização seguem no painel Apresentação', () => {
    const painel = TABS.flatMap((tb) => tb.panels).find((p) => p.id === 'apresentacao');
    const acoes = (painel?.items ?? []).flatMap((it) => (it.kind === 'action' ? [it.action] : []));
    expect(acoes).toEqual(['renderLive', 'renderGallery']);
  });

  it.each(['renderLive', 'renderGallery'] as const)('%s está desabilitado, no estilo "em breve", com o aviso nos sete idiomas', (id) => {
    const def = ACTIONS[id];
    expect(def.emBreve?.()).toBe(true);
    const motivo = def.disabled?.(ctx());
    expect(motivo).toBeTruthy();
    const textos = LANGS.map((l) => txt(motivo as never, l));
    expect(textos[0]).toBe('Render em tempo real chega na versão 0.2.8');
    expect(new Set(textos).size).toBe(7);
  });

  it.each(['renderLive', 'renderGallery'] as const)('o botão %s desenhado vem desabilitado, com classe soon e o tooltip', (id) => {
    const html = renderToStaticMarkup(<ItemView item={act(id, 'large')} ctx={ctx()} lang="pt" />);
    expect(html).toContain('disabled=""');
    expect(html).toContain('soon');
    expect(html).toContain('Render em tempo real chega na versão 0.2.8');
  });

  it('clicar (rodar) a ação não abre aba Render nem a galeria', () => {
    const antes = useUi.getState().openViews;
    ACTIONS.renderLive.run();
    ACTIONS.renderGallery.run();
    expect(useUi.getState().openViews).toEqual(antes);
    expect(useUi.getState().openViews.some((v) => v.kind === 'render')).toBe(false);
    expect(useUi.getState().view).not.toBe('render');
  });

  it('a busca de comandos não oferece o Render', () => {
    expect(searchCommands('Renderizar', 'pt', ctx())).toEqual([]);
    expect(searchCommands('Galeria de renderização', 'pt', ctx())).toEqual([]);
  });
});

describe('faixa com o Render ligado (0.2.8)', () => {
  beforeEach(() => definirRenderHabilitadoParaTeste(true));

  it('os botões voltam ao normal', () => {
    for (const id of ['renderLive', 'renderGallery'] as const) {
      expect(ACTIONS[id].emBreve?.()).toBe(false);
      expect(ACTIONS[id].disabled?.(ctx())).toBe(false);
    }
    const html = renderToStaticMarkup(<ItemView item={act('renderLive', 'large')} ctx={ctx()} lang="pt" />);
    expect(html).not.toContain('disabled=""');
  });
});
