import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ESTACA_PENETRACAO_PADRAO_M,
  ProjectStore,
  createEmptyProject,
  footingTypeMap,
  makeColumn,
  makePile,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { pedirConfirmacao, responderConfirmacao } from '../editor/confirmacaoPrompt.ts';
import { I18N, t as translate, type Lang } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { SecaoExcecaoElemento, alvosAplicarMesmoTipo, type ElementoArmadura } from './SecaoArmaduraElemento.tsx';
import { PileProperties } from './PileProperties.tsx';
import { estacasDoPreset } from './SecaoEstacas.tsx';
import { ACTIONS } from './ribbon/actions.ts';
import { rotuloAcaoDaFaixa } from './ribbon/parts.tsx';
import { TAB_ESTRUTURA } from './ribbon/tabEstrutura.ts';

const aqui = dirname(fileURLToPath(import.meta.url));
const idiomas: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

beforeEach(() => {
  editor.store.load(createEmptyProject('armadura-ui'));
  useUi.setState({ dialog: null, dialogArg: null, tool: 'select', view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [] });
});

describe('item 1: seção Armadura do painel em largura mínima de 260 px', () => {
  it('usa layout responsivo por contêiner, empilha campos e permite quebra de linha sem estilo solto', () => {
    const css = readFileSync(join(aqui, 'secacaoArmaduraElemento.css'), 'utf8');
    expect(css).toContain('container-type: inline-size');
    expect(css).toMatch(/@container\s*\(max-width:\s*520px\)/);
    expect(css).toMatch(/\.arm-layout\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/\.arm-el-origem\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
    expect(css).toContain('.arm-el-modo .kit-seg-op');
    expect(css).toMatch(/white-space:\s*normal/);
    expect(css).toContain('overflow-x: hidden');
    expect(css).not.toContain('.arm-el-cab');

    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1' }) });
    editor.load(s.project, 'armadura-ui.hestia.json');
    const html = renderToStaticMarkup(createElement(SecaoExcecaoElemento, { elemento: s.project.elements.c1 as ElementoArmadura }));
    expect(html).toContain('class="arm-el"');
    expect(html).toContain('arm-el-modo');
    expect(html).toContain('Do tipo');
    expect(html).toContain('Própria');
    expect(html).toContain('Usar a do tipo');
    expect(html).toContain('Armadura própria deste elemento');
    expect(html).toContain('Exceção neste elemento');
    expect(html).not.toContain('Numerar marcas');
    expect(html).not.toContain('style=');
  });
});

describe('item 3: botão Mostrar armaduras alterna rótulo e estado', () => {
  it('na faixa o rótulo vira Ocultar armaduras quando ligado, nos idos idiomas', () => {
    const painel = TAB_ESTRUTURA.panels.find((p) => p.id === 'est-armadura')!;
    const item = painel.items.find((it) => it.kind === 'action' && it.action === 'armaduras');
    expect(item).toBeDefined();
    expect(item!.kind === 'action' ? item!.label : undefined).toBeUndefined();
    const def = ACTIONS.armaduras;
    expect(rotuloAcaoDaFaixa(undefined, def, false, 'pt')).toBe('Mostrar armaduras');
    expect(rotuloAcaoDaFaixa(undefined, def, true, 'pt')).toBe('Ocultar armaduras');
    expect(rotuloAcaoDaFaixa(undefined, def, false, 'en')).toBe('Show reinforcement');
    expect(rotuloAcaoDaFaixa(undefined, def, true, 'en')).toBe('Hide reinforcement');
    for (const lang of idiomas) {
      expect(rotuloAcaoDaFaixa(undefined, def, false, lang)).toBeTruthy();
      expect(rotuloAcaoDaFaixa(undefined, def, true, lang)).toBeTruthy();
    }
  });
});

describe('item 4: confirmação com contagem ao copiar de outro elemento e aplicar a todos', () => {
  it('conta os alvos do mesmo tipo e as mensagens trazem a contagem nos sete idiomas', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 0 }, marca: 'P2' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 2, y: 0 }, marca: 'P3' }) });
    const alvos = alvosAplicarMesmoTipo(s.project, s.project.elements.c1 as ElementoArmadura);
    expect(alvos.sort()).toEqual(['c1', 'c2']);
    expect(alvos).toHaveLength(2);
    for (const lang of idiomas) {
      const msgAplicar = translate(lang, 'arm_elem_confirm_aplicar_tipo', { n: alvos.length });
      expect(msgAplicar).toContain('2');
      expect(msgAplicar).not.toContain('{n}');
      const msgCopiar = translate(lang, 'arm_elem_confirm_copiar_outro', { origem: 'P2', n: 1 });
      expect(msgCopiar).toContain('P2');
      expect(msgCopiar).toContain('1');
      expect(msgCopiar).not.toContain('{origem}');
    }
  });

  it('o diálogo de confirmação é modal e responde sim/não', async () => {
    const p = pedirConfirmacao('Aplicar a armadura a 2 elemento(s) com o mesmo tipo?');
    expect(useUi.getState().dialog).toBe('confirmacao');
    responderConfirmacao(true);
    await expect(p).resolves.toBe(true);
    const q = pedirConfirmacao('Copiar a armadura de P2 para 1 elemento(s) selecionado(s)?');
    responderConfirmacao(false);
    await expect(q).resolves.toBe(false);
  });

  it('a seção chama a confirmação (pedirConfirmacao) nos dois botões', () => {
    const fonte = readFileSync(join(aqui, 'SecaoArmaduraElemento.tsx'), 'utf8');
    expect(fonte).toContain('pedirConfirmacao(pergunta)');
    expect(fonte).toContain("t('arm_elem_confirm_copiar_outro'");
    expect(fonte).toContain("t('arm_elem_confirm_aplicar_tipo'");
  });
});

