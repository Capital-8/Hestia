import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { toolLabel, type Lang } from '../../editor/i18n.ts';
import { Icon, hasIcon } from '../Icon.tsx';
import { ICONES_MASSA_TERRENO } from '../iconesMassaTerreno.ts';
import { ICONES_VEGETACAO } from '../iconesVegetacao.ts';
import { ACTIONS } from './actions.ts';
import { allCommands } from './commandSearch.ts';
import { soon, stack, tool, txt, type RibbonItem } from './model.ts';
import { prioridadeDoPainel } from './panelPriority.ts';
import { TABS } from './tabs.ts';

const folhas = (items: RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? folhas(it.items) : it.kind === 'split' ? [it.main, ...folhas(it.menu)] : [it]));
const aba = (id: string) => TABS.find((tb) => tb.id === id)!;
const FERRAMENTAS = ['planta', 'pincel', 'trepadeira'] as const;
const LINGUAS: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

describe('painel Vegetação em Massa e terreno', () => {
  it('fica logo depois do Terreno, com os três botões grandes e o quantitativo pequeno', () => {
    const ids = aba('massa').panels.map((pn) => pn.id);
    expect(ids.indexOf('vegetacao')).toBe(ids.indexOf('mas-terreno') + 1);
    const itens = folhas(aba('massa').panels.find((pn) => pn.id === 'vegetacao')!.items);
    expect(itens.map((it) => (it.kind === 'tool' ? `${it.tool}:${it.size}` : it.kind === 'action' ? `${it.action}:${it.size}` : it.kind)))
      .toEqual(['planta:large', 'pincel:large', 'trepadeira:large', 'schedVegetacao:small']);
    expect(ACTIONS.schedVegetacao).toBeDefined();
  });

  it('não sobra na Arquitetura nem se repete em outra aba', () => {
    expect(aba('arquitetura').panels.map((pn) => pn.id)).not.toContain('vegetacao');
    const donas = TABS.filter((tb) => folhas(tb.panels.flatMap((pn) => pn.items)).some((it) => it.kind === 'tool' && (FERRAMENTAS as readonly string[]).includes(it.tool)));
    expect(donas.map((tb) => tb.id)).toEqual(['massa']);
  });

  it('título e busca de comandos saem no idioma, apontando a aba nova', () => {
    const titulo = aba('massa').panels.find((pn) => pn.id === 'vegetacao')!.title;
    expect(LINGUAS.map((l) => txt(titulo, l))).toEqual(['Vegetação', 'Vegetation', 'Vegetación', 'Vegetation', 'Végétation', 'Vegetazione', 'Roślinność']);
    for (const lang of LINGUAS) {
      const cmds = allCommands(lang);
      const onde = `${txt(aba('massa').label, lang)} › ${txt(titulo, lang)}`;
      for (const id of [...FERRAMENTAS.map((f) => `tool:${f}`), 'act:schedVegetacao']) {
        expect(cmds.find((c) => c.id === id)?.where, `${lang} ${id}`).toBe(onde);
      }
      for (const f of FERRAMENTAS) expect(cmds.find((c) => c.id === `tool:${f}`)?.label).toBe(toolLabel(f, lang));
    }
  });
});

describe('recolhimento: painel sem nada disponível sai antes', () => {
  it('Terreno, Vegetação e Lote valem mais que os painéis só "em breve" da aba', () => {
    const prio = (id: string) => prioridadeDoPainel(id, aba('massa').panels.find((pn) => pn.id === id)!.items);
    for (const fica of ['mas-terreno', 'vegetacao', 'mas-lote']) {
      for (const sai of ['mas-massa', 'mas-por-massa']) expect(prio(fica)).toBeGreaterThan(prio(sai));
    }
  });

  it('a regra é geral: pilha só "em breve" conta; com uma ferramenta, o painel volta ao normal', () => {
    expect(prioridadeDoPainel('x', [soon('a'), stack(soon('b', undefined, 'small'))])).toBeLessThan(prioridadeDoPainel('x'));
    expect(prioridadeDoPainel('x', [soon('a'), tool('planta')])).toBe(prioridadeDoPainel('x'));
    expect(prioridadeDoPainel('x', [])).toBe(prioridadeDoPainel('x'));
  });
});

describe('ícones da vegetação', () => {
  it('estão registrados em 32×32, só com classes do conjunto, e nenhum repete outro', () => {
    const conjunto = new Set(['s1', 's2', 's3', 'bl', 'gl', 'ln', 'ln2', 'ac', 'fa', 'ds', 'tx']);
    for (const nome of FERRAMENTAS) {
      expect(hasIcon(nome)).toBe(true);
      const html = renderToStaticMarkup(createElement(Icon, { name: nome }));
      expect(html).toContain('viewBox="0 0 32 32"');
      for (const [, c] of html.matchAll(/ic-([a-z0-9]+)/g)) expect(conjunto, `${nome}: ic-${c}`).toContain(c);
      expect(html).not.toMatch(/fill=|stroke=/);
    }
    const desenhos = [...Object.values(ICONES_VEGETACAO), ICONES_MASSA_TERRENO.terrSiteComp];
    expect(new Set(desenhos).size).toBe(desenhos.length);
  });
});
