import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { useNegativaApoio, ativarNegativaApoio, desativarNegativaApoio } from '../../editor/negativaApoio.ts';
import { useUi } from '../../editor/state.ts';
import { ACTIONS } from './actions.ts';
import { txt, type RibbonItem } from './model.ts';
import { TABS } from './tabs.ts';

const folhas = (items: readonly RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? folhas(it.items) : it.kind === 'split' ? [it.main, ...folhas(it.menu)] : [it]));

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useUi.setState({ tool: 'select', view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [] });
  useNegativaApoio.setState({ ativo: false, beamId: null, escopo: 'viga', selecionadas: [], manterAjustadas: true, naoDivididas: [] });
  editor.load(createEmptyProject(), 'ribbon-negativa.hestia.json');
});

describe('aba Estrutura: botão Armadura negativa junto dos comandos de laje', () => {
  it('o botão é do conjunto do app, tem dica curta e rótulo nos 7 idiomas', () => {
    const painel = TABS.find((tb) => tb.id === 'estrutura')?.panels.find((p) => p.id === 'est-estrutura');
    expect(painel).toBeDefined();
    const itens = folhas(painel!.items);
    expect(itens.some((it) => it.kind === 'action' && it.action === 'armaduraNegativa')).toBe(true);
    expect(itens.some((it) => it.kind === 'action' && it.action === 'lajeEstrutural')).toBe(true);
    const def = ACTIONS.armaduraNegativa;
    expect(def.icon).toBe('rebar');
    expect(def.hint).toBeTruthy();
    const rotulos: Record<string, string> = {
      pt: 'Armadura negativa da laje',
      en: 'Slab negative reinforcement',
      es: 'Armadura negativa de la losa',
      de: 'Negativbewehrung der Decke',
      fr: 'Armature négative de la dalle',
      it: 'Armatura negativa del solaio',
      pl: 'Zbrojenie negatywne płyty',
    };
    for (const [lang, rotulo] of Object.entries(rotulos)) {
      expect(txt(def.label, lang as 'pt'), lang).toBe(rotulo);
      expect(txt(def.hint!, lang as 'pt'), lang).toBeTruthy();
    }
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect((I18N[lang] as Record<string, string>).neg_msg_clique_viga).toBeTruthy();
    }
  });

  it('clicar ativa a escolha da viga (status pede a viga) e clicar de novo desliga', () => {
    ACTIONS.armaduraNegativa.run();
    expect(useNegativaApoio.getState().ativo).toBe(true);
    expect(useUi.getState().status).toEqual({ key: 'neg_msg_clique_viga' });
    expect(ACTIONS.armaduraNegativa.pressed?.({} as never)).toBe(true);
    expect(editor.activeTool.id).toBe('select');
    ACTIONS.armaduraNegativa.run();
    expect(useNegativaApoio.getState().ativo).toBe(false);
    expect(ACTIONS.armaduraNegativa.pressed?.({} as never)).toBe(false);
    ativarNegativaApoio();
    desativarNegativaApoio();
    expect(useNegativaApoio.getState().ativo).toBe(false);
  });
});
