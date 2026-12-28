import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { t as traduzir, type Lang } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import type { RibbonCtx } from './actions.ts';
import { searchCommands } from './commandSearch.ts';
import { painelEletrico } from './sistemas/eletrico.ts';

/*
 * Quadro de distribuição (0.3.0, ficha 4): achável pela busca de comandos por QD, disjuntor, quadro elétrico e painel,
 * e a barra de estado diz que duplo clique monta o quadro depois de colocar.
 */

const ctx = (): RibbonCtx => ({ view: 'plan', tool: 'select', selection: [], options: useUi.getState().options, p: createEmptyProject() } as unknown as RibbonCtx);
const LANGS: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

describe('busca do quadro de distribuição', () => {
  it.each(['quadro', 'QD', 'disjuntor', 'quadro elétrico', 'painel'])('acha o quadro pela palavra "%s" em português', (q) => {
    const hits = searchCommands(q, 'pt', ctx());
    expect(hits.some((c) => c.id === 'act:pontoQuadro')).toBe(true);
  });

  it.each(['panel', 'breaker', 'QD'])('acha o quadro pela palavra "%s" em inglês', (q) => {
    expect(searchCommands(q, 'en', ctx()).some((c) => c.id === 'act:pontoQuadro')).toBe(true);
  });

  it('o resultado mostra o nome do comando, não a palavra de busca', () => {
    const hit = searchCommands('QD', 'pt', ctx()).find((c) => c.id === 'act:pontoQuadro');
    expect(hit?.label).toBe('Quadro de distribuição');
  });

  it.each(LANGS)('cada idioma (%s) tem palavras de busca para o quadro', (lang) => {
    expect(traduzir(lang, 'm54_busca').split('|').length).toBeGreaterThanOrEqual(4);
  });
});

describe('quadro na faixa e mensagem de colocação', () => {
  it('o quadro é botão grande, logo depois do Eletroduto', () => {
    const itens = painelEletrico().items;
    const i = itens.findIndex((it) => it.kind === 'action' && it.action === 'pontoQuadro');
    expect(i).toBeGreaterThan(-1);
    expect(i).toBeLessThanOrEqual(1);
    expect((itens[i] as { size: string }).size).toBe('large');
  });

  it.each(LANGS)('a mensagem de colocação (%s) diz que duplo clique monta o quadro', (lang) => {
    const msg = traduzir(lang, 'm54_colocado', { nome: 'QD1' });
    expect(msg).toContain('QD1');
    expect(msg.split('\n')).toHaveLength(1);
    expect(msg.toLowerCase()).toMatch(/duplo clique|doppelklick|doble clic|double-click|double-clic|doppio clic|dwukrotne/);
  });
});
