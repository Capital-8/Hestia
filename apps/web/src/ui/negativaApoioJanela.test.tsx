import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});
vi.mock('../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.store.project, useProjectVersion: () => 0 };
});

import type { Vec2 } from '@hestia/geom';
import { ProjectStore, createEmptyProject, makeBeam, makeLevel, makeSlab, type Beam, type Slab } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { useNegativaApoio, vigaElegivelNegativa, obterTrechosNegativaApoio, ativarNegativaApoio } from '../editor/negativaApoio.ts';
import { NegativaApoioJanela } from './NegativaApoioJanela.tsx';

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const useSesOriginal = reactReal.useSyncExternalStore;
beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => useSesOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});
afterAll(() => {
  reactReal.useSyncExternalStore = useSesOriginal;
  useI18n.setState({ lang: 'pt' });
});

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];

function baseProject() {
  const p = createEmptyProject('negativa ui');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = { ...p.slabTypes.ls_mac12!, estrutural: true, recobrimentoMm: 20 };
  return p;
}
function addBeam(p: ReturnType<typeof baseProject>, id: string, a: Vec2, b: Vec2): void {
  p.elements[id] = { ...makeBeam({ id, typeId: 'bt_conc_15x40', levelId: 'lv_0', a, b, marca: id.toUpperCase() }), order: p.nextOrder++ } as Beam;
}
function addSlab(p: ReturnType<typeof baseProject>, id: string, boundary: Vec2[], marca: string, apoiosBorda?: Slab['apoiosBorda'], extra: Partial<Slab> = {}): void {
  p.elements[id] = { ...makeSlab({ id, typeId: 'ls_mac12', levelId: 'lv_0', boundary, marca, ...(apoiosBorda ? { apoiosBorda } : {}), ...extra }), order: p.nextOrder++ } as Slab;
}
function loadComDuasLajesEUmVao(): ProjectStore {
  const p = baseProject();
  addBeam(p, 'v', { x: 4, y: -0.5 }, { x: 4, y: 4.5 });
  addSlab(p, 'a', rect(0, 0, 4, 4), 'L1', [{ borda: 1, tipo: 'eixo', vigaId: 'v' }]);
  addSlab(p, 'b', rect(4, 0, 8, 4), 'L2', [{ borda: 3, tipo: 'eixo', vigaId: 'v' }]);
  const store = new ProjectStore(p);
  editor.load(store.project, 'negativa-ui.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null });
  return editor.store;
}
const html = (): string => renderToStaticMarkup(createElement(NegativaApoioJanela));

describe('janela pequena da armadura negativa (kit)', () => {
  beforeEach(() => {
    useI18n.setState({ lang: 'pt' });
    useNegativaApoio.setState({ ativo: false, beamId: null, escopo: 'viga', selecionadas: [], manterAjustadas: true, naoDivididas: [] });
  });

  it('viga entre duas lajes: mostra campos com nomes das lajes, aviso de valores iniciais e ações do kit', () => {
    loadComDuasLajesEUmVao();
    ativarNegativaApoio();
    useNegativaApoio.setState({ beamId: 'v', selecionadas: ['v'], escopo: 'viga' });
    const h = html();
    expect(h).toContain('kit-janela');
    expect(h).toContain('Armadura negativa da laje');
    expect(h).toContain('ponto de partida');
    expect(h).toContain('não calcula nem recomenda quantidade');
    expect(h).not.toContain('não está dividida');
    expect(h).toContain('Comprimento em L1');
    expect(h).toContain('Comprimento em L2');
    expect(h).toContain('Bitola');
    expect(h).toContain('Espaçamento');
    expect(h).toContain('Dobra');
    expect(h).toContain('Só sobre esta viga');
    expect(h).toContain('Sobre as vigas selecionadas (1)');
    expect(h).toContain('Todo o pavimento');
    expect(h).toContain('Remover');
    expect(h).toContain('Aplicar');
    expect(h).toContain('id="neg-bitola"');
    expect(h).toContain('id="neg-espacamento"');
    expect(h).toContain('id="neg-comp-a"');
    expect(h).toContain('id="neg-comp-b"');
    expect(h).toContain('id="neg-dobra"');
  });

  it('laje não dividida: explica em uma frase e oferece "Dividir pelas vigas" (sem campos de armadura)', () => {
    const p = baseProject();
    addBeam(p, 'v', { x: 4, y: -0.5 }, { x: 4, y: 4.5 });
    addSlab(p, 'laje', rect(0, 0, 8, 4), 'L1');
    editor.load(new ProjectStore(p).project, 'negativa-ui-split.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null });
    ativarNegativaApoio();
    useNegativaApoio.setState({ beamId: 'v', naoDivididas: ['laje'] });
    const h = html();
    expect(h).toContain('A laje ainda não está dividida pelas vigas');
    expect(h).toContain('Dividir pelas vigas');
    expect(h).not.toContain('id="neg-bitola"');
  });

  it('vários trechos na mesma viga: lista cada trecho com os nomes das lajes', () => {
    const p = baseProject();
    addBeam(p, 'v', { x: 4, y: -0.5 }, { x: 4, y: 8.5 });
    addSlab(p, 'a', rect(0, 0, 4, 4), 'L1', [{ borda: 1, tipo: 'eixo', vigaId: 'v' }]);
    addSlab(p, 'b', rect(4, 0, 8, 4), 'L2', [{ borda: 3, tipo: 'eixo', vigaId: 'v' }]);
    addSlab(p, 'c', rect(0, 4, 4, 8), 'L3', [{ borda: 1, tipo: 'eixo', vigaId: 'v' }]);
    addSlab(p, 'd', rect(4, 4, 8, 8), 'L4', [{ borda: 3, tipo: 'eixo', vigaId: 'v' }]);
    editor.load(new ProjectStore(p).project, 'negativa-ui-segs.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null });
    expect(obterTrechosNegativaApoio(editor.project, 'v')).toHaveLength(2);
    ativarNegativaApoio();
    useNegativaApoio.setState({ beamId: 'v', selecionadas: ['v'], escopo: 'viga' });
    const h = html();
    expect(h).toContain('Trecho 1');
    expect(h).toContain('Trecho 2');
    expect(h).toContain('L1');
    expect(h).toContain('L2');
    expect(h).toContain('L3');
    expect(h).toContain('L4');
  });

  it('"Vários": duas vigas selecionadas com bitolas diferentes mostram o campo misto e a contagem', () => {
    const p = baseProject();
    addBeam(p, 'v1', { x: 4, y: -0.5 }, { x: 4, y: 4.5 });
    addBeam(p, 'v2', { x: 8, y: -0.5 }, { x: 8, y: 4.5 });
    addSlab(p, 'a', rect(0, 0, 4, 4), 'L1', [{ borda: 1, tipo: 'eixo', vigaId: 'v1' }]);
    addSlab(p, 'b', rect(4, 0, 8, 4), 'L2', [{ borda: 3, tipo: 'eixo', vigaId: 'v1' }, { borda: 1, tipo: 'eixo', vigaId: 'v2' }]);
    addSlab(p, 'c', rect(8, 0, 12, 4), 'L3', [{ borda: 3, tipo: 'eixo', vigaId: 'v2' }]);
    const store = new ProjectStore(p);
    editor.load(store.project, 'negativa-ui-varios.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null });
    editor.store.exec({ type: 'updateElements', ids: ['a'], patch: { armadurasApoio: [{ borda: 1, vigaId: 'v1', bitolaMm: 12, espacamentoCm: 20, esquerdaM: 0.7, direitaM: 0.7 }] } });
    ativarNegativaApoio();
    useNegativaApoio.setState({ beamId: 'v1', selecionadas: ['v1', 'v2'], escopo: 'selecionadas' });
    const h = html();
    expect(h).toContain('Sobre as vigas selecionadas (2)');
    expect(h).toContain('Vigas selecionadas: 2.');
    expect(h).toContain('placeholder="Vários"');
  });

  it('todas do pavimento: opção "Manter as que já foram ajustadas" marcada por padrão e mostra quantas serão mantidas', () => {
    const p = baseProject();
    addBeam(p, 'v1', { x: 4, y: -0.5 }, { x: 4, y: 4.5 });
    addBeam(p, 'v2', { x: 8, y: -0.5 }, { x: 8, y: 4.5 });
    addSlab(p, 'a', rect(0, 0, 4, 4), 'L1', [{ borda: 1, tipo: 'eixo', vigaId: 'v1' }]);
    addSlab(p, 'b', rect(4, 0, 8, 4), 'L2', [{ borda: 3, tipo: 'eixo', vigaId: 'v1' }, { borda: 1, tipo: 'eixo', vigaId: 'v2' }]);
    addSlab(p, 'c', rect(8, 0, 12, 4), 'L3', [{ borda: 3, tipo: 'eixo', vigaId: 'v2' }]);
    const store = new ProjectStore(p);
    editor.load(store.project, 'negativa-ui-pav.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null });
    editor.store.exec({ type: 'updateElements', ids: ['a', 'b'], patch: { armadurasApoio: [{ borda: 3, vigaId: 'v1', bitolaMm: 12, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0.8 }] } });
    // A lista explícita em b precisa do item da viga v1 com o valor ajustado e o de v2 padrão (como o painel antigo faz).
    editor.store.exec({ type: 'updateElements', ids: ['b'], patch: { armadurasApoio: [
      { borda: 3, vigaId: 'v1', bitolaMm: 12, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0.8 },
      { borda: 1, vigaId: 'v2', bitolaMm: 8, espacamentoCm: 15, esquerdaM: 0.5, direitaM: 0.5 },
    ] } });
    ativarNegativaApoio();
    useNegativaApoio.setState({ beamId: 'v1', selecionadas: ['v1'], escopo: 'pavimento', manterAjustadas: true });
    const h = html();
    expect(h).toContain('Todo o pavimento');
    expect(h).toContain('Manter as que já foram ajustadas');
    expect(h).toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    expect(h).toContain('Serão mantidas: 1.');
    expect(vigaElegivelNegativa(editor.project, 'v1')).toBe(true);
    expect(vigaElegivelNegativa(editor.project, 'v2')).toBe(true);
  });

  it('textos novos existem nos 7 idiomas com a palavra comum da obra', () => {
    const chaves = [
      'neg_titulo', 'neg_msg_clique_viga', 'neg_fld_alcance', 'neg_escopo_viga', 'neg_escopo_selecionadas',
      'neg_escopo_pavimento', 'neg_opt_manter_ajustadas', 'neg_fld_comprimento_em', 'neg_fld_dobra',
      'neg_fld_trecho', 'neg_opt_varios', 'neg_msg_laje_nao_dividida', 'neg_btn_remover', 'neg_undo_aplicar',
      'neg_undo_remover', 'neg_msg_selecionadas_contagem', 'neg_msg_manter_contagem',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dict = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dict[k], `${lang} ${k}`).toBeTruthy();
    }
    expect(I18N.pt.neg_titulo).toContain('Armadura');
    expect(I18N.en.neg_titulo).toContain('reinforcement');
    expect(I18N.es.neg_titulo).toContain('Armadura');
    expect(I18N.de.neg_titulo.toLowerCase()).toContain('bewehrung');
    expect(I18N.fr.neg_titulo).toContain('Armature');
    expect(I18N.it.neg_titulo).toContain('Armatura');
    expect(I18N.pl.neg_titulo).toContain('Zbrojenie');
  });
});
