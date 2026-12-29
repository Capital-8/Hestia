import { beforeEach, describe, expect, it } from 'vitest';
import { I18N } from '../../editor/i18n.ts';
import { alternarArmaduras, alternarIsolamentoArmaduras, definirModoArmaduras, getModoArmaduras } from '../../editor/armadurasVisiveis.ts';
import { ACTIONS } from './actions.ts';
import { txt, type RibbonItem } from './model.ts';
import { TABS } from './tabs.ts';

const folhas = (items: readonly RibbonItem[]): RibbonItem[] => items.flatMap((it) => (it.kind === 'stack' ? folhas(it.items) : [it]));

beforeEach(() => {
  definirModoArmaduras('off');
});

describe('aba Estrutura ▸ Armadura', () => {
  it('tem os comandos Mostrar/Ocultar armaduras, Isolar armaduras e Seção horizontal de pilar', () => {
    const painel = TABS.find((t) => t.id === 'estrutura')?.panels.find((p) => p.id === 'est-armadura');
    expect(painel).toBeDefined();
    const acoes = folhas(painel!.items).flatMap((it) => (it.kind === 'action' ? [it.action] : []));
    // Inclusão deliberada de `columnSection` no painel Armadura (det-planta-armaduras); `tabelaFerros` e
    // `etiquetarArmaduras` ficam no painel Detalhamento da mesma aba.
    expect(acoes).toEqual(['armaduras', 'isolarArmaduras', 'columnSection']);
  });

  it('o botão Mostrar armaduras alterna rótulo e estado pressionado', () => {
    const def = ACTIONS.armaduras;
    expect(txt(def.label, 'pt')).toBe('Mostrar armaduras');
    expect(txt(def.labelOn!, 'pt')).toBe('Ocultar armaduras');
    expect(txt(def.label, 'en')).toBe('Show reinforcement');
    expect(txt(def.labelOn!, 'en')).toBe('Hide reinforcement');
    expect(def.icon).toBe('rebar');
    expect(def.pressed?.({} as never)).toBe(false);
    def.run();
    expect(getModoArmaduras()).toBe('sobrepor');
    expect(def.pressed?.({} as never)).toBe(true);
    def.run();
    expect(getModoArmaduras()).toBe('off');
  });

  it('Isolar armaduras reflete e alterna o modo isolar', () => {
    const def = ACTIONS.isolarArmaduras;
    expect(txt(def.label, 'pt')).toBe('Isolar armaduras');
    expect(def.icon).toBe('isolate');
    expect(def.pressed?.({} as never)).toBe(false);
    def.run();
    expect(getModoArmaduras()).toBe('isolar');
    expect(def.pressed?.({} as never)).toBe(true);
    expect(ACTIONS.armaduras.pressed?.({} as never)).toBe(true);
    def.run();
    expect(getModoArmaduras()).toBe('sobrepor');
    expect(def.pressed?.({} as never)).toBe(false);
    alternarArmaduras();
    expect(getModoArmaduras()).toBe('off');
    alternarIsolamentoArmaduras();
    expect(getModoArmaduras()).toBe('isolar');
  });
});

describe('i18n da visualização de armaduras nos 7 idiomas', () => {
  const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
  const chaves = [
    'arm_prop_vazio',
    'arm_hud_modo_sobrepor',
    'arm_hud_modo_isolar',
    'arm_hud_total',
    'arm_hud_truncado',
    'arm_hud_sem',
    'arm_hud_2d',
  ] as const;
  it('todas as chaves novas existem e têm texto nos 7 idiomas', () => {
    for (const lang of idiomas) {
      const dict = I18N[lang] as Record<string, string>;
      for (const k of chaves) expect(dict[k], `${lang}:${k}`).toBeTruthy();
    }
  });
});
