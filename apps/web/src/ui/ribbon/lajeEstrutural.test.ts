import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeSlab } from '@hestia/model';
import { PerimeterTool, addSegs, newDraft, type NewSeg } from '@hestia/tools';
import { editor } from '../../editor/controller.ts';
import { useI18n, I18N } from '../../editor/i18n.ts';
import { escolherTipoLajeEstrutural, registrarTipoLajeEstruturalEscolhido, tiposDeLajeEstruturaisPrimeiro } from '../../editor/lajeEstrutural.ts';
import { perimeterActions } from '../../editor/perimeter.ts';
import { DEFAULT_OPTIONS, useUi } from '../../editor/state.ts';
import { slabOptions } from '../typeOptions.ts';
import { ACTIONS } from './actions.ts';
import { TABS } from './tabs.ts';
import { txt, type RibbonItem } from './model.ts';

const folhas = (items: readonly RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? folhas(it.items) : it.kind === 'split' ? [it.main, ...folhas(it.menu)] : [it]));

const retangulo = (x0: number, y0: number, x1: number, y1: number): NewSeg[] => [
  { a: { x: x0, y: y0 }, b: { x: x1, y: y0 } },
  { a: { x: x1, y: y0 }, b: { x: x1, y: y1 } },
  { a: { x: x1, y: y1 }, b: { x: x0, y: y1 } },
  { a: { x: x0, y: y1 }, b: { x: x0, y: y0 } },
];

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useUi.setState({ tool: 'select', view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [], options: DEFAULT_OPTIONS });
  editor.load(createEmptyProject(), 'teste.hestia.json');
});

