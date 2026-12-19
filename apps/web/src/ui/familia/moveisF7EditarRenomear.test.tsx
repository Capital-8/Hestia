import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject, criarFamiliaCaixaria, dividirVaoEmIguais, familiaDaBiblioteca, resolverVaosCaixaria, type Component, type Familia } from '@hestia/model';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { editor } from '../../editor/controller.ts';
import { useI18n, type Lang } from '../../editor/i18n.ts';
import { ComponentProperties, editarComponenteNoEditor } from '../ComponentProperties.tsx';
import { FamilyEditor, aplicarNomeDaFamilia } from './FamilyEditor.tsx';
import { familiaParaAbrir } from './FamiliaNovoMeus.tsx';
import { guardarModelo, lerMeusModelos, type Armazenamento } from './meusModelos.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

/*
 * Ficha F7 (D6, D8): "Editar componente" no móvel inserido abre a mesma família no editor; campo de nome no cabeçalho
 * renomeia com desfazer; reabrir de "Meus modelos" preserva id e nome (sem criar "(nova)" nem duplicar ao salvar de
 * novo). O cenário grande confirma que selecionar e renomear não recalculam a resolução a cada ação.
 */

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const original = reactReal.useSyncExternalStore;
let lang0: Lang;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => original(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
  lang0 = useI18n.getState().lang;
});

afterAll(() => {
  reactReal.useSyncExternalStore = original;
  useI18n.setState({ lang: lang0 });
});

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useFamilia.getState().ocultar();
});

afterEach(() => {
  vi.unstubAllGlobals();
  useFamilia.getState().ocultar();
});

const estado = () => useFamilia.getState();

class Memoria implements Armazenamento {
  readonly itens = new Map<string, string>();
  getItem(chave: string): string | null { return this.itens.get(chave) ?? null; }
  setItem(chave: string, valor: string): void { this.itens.set(chave, valor); }
  removeItem(chave: string): void { this.itens.delete(chave); }
}

function armario(): Familia {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560, nome: 'Armário', id: 'fam_armario_f7' });
  f.criadorTipo = 'armario';
  return f;
}

function cozinha(): Familia {
  const f = criarFamiliaCaixaria({ L: 1200, A: 900, P: 600, nome: 'Cozinha', id: 'fam_cozinha_f7' });
  f.criadorTipo = 'cozinha';
  return f;
}

function componente(id: string, familyId: string): Component {
  return { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: '' };
}

describe('D6 — editar móvel já inserido no projeto', () => {
  it('"Editar componente" aparece nas propriedades e abre a mesma família no editor (sem cópia "(nova)")', () => {
    const familia = armario();
    const p = createEmptyProject('teste-f7');
    p.componentFamilies = { [familia.id]: familia };
    p.elements.c1 = componente('c1', familia.id);
    editor.load(p, 'teste-f7.hestia.json');

    const html = renderToStaticMarkup(createElement(ComponentProperties, { ids: ['c1'] }));
    expect(html).toContain('Editar componente');
    expect(html).toContain('Abre este móvel no editor');

    editarComponenteNoEditor(familia);
    const s = estado();
    expect(s.aberta).toBe(true);
    expect(s.escolhendoTipo).toBe(false);
    expect(s.dialogo).toBeNull();
    expect(s.familia().id).toBe('fam_armario_f7');
    expect(s.familia().nome).toBe('Armário');
    expect(s.familia().nome).not.toContain('(nova)');
    expect(s.vaoSel).toBeNull();
    expect(s.sel).toBeNull();

    // O botão é só para móveis: um componente de instalação não abre no criador de móveis.
    const vaso = structuredClone(familiaDaBiblioteca('fam_vaso_sanitario')!);
    p.componentFamilies![vaso.id] = vaso;
    p.elements.c2 = componente('c2', vaso.id);
    editor.load(p, 'teste-f7-2.hestia.json');
    const htmlVaso = renderToStaticMarkup(createElement(ComponentProperties, { ids: ['c2'] }));
    expect(htmlVaso).not.toContain('Editar componente');
  });
});

