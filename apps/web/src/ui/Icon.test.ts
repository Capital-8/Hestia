import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Icon } from './Icon.tsx';
import { ACTIONS } from './ribbon/actions.ts';
import { allCommands } from './ribbon/commandSearch.ts';
import { TABS } from './ribbon/tabs.ts';
import { txt, type RibbonItem } from './ribbon/model.ts';

const leaves = (items: RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? leaves(it.items) : it.kind === 'split' ? [it.main, ...leaves(it.menu)] : [it]));

describe('ícone de esfera quadriculada (Materiais)', () => {
  it('está registrado com viewBox 32 e as duas cores do xadrez', () => {
    const html = renderToStaticMarkup(createElement(Icon, { name: 'materialSphere' }));
    expect(html).toContain('viewBox="0 0 32 32"');
    expect(html).toContain('class="ic"');
    expect(html).toContain('var(--accent-fg)'); // cores do tema (claro/escuro)
    expect(html).toContain('url(#ic-esfera-volume)');
    expect(html).toContain('class="ic-ln"');
    expect(html).not.toContain('viewBox="0 0 24 24"');
  });

  it('o item Materiais da aba Gerenciar usa o ícone de esfera', () => {
    const gerenciar = TABS.find((tb) => tb.id === 'gerenciar');
    const itens = leaves(gerenciar!.panels.flatMap((p) => p.items));
    const materiais = itens.find((it) => it.kind === 'action' && it.action === 'materials');
    expect(materiais).toBeDefined();
    expect(txt(ACTIONS.materials.label, 'pt')).toBe('Materiais');
    expect(ACTIONS.materials.icon).toBe('materialSphere');
  });
});

describe('ícone de pena (Conjuntos de penas)', () => {
  it('está registrado com viewBox 32 e o desenho da pena', () => {
    const html = renderToStaticMarkup(createElement(Icon, { name: 'pen' }));
    expect(html).toContain('viewBox="0 0 32 32"');
    expect(html).toContain('class="ic-s1"');
    expect(html).toContain('class="ic-ln"');
    expect(html).toContain('class="ic-ac"');
  });

  // Regra nova (28/12): um botão grande "Penas", com pena de escrever, no lugar dos três pequenos.
  it('a aba Gerenciar tem o botão grande Penas com a pena de escrever, sem os três pequenos', () => {
    expect(ACTIONS.lineWeights.icon).toBe('feather');
    expect(txt(ACTIONS.lineWeights.label, 'pt')).toBe('Penas');
    const gerenciar = TABS.find((tb) => tb.id === 'gerenciar');
    const itens = leaves(gerenciar!.panels.flatMap((p) => p.items));
    expect(itens.find((it) => it.kind === 'action' && it.action === 'lineWeights')).toMatchObject({ size: 'large' });
    expect(itens.some((it) => it.kind === 'action' && (it.action === 'penSets' || it.action === 'lineStyles'))).toBe(false);
    expect(renderToStaticMarkup(createElement(Icon, { name: 'feather' }))).toContain('class="ic-ac"');
  });

  it('a busca acha Penas por "penas", "espessura" e "linha"', () => {
    for (const q of ['penas', 'espessura', 'linha']) {
      const achados = allCommands('pt').filter((c) => c.label === 'Penas' && c.aliases?.some((a) => a.includes(q)));
      expect(achados, q).toHaveLength(1);
    }
  });
});