describe('item 5: penetração das estacas do bloco consistente', () => {
  it('o preset de 2 estacas nasce com a mesma penetração (10 cm), não 10 e 8 cm', () => {
    expect(ESTACA_PENETRACAO_PADRAO_M).toBe(0.1);
    const bloco = Object.values(footingTypeMap(createEmptyProject())).find((ft) => ft.shape === 'blocoEstaca')!;
    expect(bloco.piles?.[0]?.penetracaoM).toBe(0.1);
    const duas = estacasDoPreset(2, bloco, 'pt_conc_30', 0.15, bloco.piles ?? []);
    expect(duas).toHaveLength(2);
    expect(duas.map((p) => p.penetracaoM)).toEqual([0.1, 0.1]);
    const seis = estacasDoPreset(6, bloco, 'pt_conc_30', 0.15, [{ ...duas[0]!, penetracaoM: 0.12 }]);
    expect(new Set(seis.map((p) => p.penetracaoM)).size).toBe(1);
    expect(seis[0]!.penetracaoM).toBe(0.12);
  });
});

describe('item 6: botões Bloco e Estaca na faixa Estrutura', () => {
  it('a faixa tem Bloco e Estaca no painel Fundação e não inventa Tubulão sem tipo', () => {
    const painel = TAB_ESTRUTURA.panels.find((p) => p.id === 'est-fundacao')!;
    const acoes = painel.items.flatMap((it) => (it.kind === 'action' ? [it.action] : []));
    expect(acoes).toContain('bloco');
    expect(acoes).toContain('estaca');
    expect(acoes).not.toContain('tubulao' as never);
    const labels = painel.items.map((it) => (it.kind === 'action' && it.label ? (it.label as { pt: string }).pt : ''));
    expect(labels).toContain('Bloco');
    expect(labels).toContain('Estaca');
    expect(labels.join(' ').toLowerCase()).not.toContain('tubul');
  });

  it('Bloco escolhe o tipo de bloco e abre o editor; Estaca escolhe o tipo de estaca e abre o editor', () => {
    ACTIONS.bloco.run();
    expect(useUi.getState().tool).toBe('footing');
    expect(useUi.getState().options.footingTypeId).toBe('ft_bloco_80x80');
    expect(useUi.getState().dialog).toBe('footingType');
    expect(useUi.getState().dialogArg).toBe('ft_bloco_80x80');

    useUi.setState({ dialog: null, dialogArg: null });
    ACTIONS.estaca.run();
    expect(useUi.getState().tool).toBe('pile');
    expect(useUi.getState().options.pileTypeId).toBe('pt_conc_30');
    expect(useUi.getState().dialog).toBe('pileType');
    expect(useUi.getState().dialogArg).toBe('pt_conc_30');
  });

  it('a estaca isolada mostra Marca nas propriedades e a exceção de armadura só no diálogo do tipo', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addPile', pile: makePile({ id: 'pe1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 1, y: 2 }, marca: 'E1' }) });
    editor.load(s.project, 'armadura-estaca.hestia.json');
    const html = renderToStaticMarkup(createElement(PileProperties, { items: [s.project.elements.pe1 as never] }));
    expect(html).toContain('Marca');
    expect(html).toContain('value="E1"');
    expect(html).not.toContain('Numerar marcas');
    expect(html).not.toContain('Usar a do tipo');
    const excecao = renderToStaticMarkup(createElement(SecaoExcecaoElemento, { elemento: s.project.elements.pe1 as ElementoArmadura }));
    expect(excecao).toContain('Exceção neste elemento');
    expect(excecao).toContain('Usar a do tipo');
    expect(excecao).not.toContain('Marca estrutural');
    expect(excecao).not.toContain('Numerar marcas');
  });
});

describe('item 7: textos novos nos sete idiomas', () => {
  const chaves = [
    'arm_elem_usar_tipo_curto',
    'arm_elem_propria_curta',
    'arm_elem_confirm_copiar_outro',
    'arm_elem_confirm_aplicar_tipo',
    'arm_elem_excecao_titulo',
    'arm_elem_indicador',
    'str_prop_type_pile',
    'str_cat_piles',
    'str_dlg_pile_type',
    'str_fld_pile_length',
    'str_fld_pile_top_offset',
    'str_btn_bloco',
    'str_btn_estaca',
    'str_hint_bloco',
    'str_hint_estaca',
    'str_sel_pile_one',
    'str_sel_pile_many',
    'str_msg_pile_length_invalid',
    'tool_pile',
    'edc_count_pile_one',
    'edc_count_pile_many',
  ] as const;
  it('todas as chaves novas existem e têm texto nos sete idiomas', () => {
    for (const lang of idiomas) {
      const dict = I18N[lang] as Record<string, string>;
      for (const k of chaves) expect(dict[k], `${lang}:${k}`).toBeTruthy();
    }
  });
});