describe('D8 — renomear e reabrir de "Meus modelos" sem "(nova)"', () => {
  it('salvar a cozinha como meu modelo, reabrir e salvar de novo mantém uma única entrada com o mesmo nome e id', () => {
    const storage = new Memoria();
    vi.stubGlobal('window', { localStorage: storage });
    const base = cozinha();
    expect(guardarModelo(storage, base)).toHaveLength(1);

    const meus = lerMeusModelos(storage);
    expect(meus.map((f) => f.id)).toEqual(['fam_cozinha_f7']);
    const reaberta = familiaParaAbrir(meus[0]!, true, 'cozinha');
    expect(reaberta.id).toBe('fam_cozinha_f7');
    expect(reaberta.nome).toBe('Cozinha');
    expect(reaberta.nome).not.toContain('(nova)');
    expect(guardarModelo(storage, reaberta)).toHaveLength(1);
    expect(lerMeusModelos(storage).map((f) => [f.id, f.nome])).toEqual([['fam_cozinha_f7', 'Cozinha']]);
  });

  it('o cartão da biblioteca continua abrindo cópia editável do tipo', () => {
    const base = cozinha();
    const copia = familiaParaAbrir(base, false, 'cozinha');
    expect(copia.id).not.toBe(base.id);
    expect(copia.nome).toBe('Cozinha (nova)');
  });

  it('o cabeçalho do editor tem campo de nome e renomear vira um passo de desfazer sem trocar o id', () => {
    const base = cozinha();
    const s = estado();
    // Abre como o cartão de "Meus modelos" (mesmo id), sem passar pela cópia.
    const reaberta = familiaParaAbrir(base, true, 'cozinha');
    s.novaFamilia(reaberta);
    s.set({ aberta: true, dialogo: null, escolhendoTipo: false });

    const html = renderToStaticMarkup(createElement(FamilyEditor));
    expect(html).toContain('id="fam-nome"');
    expect(html).toContain('value="Cozinha"');
    expect(html).toContain('aria-label="Nome do móvel"');

    aplicarNomeDaFamilia('  Cozinha planejada  ');
    expect(s.familia().nome).toBe('Cozinha planejada');
    expect(s.familia().id).toBe('fam_cozinha_f7');
    expect(s.desfazer()).toBe(true);
    expect(s.familia().nome).toBe('Cozinha');
    expect(s.familia().id).toBe('fam_cozinha_f7');
  });

  it('selecionar e renomear em móvel grande não recalcula a resolução a cada ação e fica no teto de tempo', () => {
    const f = criarFamiliaCaixaria({ L: 4000, A: 2400, P: 600 });
    f.criadorTipo = 'armario';
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 30)).toBeNull();
    const colunas = resolverVaosCaixaria(f, {}).filter((v) => v.folha).map((v) => v.id);
    expect(colunas).toHaveLength(30);
    for (const id of colunas) expect(dividirVaoEmIguais(f, id, 'z', 8)).toBeNull();

    const s = estado();
    s.novaFamilia(f);
    s.set({ aberta: true, dialogo: null, escolhendoTipo: false });
    const inicial = resolucaoCorrente();
    expect(inicial.pecas.length).toBeGreaterThan(200);
    const ids = inicial.pecas.map((p) => p.id);

    let recalculosNaSelecao = 0;
    const inicio = performance.now();
    for (let n = 0; n < 400; n += 1) {
      s.selecionarPeca(ids[n % ids.length]!);
      if (resolucaoCorrente() !== inicial) recalculosNaSelecao += 1;
    }
    aplicarNomeDaFamilia('Móvel grande renomeado');
    const depoisDoNome = resolucaoCorrente();
    const recalculosAposRenomear = depoisDoNome === inicial ? 0 : 1;
    expect(depoisDoNome.pecas.length).toBe(inicial.pecas.length);
    for (let n = 0; n < 100; n += 1) {
      s.selecionarPeca(ids[n % ids.length]!);
      if (resolucaoCorrente() !== depoisDoNome) recalculosNaSelecao += 1;
    }
    const ms = performance.now() - inicio;
    expect(recalculosNaSelecao).toBe(0);
    expect(recalculosAposRenomear).toBe(1);
    expect(ms).toBeLessThan(1500);
  });
});
