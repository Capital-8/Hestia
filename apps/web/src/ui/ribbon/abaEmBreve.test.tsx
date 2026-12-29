import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Ribbon } from '../Ribbon.tsx';
import { hasIcon } from '../Icon.tsx';
import { FaixaEmBreve, rotuloDaAba } from './abaEmBreve.tsx';
import { allCommands } from './commandSearch.ts';
import { txt } from './model.ts';
import { TABS, TAB_ORDER } from './tabs.ts';

const LANGS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const NOMES = ['Infraestrutura', 'Infrastructure', 'Infraestructura', 'Infrastruktur', 'Infrastructure', 'Infrastruttura', 'Infrastruktura'];
const DICAS = ['Em breve', 'Coming soon', 'Próximamente', 'Demnächst', 'Bientôt disponible', 'Prossimamente', 'Wkrótce'];
const aba = TABS.find((tb) => tb.id === 'infraestrutura')!;

describe('aba Infraestrutura (em breve)', () => {
  it('fica entre Sistemas e Analisar, sem painéis nem comandos', () => {
    const i = TAB_ORDER.indexOf('infraestrutura');
    expect([TAB_ORDER[i - 1], TAB_ORDER[i + 1]]).toEqual(['sistemas', 'analisar']);
    expect(aba.emBreve).toBe(true);
    expect(aba.panels).toEqual([]);
    expect(TABS.filter((tb) => tb.emBreve).map((tb) => tb.id)).toEqual(['infraestrutura']);
    expect(allCommands('pt').some((c) => c.where.startsWith('Infraestrutura'))).toBe(false);
  });

  it('nome e dica nos sete idiomas', () => {
    expect(LANGS.map((l) => txt(aba.label, l))).toEqual(NOMES);
    expect(LANGS.map((l) => rotuloDaAba(aba, l).dica)).toEqual(DICAS);
  });

  it('o botão da faixa leva dica, relógio decorativo e o aviso para o leitor de tela', () => {
    const html = renderToStaticMarkup(<Ribbon />);
    const botao = /<button class="rtab" title="Em breve">.*?<\/button>/.exec(html)?.[0] ?? '';
    expect(hasIcon('clock')).toBe(true);
    expect(botao).toContain('Infraestrutura');
    expect(botao).toContain('class="rtab-soon"');
    expect(botao).toContain('width="14"');
    expect(botao).toContain('aria-hidden="true"');
    expect(botao).toContain('<span class="sr-only">, em breve</span>');
  });

  it('as outras abas não ganham dica nem relógio', () => {
    for (const tb of TABS.filter((x) => !x.emBreve)) expect(rotuloDaAba(tb, 'pt')).toEqual({ dica: undefined, conteudo: txt(tb.label, 'pt') });
  });

  it('a faixa aberta só tem o texto, sem botões', () => {
    const html = renderToStaticMarkup(<FaixaEmBreve lang="pt" />);
    expect(html).toContain('class="ribbon ribbon-soon"');
    expect(html).toContain('<p>Em breve</p>');
    expect(html).not.toContain('<button');
  });
});