describe('Laje estrutural na aba Estrutura', () => {
  it('o botão é grande, está junto de Viga e Pilar e tem o rótulo nos 7 idiomas', () => {
    const painel = TABS.find((tb) => tb.id === 'estrutura')?.panels.find((p) => p.id === 'est-estrutura');
    expect(painel).toBeDefined();
    const itens = folhas(painel?.items ?? []);
    const acao = itens.find((it) => it.kind === 'action' && it.action === 'lajeEstrutural');
    expect(acao).toMatchObject({ kind: 'action', action: 'lajeEstrutural', size: 'large' });
    expect(ACTIONS.lajeEstrutural.icon).toBe('slab');
    expect(ACTIONS.lajeEstrutural.shortcut).toBe('slab');
    const rotulos: Record<string, string> = {
      pt: 'Laje estrutural', en: 'Structural slab', es: 'Losa estructural', de: 'Tragende Decke',
      fr: 'Dalle structurelle', it: 'Solaio strutturale', pl: 'Strop konstrukcyjny',
    };
    for (const [lang, rotulo] of Object.entries(rotulos)) {
      expect(txt(ACTIONS.lajeEstrutural.label, lang as 'pt'), lang).toBe(rotulo);
      expect(txt(ACTIONS.lajeEstrutural.hint!, lang as 'pt'), lang).toBeTruthy();
    }
    const arquitetura = TABS.find((tb) => tb.id === 'arquitetura')?.panels.find((p) => p.id === 'construir');
    expect(arquitetura).toBeDefined();
    expect(folhas(arquitetura?.items ?? []).some((it) => it.kind === 'tool' && it.tool === 'slab')).toBe(true);
  });

  it('clicar ativa a mesma ferramenta de laje no modo de contorno com um tipo estrutural', () => {
    const antes = structuredClone(editor.project.slabTypes);
    ACTIONS.lajeEstrutural.run();
    expect(editor.perimetro.ativo).toBe(true);
    expect(editor.activeTool.id).toBe('perimeter');
    expect(editor.perimetro.view()).toMatchObject({ target: 'slab', shape: 'line' });
    expect(editor.perimetro.view().editing).toBeUndefined();

    const id = useUi.getState().options.slabTypeId;
    const tipo = editor.project.slabTypes[id]!;
    expect(tipo.name).toBe('Laje estrutural');
    expect(tipo.estrutural).toBe(true);
    expect(tipo.layers).toEqual([{ function: 'structure', materialId: 'mat_concreto', thickness: 0.12, wraps: false }]);
    expect(tipo.armadura?.[0]).toMatchObject({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 15 });
    expect(Object.keys(editor.project.slabTypes)).toHaveLength(Object.keys(antes).length + 1);
    for (const [tipoId, original] of Object.entries(antes)) expect(editor.project.slabTypes[tipoId]).toEqual(original);
  });

  it('cria o tipo padrão uma única vez e reutiliza no próximo clique', () => {
    ACTIONS.lajeEstrutural.run();
    const primeiro = useUi.getState().options.slabTypeId;
    const total = Object.keys(editor.project.slabTypes).length;
    perimeterActions.cancel();
    const versao = editor.store.version;
    ACTIONS.lajeEstrutural.run();
    expect(useUi.getState().options.slabTypeId).toBe(primeiro);
    expect(Object.keys(editor.project.slabTypes)).toHaveLength(total);
    expect(editor.store.version).toBe(versao);
  });

  it('com tipo estrutural existente usa o último escolhido sem alterar o projeto', () => {
    editor.store.exec({ type: 'upsertSlabType', slabType: { ...editor.project.slabTypes.ls_mac12!, estrutural: true } });
    editor.store.exec({ type: 'upsertSlabType', slabType: { ...editor.project.slabTypes.ls_mac15!, estrutural: true } });
    useUi.setState((s) => ({ options: { ...s.options, slabTypeId: 'ls_mac15' } }));
    const projeto = editor.store.project;
    const versao = editor.store.version;
    ACTIONS.lajeEstrutural.run();
    expect(useUi.getState().options.slabTypeId).toBe('ls_mac15');
    expect(editor.store.project).toBe(projeto);
    expect(editor.store.version).toBe(versao);
    perimeterActions.cancel();

    registrarTipoLajeEstruturalEscolhido('ls_mac12');
    useUi.setState((s) => ({ options: { ...s.options, slabTypeId: 'ls_cobertura' } }));
    ACTIONS.lajeEstrutural.run();
    expect(useUi.getState().options.slabTypeId).toBe('ls_mac12');
    expect(Object.keys(editor.project.slabTypes)).toHaveLength(4);
  });

  it('selecionar um tipo estrutural nas opções registra a última escolha', () => {
    useUi.setState((s) => ({ options: { ...s.options, slabTypeId: 'ls_mac15' } }));
    editor.store.exec({ type: 'upsertSlabType', slabType: { ...editor.project.slabTypes.ls_mac15!, estrutural: true } });
    registrarTipoLajeEstruturalEscolhido('ls_mac15');
    const r = escolherTipoLajeEstrutural(editor.store, 'pt', 'ls_mac12');
    expect(r).toEqual({ typeId: 'ls_mac15', criado: false });
  });

  it('desfazer e refazer cobrem a criação do tipo padrão e a laje criada com ele', () => {
    ACTIONS.lajeEstrutural.run();
    const tipoId = useUi.getState().options.slabTypeId;
    perimeterActions.cancel();
    editor.store.undo();
    expect(editor.project.slabTypes[tipoId]).toBeUndefined();
    editor.store.redo();
    expect(editor.project.slabTypes[tipoId]?.estrutural).toBe(true);

    ACTIONS.lajeEstrutural.run();
    const tool = editor.activeTool;
    expect(tool).toBeInstanceOf(PerimeterTool);
    (tool as PerimeterTool).loadDraft(addSegs(newDraft('slab'), retangulo(0, 0, 4, 3)));
    perimeterActions.finish();
    const lajeId = useUi.getState().selection[0]!;
    const laje = editor.project.elements[lajeId];
    expect(laje?.kind).toBe('slab');
    expect(laje?.kind === 'slab' && laje.typeId).toBe(tipoId);
    editor.store.undo();
    expect(editor.project.elements[lajeId]).toBeUndefined();
    expect(editor.project.slabTypes[tipoId]).toBeDefined();
    editor.store.redo();
    expect(editor.project.elements[lajeId]?.kind).toBe('slab');
  });

  it('o seletor de tipos de laje lista os estruturais primeiro', () => {
    editor.store.exec({ type: 'upsertSlabType', slabType: { ...editor.project.slabTypes.ls_mac15!, estrutural: true } });
    const ids = slabOptions(editor.project).map((o) => o.id);
    expect(ids).toEqual(['ls_mac15', 'ls_mac12', 'ls_cobertura', 'ls_unica']);
    expect(tiposDeLajeEstruturaisPrimeiro(Object.values(editor.project.slabTypes)).map((tp) => tp.id))
      .toEqual(['ls_mac15', 'ls_mac12', 'ls_cobertura', 'ls_unica']);
  });

  it('os textos novos existem nos 7 idiomas', () => {
    const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    for (const lang of idiomas) {
      const dict = I18N[lang] as Record<string, string>;
      for (const k of ['str_slab_estrutural_name', 'str_slab_estrutural_desc', 'str_undo_create_slab_estrutural']) {
        expect(dict[k], `${lang}:${k}`).toBeTruthy();
      }
      expect(txt(ACTIONS.lajeEstrutural.label, lang)).toBeTruthy();
    }
  });

  it('em projeto grande, com tipo estrutural já existente, clicar no botão não recalcula nem altera os elementos', () => {
    editor.store.exec({ type: 'upsertSlabType', slabType: { ...editor.project.slabTypes.ls_mac12!, estrutural: true } });
    const boundary = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    for (let i = 0; i < 300; i += 1) {
      editor.store.exec({ type: 'addSlab', slab: makeSlab({ id: `s${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary }) });
    }
    useUi.setState((s) => ({ options: { ...s.options, slabTypeId: 'ls_mac12' } }));
    const projeto = editor.store.project;
    const versao = editor.store.version;
    ACTIONS.lajeEstrutural.run();
    expect(editor.store.project).toBe(projeto);
    expect(editor.store.version).toBe(versao);
  });
});
