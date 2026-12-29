import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolverFamilia, type PecaResolvida } from '@hestia/engine';
import {
  GERADORES_MOVEIS,
  criarFamiliaCaixaria,
  desenharPortaNaFachada,
  dividirVao,
  dividirVaoEmIguais,
  resolverVaosCaixaria,
  sincronizarCaixaria,
  type Familia,
} from '@hestia/model';
import type { AlvoSelecao3D, SondaClique3D } from '@hestia/render';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PainelContexto } from './FamiliaPainelContexto.tsx';
import type { CamadaFamilia } from './camadas.ts';
import { calcularPartes } from './partesMovel.ts';
import { ehMarcenariaOuCaixaria, tratarSondaParte } from './parteSonda.ts';
import { tratarSonda3D } from './familia3dSonda.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

/*
 * D2: no 3D da marcenaria/caixaria o clique resolve a seleção pela decisão da marcenaria (peça, espaço ou fachada,
 * conforme o alternador e o Alt), e não pelo grupo de partes. Estofados, assentos, camas e mesas continuam com o grupo
 * de partes. O painel mostra o que foi clicado; selecionar num móvel grande não recalcula a resolução.
 */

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
afterAll(() => { reactReal.useSyncExternalStore = original; });

const estado = () => useFamilia.getState();
const textoDe = (el: React.ReactElement): string => renderToStaticMarkup(el);
const semTexto = (): string => '';

function familiaComPrateleira(): Familia {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  f.criadorTipo = 'armario';
  expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
  return f;
}

function familiaComPorta(): Familia {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  f.criadorTipo = 'armario';
  expect(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5)).toBeNull();
  const r = desenharPortaNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 0, z1: 720 }, { folhas: 1 }, { L: 800, A: 720, esp: 18 });
  expect(r.erro).toBeNull();
  sincronizarCaixaria(f);
  return f;
}

function abrir(f: Familia, alvo: AlvoSelecao3D = 'peca', camada: CamadaFamilia = 'caixa'): void {
  const s = estado();
  s.novaFamilia(f);
  s.set({ dialogo: null, camadaAtiva: camada, alvoSelecao: alvo, modo3d: 'selecionar', nivel: 'basico' });
}

const sonda = (indicePeca: number | null, extra: Partial<SondaClique3D> = {}): SondaClique3D => ({
  indicePeca,
  distanciaPeca: indicePeca === null ? null : 0.4,
  indicesPeca: indicePeca === null ? [] : [indicePeca],
  indiceCorpo: null,
  distanciaCorpo: null,
  espaco: {
    vaoId: 'raiz', posicaoNormalizada: 0.5, medidaInicioMm: 0, medidaFimMm: 0,
    eixo: 'z', clientX: 0, clientY: 0, ladoHorizontal: 'esquerda',
  },
  fachada: null,
  somar: false,
  alt: false,
  clientX: 0,
  clientY: 0,
  ...extra,
});

function clicarNo3D(s: SondaClique3D, pecas: readonly PecaResolvida[], env: Record<string, unknown>): void {
  tratarSonda3D(s, pecas, env, (id, somar = false) => estado().selecionarPeca(id, somar), semTexto);
}

const indiceDaPrateleira = (pecas: readonly PecaResolvida[]): number => pecas.findIndex((p) => p.id.startsWith('cx_prat_'));

beforeEach(() => {
  estado().set({ nivel: 'basico' });
});
afterEach(() => {
  estado().selecionarParteMovel(null);
  estado().set({ parteMovelHover: null });
});

describe('decisão por tipo no clique 3D', () => {
  it('marcenaria/caixaria vai para a decisão da marcenaria; estofados, assentos, camas e mesas continuam por parte', () => {
    for (const tipo of ['armario', 'guarda_roupa', 'cozinha', 'estante', 'painel', 'branco'] as const) {
      expect(ehMarcenariaOuCaixaria({ criadorTipo: tipo, categoria: 'mobiliario', caixaria: undefined }), tipo).toBe(true);
    }
    for (const tipo of ['sofa', 'poltrona', 'puff', 'cama', 'colchao', 'travesseiro', 'cabeceira', 'cadeira', 'banqueta', 'banco', 'mesa', 'importado'] as const) {
      expect(ehMarcenariaOuCaixaria({ criadorTipo: tipo, categoria: 'mobiliario', caixaria: undefined }), tipo).toBe(false);
    }
    expect(ehMarcenariaOuCaixaria({ criadorTipo: undefined, categoria: 'marcenaria', caixaria: undefined })).toBe(true);
    expect(ehMarcenariaOuCaixaria({ criadorTipo: undefined, categoria: 'mobiliario', caixaria: undefined })).toBe(false);
  });

  it('tratarSondaParte devolve false em cada tipo de marcenaria/caixaria e não muda a seleção', () => {
    for (const tipo of ['armario', 'guarda_roupa', 'cozinha', 'estante', 'painel', 'branco'] as const) {
      const f = familiaComPrateleira();
      f.criadorTipo = tipo;
      abrir(f);
      const r = resolverFamilia(f, {});
      const i = indiceDaPrateleira(r.pecas);
      expect(i).toBeGreaterThanOrEqual(0);
      const p = calcularPartes(f, r.corpos ?? [], r.pecas);
      expect(tratarSondaParte(sonda(i), p.partes, r.corpos ?? [], r.pecas), tipo).toBe(false);
      expect(estado().sel, tipo).toBeNull();
      expect(estado().parteMovelSel, tipo).toBeNull();
    }
  });
});

