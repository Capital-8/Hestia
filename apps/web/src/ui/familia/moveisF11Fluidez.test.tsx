import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { componenteDeTeste } from '@hestia/engine';
import { createEmptyProject, makeLevel, ProjectStore, type Familia, type Id, type Project } from '@hestia/model';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { FamiliaOpcoesMovel } from './FamiliaOpcoesMovel.tsx';
import { PainelParteMovel } from './FamiliaPainelParte.tsx';
import { pontoDePartida } from './criadorMoveis.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

/*
 * Regra de fluidez na F11: em família grande, abrir as Opções do móvel, alternar a aba e selecionar não recalcula a
 * resolução; num projeto grande, inserir e cada ferramenta do Modificar nos novos Puff/Cabeceira/Banco toca só os
 * elementos pedidos (os outros 600 mantêm a referência) e cabe no teto de tempo folgado.
 */

const contador = vi.hoisted(() => ({ resolver: 0 }));

vi.mock('@hestia/engine', async (importOriginal) => {
  const real = await importOriginal<typeof import('@hestia/engine')>();
  return {
    ...real,
    resolverFamilia: (...args: Parameters<typeof real.resolverFamilia>) => {
      contador.resolver += 1;
      return real.resolverFamilia(...args);
    },
  };
});

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const original = reactReal.useSyncExternalStore;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => original(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});

afterAll(() => {
  reactReal.useSyncExternalStore = original;
});

const estado = () => useFamilia.getState();
const N_OUTROS = 600;

describe('F11 — fluidez na família grande', () => {
  it('abrir as Opções, trocar de aba e selecionar não recalcula a família e fica no teto', () => {
    const f = pontoDePartida('cabeceira', { nome: 'Cabeceira grande' });
    const base = f.pecas[0]!;
    f.pecas = [...f.pecas, ...Array.from({ length: 300 }, (_, i) => ({ ...structuredClone(base), id: `extra_${i}` }))];
    estado().novaFamilia(f);
    estado().set({
      aberta: true, escolhendoTipo: false, dialogo: null, vista: '3d', modo3d: 'selecionar',
      nivel: 'basico', camadaAtiva: 'montagem', sel: null, vaoSel: null, parteSel: null, parteMovelSel: null,
    });
    const antes = resolucaoCorrente();
    contador.resolver = 0;
    const inicio = performance.now();
    const opcoes = renderToStaticMarkup(createElement(FamiliaOpcoesMovel));
    const tOpcoes = performance.now() - inicio;
    const t2 = performance.now();
    estado().selecionarPeca('extra_1');
    estado().selecionarPeca(null);
    estado().set({ camadaAtiva: 'parte_cabeceira', parteMovelSel: 'cabeceira' });
    const parte = renderToStaticMarkup(createElement(PainelParteMovel, { camada: 'parte_cabeceira' }));
    const tParte = performance.now() - t2;
    const ms = performance.now() - inicio;
    expect(opcoes).toContain('Opções do móvel');
    expect(opcoes).toContain('Modelo do móvel');
    expect(parte).toContain('Medidas do móvel');
    expect(resolucaoCorrente()).toBe(antes);
    expect(contador.resolver).toBe(0);
    expect(tOpcoes).toBeLessThan(500);
    expect(tParte).toBeLessThan(1000);
    expect(ms).toBeLessThan(1500);
    console.log(`[fluidez] F11 família grande (300 peças): recálculos=${contador.resolver}, opções=${tOpcoes.toFixed(1)} ms, parte=${tParte.toFixed(1)} ms, total=${ms.toFixed(1)} ms`);
  });
});

function cenario(): { s: ProjectStore; puff: Familia; cab: Familia; banco: Familia; alvos: Id[] } {
  const puff = pontoDePartida('puff', { nome: 'Puff F11' });
  const cab = pontoDePartida('cabeceira', { nome: 'Cabeceira F11' });
  const banco = pontoDePartida('banco', { nome: 'Banco F11' });
  const s = new ProjectStore(createEmptyProject('moveis-f11'));
  for (const family of [puff, cab, banco]) s.exec({ type: 'upsertFamily', family });
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 1', elevation: 3 }) });
  for (let i = 0; i < N_OUTROS; i++) {
    s.exec({ type: 'addComponent', component: componenteDeTeste(`out_${i}`, puff.id, 1 + (i % 30) * 0.3, 1 + Math.floor(i / 30) * 0.3) });
  }
  const alvos: Id[] = ['puf_a', 'cab_a', 'ban_a'];
  s.exec({ type: 'addComponent', component: componenteDeTeste('puf_a', puff.id, 2, 3) });
  s.exec({ type: 'addComponent', component: componenteDeTeste('cab_a', cab.id, 3, 3) });
  s.exec({ type: 'addComponent', component: componenteDeTeste('ban_a', banco.id, 4, 3) });
  return { s, puff, cab, banco, alvos };
}

/** Elementos que mudaram, nasceram ou sumiram entre dois estados do projeto. */
const tocados = (a: Project, b: Project): Id[] => {
  const ids = new Set([...Object.keys(a.elements), ...Object.keys(b.elements)]);
  return [...ids].filter((id) => a.elements[id] !== b.elements[id]).sort();
};
const outrosTocados = (ids: readonly Id[]): Id[] => ids.filter((id) => !id.startsWith('puf_') && !id.startsWith('cab_') && !id.startsWith('ban_') && !id.startsWith('novo_'));
const tempos: Array<[string, number]> = [];

