import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BIBLIOTECA_MEP, FAMILIA_ARMARIO, type Familia } from '@hestia/model';
import { useI18n } from '../../editor/i18n.ts';
import { FamiliaDisciplina } from './FamiliaDisciplina.tsx';
import { FamiliaFaixa } from './FamiliaFaixa.tsx';
import { NavegadorFamilia, PropriedadesFamilia } from './FamiliaPaineis.tsx';
import { pontoDePartida } from './criadorMoveis.ts';
import { useCorpoSel } from './familiaCorpo.ts';
import { resolucaoCorrente, useFamilia, type FamiliaState } from './familiaStore.ts';

/*
 * Ficha F5 / D18: no Básico, os painéis de outras disciplinas (Ligações, Detalhes, Símbolos 2D, Planos de referência,
 * Disciplina da família, Formas e Deformadores) ficam ocultos em todos os móveis; o Avançado reabre todos. Famílias de
 * disciplina marcada (MEP) continuam com seus painéis no Básico. Os botões da barra deixam de ser só ícone e mostram texto.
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

const estado = () => useFamilia.getState();

function abrir(familia: Familia, nivel: 'basico' | 'avancado' = 'basico'): void {
  estado().novaFamilia(structuredClone(familia));
  despachar({ dialogo: null, vista: '3d', nivel, modo3d: 'selecionar', vaosMarcados: [], camadaAtiva: 'caixa', alvoSelecao: 'peca' });
  useCorpoSel.getState().selecionar(null);
}

function despachar(patch: Partial<FamiliaState>): void {
  estado().set(patch);
}

const textoDe = (el: React.ReactElement): string => renderToStaticMarkup(el);

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
});

describe('F5/D18 — painéis no Básico', () => {
  it('Ligações, Detalhes, Símbolos 2D e Planos de referência somem no Básico de todo móvel e voltam no Avançado', () => {
    for (const tipo of ['armario', 'puff', 'sofa', 'cadeira'] as const) {
      abrir(pontoDePartida(tipo), 'basico');
      const basico = textoDe(createElement(NavegadorFamilia));
      for (const painel of ['Ligações', 'Detalhes', 'Símbolos 2D', 'Planos de referência e cadeado']) {
        expect(basico, `${tipo}/${painel}`).not.toContain(painel);
      }
      despachar({ nivel: 'avancado' });
      const avancado = textoDe(createElement(NavegadorFamilia));
      for (const painel of ['Ligações', 'Detalhes', 'Símbolos 2D', 'Planos de referência e cadeado']) {
        expect(avancado, `${tipo}/${painel}`).toContain(painel);
      }
    }
  });

  it('família de disciplina marcada (MEP) mantém os painéis no Básico', () => {
    abrir(BIBLIOTECA_MEP[0]!, 'basico');
    const html = textoDe(createElement(NavegadorFamilia));
    expect(html).toContain('Ligações');
    expect(html).toContain('Símbolos 2D');
  });

  it('o seletor Disciplina da família fica oculto no Básico e aparece no Avançado', () => {
    for (const tipo of ['armario', 'puff', 'sofa'] as const) {
      abrir(pontoDePartida(tipo), 'basico');
      expect(textoDe(createElement(FamiliaDisciplina)), tipo).not.toContain('Disciplina da família');
      despachar({ nivel: 'avancado' });
      expect(textoDe(createElement(FamiliaDisciplina)), tipo).toContain('Disciplina da família');
    }
  });

  it('o grupo Formas (Extrusão, Revolução, Malha, Estofado, Deformar...) fica oculto no Básico em todas as abas de marcenaria e nos demais móveis', () => {
    abrir(pontoDePartida('armario'), 'basico');
    for (const camada of ['caixa', 'interior', 'fachada', 'acabamento', 'montagem'] as const) {
      despachar({ camadaAtiva: camada, nivel: 'basico' });
      const html = textoDe(createElement(FamiliaFaixa));
      expect(html, camada).not.toContain('fam-ferrs-grupo');
      expect(html, camada).not.toContain('aria-label="Extrusão"');
    }
    despachar({ camadaAtiva: 'interior', nivel: 'avancado' });
    expect(textoDe(createElement(FamiliaFaixa))).toContain('fam-ferrs-grupo');

    for (const tipo of ['sofa', 'mesa'] as const) {
      abrir(pontoDePartida(tipo), 'basico');
      despachar({ camadaAtiva: 'acabamento', nivel: 'basico' });
      expect(textoDe(createElement(FamiliaFaixa)), tipo).not.toContain('fam-ferrs-grupo');
      despachar({ nivel: 'avancado' });
      expect(textoDe(createElement(FamiliaFaixa)), tipo).toContain('fam-ferrs-grupo');
    }

    // A aba Formas (modelo 3D importado) continua com o grupo mesmo no Básico.
    abrir(pontoDePartida('importado'), 'basico');
    expect(textoDe(createElement(FamiliaFaixa))).toContain('fam-ferrs-grupo');
  });

  it('Deformadores (Deformar) não aparecem sobre a peça no Básico e voltam no Avançado', () => {
    for (const familia of [structuredClone(FAMILIA_ARMARIO), pontoDePartida('cadeira')]) {
      abrir(familia, 'basico');
      const peca = estado().familia().pecas[0]!.id;
      estado().selecionarPeca(peca);
      const basico = textoDe(createElement(PropriedadesFamilia));
      expect(basico).not.toContain('Deformadores');
      expect(basico).not.toContain('Deformar');
      despachar({ nivel: 'avancado' });
      const avancado = textoDe(createElement(PropriedadesFamilia));
      expect(avancado).toContain('Deformadores');
      expect(avancado).toContain('Deformar');
    }
  });

  it('os ícones da barra têm rótulo visível (ferramentas, histórico, conferência e Formas)', () => {
    abrir(pontoDePartida('armario'), 'basico');
    despachar({ camadaAtiva: 'interior', nivel: 'basico' });
    const basico = textoDe(createElement(FamiliaFaixa));
    for (const rotulo of ['Selecionar', 'Prateleira', 'Divisória', 'Gavetas', 'Desfazer', 'Refazer', 'Conferência']) {
      expect(basico, rotulo).toContain(`>${rotulo}<`);
    }
    despachar({ camadaAtiva: 'interior', nivel: 'avancado' });
    const avancado = textoDe(createElement(FamiliaFaixa));
    for (const rotulo of ['Extrusão', 'Revolução', 'Varredura', 'Transição', 'Malha editável', 'Estofado', 'Deformar', 'Repetir/espelhar']) {
      expect(avancado, rotulo).toContain(`>${rotulo}<`);
    }
  });

  it('cenário grande: esconder os painéis no Básico não recalcula o móvel nem pesa ao alternar o nível', () => {
    const grande = structuredClone(FAMILIA_ARMARIO);
    const base = grande.pecas;
    grande.pecas = Array.from({ length: 300 }, (_, i) => ({ ...structuredClone(base[i % base.length]!), id: `peca_${i}` }));
    abrir(grande, 'basico');
    const resolucaoAntes = resolucaoCorrente();
    const inicio = performance.now();
    const html = textoDe(createElement(NavegadorFamilia));
    const fim = performance.now();
    expect(html).not.toContain('Ligações');
    expect(resolucaoCorrente()).toBe(resolucaoAntes);
    expect(fim - inicio).toBeLessThan(2000);
  });
});
