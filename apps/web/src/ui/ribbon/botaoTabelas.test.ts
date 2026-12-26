import { describe, expect, it } from 'vitest';
import { TABS } from './tabs.ts';
import type { RibbonItem } from './model.ts';

const folhas = (items: readonly RibbonItem[]): RibbonItem[] =>
  items.flatMap((i) => (i.kind === 'split' ? [i, ...folhas(i.menu)] : i.kind === 'stack' ? folhas(i.items) : [i]));
const tabelasDa = (aba: string): RibbonItem | undefined =>
  TABS.find((t) => t.id === aba)!.panels.flatMap((p) => p.items).find((i) => i.kind === 'split' && i.label === undefined && i.main.kind === 'action' && i.main.action === 'schedWalls');

describe('botão Tabelas', () => {
  it('a aba Analisar tem o mesmo botão dividido da aba Vista, com as mesmas ações', () => {
    const vista = tabelasDa('vista');
    const analisar = tabelasDa('analisar');
    expect(vista).toBeDefined();
    expect(analisar).toEqual(vista);
    expect(folhas([analisar!]).length).toBeGreaterThan(10);
  });

  it('em Analisar o painel fica depois dos comandos que já existiam', () => {
    expect(TABS.find((t) => t.id === 'analisar')!.panels.map((p) => p.id)).toEqual(['ana-sistemas', 'ana-tabelas']);
  });
});