function medir(nome: string, s: ProjectStore, f: () => void): Id[] {
  const antes = s.project;
  const t0 = performance.now();
  f();
  const dt = performance.now() - t0;
  tempos.push([nome, dt]);
  const mudaram = tocados(antes, s.project);
  expect(outrosTocados(mudaram), nome).toEqual([]);
  expect(dt, nome).toBeLessThan(300);
  return mudaram;
}

beforeAll(() => {
  tempos.length = 0;
});

describe('F11 — Modificar no projeto grande (600 componentes, Puff/Cabeceira/Banco novos)', () => {
  it('inserir um móvel novo não toca nos outros', () => {
    const { s, cab } = cenario();
    const mudaram = medir('inserir', s, () => s.exec({ type: 'addComponent', component: componenteDeTeste('novo_cab', cab.id, 8, 6) }));
    expect(mudaram).toEqual(['novo_cab']);
  });

  it('Mover: só os três móveis mudam', () => {
    const { s, alvos } = cenario();
    const mudaram = medir('mover', s, () => s.exec({ type: 'transform', ids: alvos, transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } }));
    expect(mudaram).toEqual([...alvos].sort());
  });

  it('Girar: só os três giram', () => {
    const { s, alvos } = cenario();
    const mudaram = medir('girar', s, () => s.exec({ type: 'transform', ids: alvos, transform: { kind: 'rotate', about: { x: 2, y: 3 }, angle: Math.PI / 2 } }));
    expect(mudaram).toEqual([...alvos].sort());
    s.undo();
    s.redo();
    expect(s.project.elements.cab_a).toBeDefined();
  });

  it('Espelhar: só os três espelham', () => {
    const { s, alvos } = cenario();
    const mudaram = medir('espelhar', s, () => s.exec({ type: 'transform', ids: alvos, transform: { kind: 'mirror', a: { x: 5, y: 0 }, b: { x: 5, y: 1 } } }));
    expect(mudaram).toEqual([...alvos].sort());
  });

  it('Copiar: nascem as cópias dos três e os originais ficam intactos', () => {
    const { s, alvos } = cenario();
    const idMap = { puf_a: 'puf_c', cab_a: 'cab_c', ban_a: 'ban_c' };
    const mudaram = medir('copiar', s, () => s.exec({ type: 'transform', ids: alvos, transform: { kind: 'translate', d: { x: 1, y: 1 } }, copy: { idMap } }));
    expect(mudaram).toEqual(['ban_c', 'cab_c', 'puf_c']);
  });

  it('Matriz: várias cópias em um passo de desfazer', () => {
    const { s } = cenario();
    const mudaram = medir('matriz', s, () => {
      s.transaction('matriz', () => {
        for (let i = 1; i <= 5; i++) {
          s.exec({ type: 'transform', ids: ['puf_a'], transform: { kind: 'translate', d: { x: 0.4 * i, y: 0 } }, copy: { idMap: { puf_a: `puf_m${i}` } } });
        }
      });
    });
    expect(mudaram).toEqual(['puf_m1', 'puf_m2', 'puf_m3', 'puf_m4', 'puf_m5']);
    s.undo();
    expect(s.project.elements.puf_m1).toBeUndefined();
  });

  it('Alinhar: só o móvel alinhado anda', () => {
    const { s } = cenario();
    const alvo = (s.project.elements.puf_a as { x: number }).x;
    const mudaram = medir('alinhar', s, () => s.exec({
      type: 'transform', ids: ['cab_a'],
      transform: { kind: 'translate', d: { x: alvo - (s.project.elements.cab_a as { x: number }).x, y: 0 } },
    }));
    expect(mudaram).toEqual(['cab_a']);
    expect((s.project.elements.cab_a as { x: number }).x).toBeCloseTo(alvo, 6);
  });

  it('Apagar: remove os três e desfazer/refazer volta e tira', () => {
    const { s, alvos } = cenario();
    const mudaram = medir('apagar', s, () => s.exec({ type: 'deleteElements', ids: alvos }));
    expect(mudaram).toEqual([...alvos].sort());
    s.undo();
    for (const id of alvos) expect(s.project.elements[id]).toBeDefined();
    s.redo();
    for (const id of alvos) expect(s.project.elements[id]).toBeUndefined();
  });

  it('Colar em níveis: leva os três para o outro pavimento num passo e o desfazer limpa', () => {
    const { s, alvos } = cenario();
    editor.load(s.project, 'moveis-f11.hestia.json');
    useUi.setState({
      view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null,
      selection: alvos, dialog: null, dialogArg: null, pastePreview: null, tool: 'select', typed: '', prompt: null,
    });
    editor.copySelection();
    const antes = s.project;
    const t0 = performance.now();
    const ok = editor.pasteLevelsDirect(['lv_1'], false);
    const dt = performance.now() - t0;
    tempos.push(['colar em níveis', dt]);
    expect(ok).toBe(true);
    const novos = Object.values(editor.project.elements).filter((e) => e.kind === 'component' && e.levelId === 'lv_1');
    expect(novos).toHaveLength(3);
    const mudaram = tocados(antes, editor.project);
    expect(mudaram).toHaveLength(3);
    expect(mudaram.every((id) => antes.elements[id] === undefined)).toBe(true);
    expect(dt).toBeLessThan(300);
    editor.undo();
    expect(Object.values(editor.project.elements).filter((e) => e.kind === 'component' && e.levelId === 'lv_1')).toHaveLength(0);
  });

  it('teto de tempo folgado: nenhuma ferramenta passa de 300 ms e os tempos ficam registrados', () => {
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(300);
    console.log(`[fluidez] F11 Modificar (600 componentes): ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  });
});
