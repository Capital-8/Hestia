import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolverFamilia } from '@hestia/engine';
import { temOpcoesDeMovel } from '@hestia/model';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { t, useI18n } from '../../editor/i18n.ts';
import { FamiliaFaixa } from './FamiliaFaixa.tsx';
import { FamiliaNovo } from './FamiliaNovo.tsx';
import { FamiliaOpcoesMovel } from './FamiliaOpcoesMovel.tsx';
import { PainelContexto } from './FamiliaPainelContexto.tsx';
import { camadasDaFamilia, chaveDaCamada } from './camadas.ts';
import { pontoDePartida } from './criadorMoveis.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import { calcularPartes } from './partesMovel.ts';

/*
 * Ficha F11 (D21, D22, D24): Puff, Cabeceira e Banco abrem "Opções do móvel" com modelos e medidas; "Medidas do móvel"
 * fica aberta por padrão na aba da parte; a aba do travesseiro se chama Travesseiro; "Em branco" passa a ser "Caixa vazia".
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

afterAll(() => {
  reactReal.useSyncExternalStore = original;
});

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
});

const estado = () => useFamilia.getState();

function abrir(familia: ReturnType<typeof pontoDePartida>): void {
  estado().novaFamilia(familia);
  estado().set({
    aberta: true, escolhendoTipo: false, dialogo: null, vista: '3d', modo3d: 'selecionar',
    nivel: 'basico', sel: null, vaoSel: null, parteSel: null, parteMovelSel: null, aninhadosSel: [],
  });
}

describe('F11 / D21 — Puff, Cabeceira e Banco com Opções do móvel e modelos', () => {
  it('os três abrem as Opções do móvel com Modelo e medidas; a cabeceira tem quatro modelos e peça real', () => {
    const esperados: Array<[string, string[]]> = [
      ['puff', ['Puff 450 × 450', 'Puff 600 × 600', 'Puff retangular 700 × 400']],
      ['cabeceira', ['Estofada', 'Madeira', 'Painel', 'Capitonê']],
      ['banco', ['Banco baixo (450)', 'Banco alto (650)']],
    ];
    for (const [tipo, modelos] of esperados) {
      const familia = pontoDePartida(tipo, { nome: tipo });
      expect(temOpcoesDeMovel(familia), tipo).toBe(true);
      abrir(familia);
      estado().set({ camadaAtiva: 'montagem' });
      const html = renderToStaticMarkup(createElement(PainelContexto));
      expect(html, tipo).toContain('Opções do móvel');
      expect(html, tipo).toContain('Modelo do móvel');
      expect(html, tipo).toContain('Largura (mm)');
      expect(html, tipo).toContain('Altura');
      expect(html, tipo).toContain('Profundidade (mm)');
      for (const m of modelos) expect(html, `${tipo}/${m}`).toContain(m);
      expect(renderToStaticMarkup(createElement(FamiliaOpcoesMovel)), tipo).toContain('data-testid="opcoes-movel"');
    }

    const cab = pontoDePartida('cabeceira', { nome: 'Cabeceira' });
    expect(cab.tipos.map((tipo) => tipo.nome)).toEqual(['Estofada', 'Madeira', 'Painel', 'Capitonê']);
    expect(cab.pecas.length).toBeGreaterThan(0);
    for (const tipo of cab.tipos) {
      const r = resolverFamilia(cab, { tipoId: tipo.id });
      expect(r.erros, tipo.id).toEqual([]);
      expect(r.pecas.filter((p) => !p.vazio), tipo.id).toHaveLength(1);
      expect(r.pecas[0]!.nome.toLowerCase(), tipo.id).toContain('cabeceira');
    }
    abrir(cab);
    estado().set({ camadaAtiva: 'montagem' });
    expect(renderToStaticMarkup(createElement(PainelContexto))).toContain('Material');
  });
});

describe('F11 / D22 — Medidas do móvel visíveis por padrão na aba da parte', () => {
  it('no sofá, a aba Assento abre com "Medidas do móvel" aberta e Largura/Altura/Profundidade visíveis', () => {
    const sofa = pontoDePartida('sofa', { nome: 'Sofá' });
    abrir(sofa);
    const r = resolucaoCorrente();
    const { categorias } = calcularPartes(sofa, r.corpos ?? [], r.pecas);
    const camadas = camadasDaFamilia(sofa.categoria, sofa.criadorTipo, categorias);
    expect(camadas).toContain('parte_assento');
    estado().set({ camadaAtiva: 'parte_assento', parteMovelSel: 'assento' });
    const html = renderToStaticMarkup(createElement(PainelContexto));
    expect(html).toContain('data-testid="painel-parte"');
    expect(html).toContain('Medidas do móvel');
    expect(html).toMatch(/<details[^>]*class="fam-opc-finos"[^>]*open/);
    expect(html).toContain('Largura (mm)');
    expect(html).toContain('Profundidade (mm)');
  });
});

describe('F11 / D24 — nome da aba do Travesseiro e "Em branco"', () => {
  it('a aba do Travesseiro se chama Travesseiro nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(t(lang, 'famc_cam_travesseiro'), lang).not.toBe('famc_cam_travesseiro');
      expect(t(lang, 'famc_cam_travesseiro'), lang).not.toBe(t(lang, 'famc_cam_cama'));
    }
    expect(chaveDaCamada('cama', 'travesseiro')).toBe('famc_cam_travesseiro');
    expect(chaveDaCamada('parte_colchao', 'travesseiro')).toBe('famc_cam_travesseiro');
    expect(chaveDaCamada('cama', 'cama')).toBe('famc_cam_cama');

    const travesseiro = pontoDePartida('travesseiro', { nome: 'Travesseiro' });
    abrir(travesseiro);
    const r = resolucaoCorrente();
    const { categorias } = calcularPartes(travesseiro, r.corpos ?? [], r.pecas);
    const camadas = camadasDaFamilia(travesseiro.categoria, travesseiro.criadorTipo, categorias);
    estado().set({ camadaAtiva: camadas[0]! });
    const html = renderToStaticMarkup(createElement(FamiliaFaixa));
    expect(html).toContain('<span>Travesseiro</span>');
    expect(html).not.toContain('<span>Cama</span>');
  });

  it('"Em branco" vira "Caixa vazia" nos sete idiomas e a tela inicial mostra o nome novo', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(t(lang, 'cr_tipo_branco'), lang).not.toBe('cr_tipo_branco');
      expect(t(lang, 'cr_tipo_branco'), lang).not.toBe('Em branco');
    }
    expect(t('pt', 'cr_tipo_branco')).toBe('Caixa vazia');
    expect(pontoDePartida('branco').nome).toBe('Caixa vazia');
    const html = renderToStaticMarkup(createElement(FamiliaNovo));
    expect(html).toContain('Caixa vazia');
    expect(html).not.toContain('Em branco');
  });
});