describe('marcenária no 3D: prateleira, espaço, Alt e fachada', () => {
  it('clicar na prateleira seleciona a prateleira e o painel mostra as propriedades dela', () => {
    const f = familiaComPrateleira();
    abrir(f);
    const r = resolverFamilia(f, {});
    const i = indiceDaPrateleira(r.pecas);
    expect(i).toBeGreaterThanOrEqual(0);
    clicarNo3D(sonda(i), r.pecas, r.env);
    const s = estado();
    expect(s.sel).toBe(r.pecas[i]!.id);
    expect(s.parteSel).toBeNull();
    expect(s.vaoSel).toBeNull();
    expect(s.parteMovelSel).toBeNull();
    const html = textoDe(createElement(PainelContexto));
    expect(html).toContain('Peça');
    expect(html).toContain('Nome da peça');
    expect(html).toContain('value="Prateleira"');
    expect(html).toContain('Medidas (mm)');
    expect(html).not.toContain('data-testid="painel-parte"');
  });

  it('o alvo Espaço (Selecionar espaço) ignora a prateleira e o Alt+clique troca para espaço temporariamente', () => {
    const f = familiaComPrateleira();
    const r = resolverFamilia(f, {});
    const i = indiceDaPrateleira(r.pecas);
    abrir(f, 'espaco');
    clicarNo3D(sonda(i), r.pecas, r.env);
    expect(estado().sel).toBeNull();
    expect(estado().vaoSel).toBe('raiz');
    expect(estado().parteMovelSel).toBeNull();
    expect(textoDe(createElement(PainelContexto))).toContain('Espaço');

    abrir(f, 'peca');
    clicarNo3D(sonda(i, { alt: true }), r.pecas, r.env);
    expect(estado().sel).toBeNull();
    expect(estado().vaoSel).toBe('raiz');
    expect(estado().parteMovelSel).toBeNull();
  });

  it('o alvo Fachada seleciona a porta sob o clique e o painel mostra as propriedades da porta', () => {
    const f = familiaComPorta();
    abrir(f, 'fachada', 'fachada');
    const r = resolverFamilia(f, {});
    const iPorta = r.pecas.findIndex((p) => p.id.startsWith('cx_frente_'));
    expect(iPorta).toBeGreaterThanOrEqual(0);
    clicarNo3D(sonda(iPorta, { fachada: { xMm: 400, zMm: 200 } }), r.pecas, r.env);
    const s = estado();
    expect(s.sel).toBeNull();
    expect(s.vaoSel).toBeNull();
    expect(s.parteSel).toBe('porta-1');
    expect(s.parteMovelSel).toBeNull();
    const html = textoDe(createElement(PainelContexto));
    expect(html).toContain('Parte da fachada selecionada');
    expect(html).toContain('Porta de 1 folha(s)');
  });
});

describe('estofado inalterado', () => {
  it('sofá continua selecionando a parte (grupos de braços) e não passa pela decisão da marcenaria', () => {
    const f = structuredClone(GERADORES_MOVEIS.find((x) => x.id === 'fam_gerador_sofa')!);
    f.criadorTipo = 'sofa';
    abrir(f);
    const r = resolucaoCorrente();
    const p = calcularPartes(f, r.corpos ?? [], r.pecas);
    const indice = (r.corpos ?? []).findIndex((c) => c.id === 'coximBracoE');
    expect(indice).toBeGreaterThanOrEqual(0);
    const sondaSofa = sonda(null, { indiceCorpo: indice, distanciaCorpo: 1, distanciaPeca: null, indicePeca: null });
    let chamouMarcenaria = 0;
    const tratou = tratarSondaParte(sondaSofa, p.partes, r.corpos ?? [], r.pecas);
    if (!tratou) chamouMarcenaria += 1;
    expect(tratou).toBe(true);
    expect(chamouMarcenaria).toBe(0);
    const s = estado();
    expect(s.parteMovelSel).toBe('braco');
    expect(s.camadaAtiva).toBe('parte_bracos');
    expect(s.sel).toBeNull();
    expect(s.vaoSel).toBeNull();
  });
});

describe('fluidez ao selecionar num móvel grande', () => {
  it('selecionar em móvel com centenas de peças não recalcula a resolução e fica dentro do teto', () => {
    const f = criarFamiliaCaixaria({ L: 4000, A: 2400, P: 600 });
    f.criadorTipo = 'armario';
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 30)).toBeNull();
    const colunas = resolverVaosCaixaria(f, {}).filter((v) => v.folha).map((v) => v.id);
    expect(colunas).toHaveLength(30);
    for (const id of colunas) expect(dividirVaoEmIguais(f, id, 'z', 8)).toBeNull();
    const r = resolverFamilia(f, {});
    expect(r.pecas.length).toBeGreaterThan(200);
    abrir(f);
    const inicial = resolucaoCorrente();
    expect(inicial.pecas.length).toBeGreaterThan(200);
    const i = indiceDaPrateleira(inicial.pecas);
    expect(i).toBeGreaterThanOrEqual(0);
    const inicio = performance.now();
    for (let n = 0; n < 200; n += 1) {
      clicarNo3D(sonda(i), inicial.pecas, inicial.env);
    }
    const ms = performance.now() - inicio;
    expect(estado().sel).toBe(inicial.pecas[i]!.id);
    expect(resolucaoCorrente()).toBe(inicial);
    expect(ms).toBeLessThan(1000);
  });
});
