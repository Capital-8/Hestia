import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FAMILIA_ARMARIO,
  FAMILIA_GERADOR_CAMA,
  criarFamiliaCaixaria,
  definirMedidaFinal,
  familiaDaBiblioteca,
} from '@hestia/model';
import { resolverFamilia } from '@hestia/engine';
import { fitasDaPeca, pecaVisivel } from '@hestia/render';
import { useI18n } from '../../editor/i18n.ts';
import { erroDeMedidaVisivel } from './FamiliaMedidasFinais.tsx';
import { NavegadorFamilia } from './FamiliaPaineis.tsx';
import { lerRecentes, recentesSemRepetirTipo, registrarRecente, type RecenteCriador } from './criadorRecentes.ts';
import { useCorpoSel } from './familiaCorpo.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Conferência na tela 0.3.0 — correções D7–D10 no editor de móveis: recusa de medida que some ao trocar/editar, Canto em L
 * sem fita solta, Conferência/Recentes/detalhe Grosso e lista Básica da Cama sem termos técnicos e com contagem única.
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

class Memoria {
  readonly itens = new Map<string, string>();
  getItem(chave: string): string | null { return this.itens.get(chave) ?? null; }
  setItem(chave: string, valor: string): void { this.itens.set(chave, valor); }
  removeItem(chave: string): void { this.itens.delete(chave); }
}

describe('D7 — recusa de medida', () => {
  it('começa com maiúscula, some ao trocar de móvel/descartar/mudar o valor e aceita 50 mm', () => {
    const s = estado();
    s.novaFamilia(criarFamiliaCaixaria({ id: 'fam_d7_armario' }));
    const versaoAntes = estado().versao;
    const motivo = s.executar('Medidas finais', (f) => definirMedidaFinal(f, 'L', 5));
    expect(motivo).toBe('A medida precisa estar entre 50 e 10000 mm');
    expect(erroDeMedidaVisivel({ motivo: motivo!, familiaId: 'fam_d7_armario', versao: versaoAntes }, 'fam_d7_armario', estado().versao)).toBe(motivo);

    s.novaFamilia(criarFamiliaCaixaria({ id: 'fam_d7_cozinha' }));
    expect(estado().versao).not.toBe(versaoAntes);
    expect(erroDeMedidaVisivel({ motivo: motivo!, familiaId: 'fam_d7_armario', versao: versaoAntes }, 'fam_d7_cozinha', estado().versao)).toBeNull();

    const versaoCozinha = estado().versao;
    expect(s.executar('Medidas finais', (f) => definirMedidaFinal(f, 'L', 900))).toBeNull();
    expect(estado().versao).not.toBe(versaoCozinha);
    expect(erroDeMedidaVisivel({ motivo: motivo!, familiaId: 'fam_d7_cozinha', versao: versaoCozinha }, 'fam_d7_cozinha', estado().versao)).toBeNull();

    expect(definirMedidaFinal(structuredClone(FAMILIA_ARMARIO), 'L', 50)).toBeNull();
    expect(definirMedidaFinal(structuredClone(FAMILIA_ARMARIO), 'L', 5)).toBe('A medida precisa estar entre 50 e 10000 mm');
  });
});

describe('D8 — Canto em L sem haste solta no 3D', () => {
  it('o tampo em L não tem fita reta que ultrapasse o contorno', () => {
    const r = resolverFamilia(familiaDaBiblioteca('fam_canto_l')!, { tipoId: 'L90', biblioteca: familiaDaBiblioteca });
    const tampo = r.pecas.find((p) => p.id === 'tampo')!;
    expect(tampo.fita).toBeNull();
    expect(fitasDaPeca(tampo, {})).toEqual([]);
    expect(r.pecas.some((p) => p.id !== 'tampo' && p.fita !== null)).toBe(true);
  });
});

describe('D9 — Conferência, Recentes e detalhe Grosso', () => {
  it('a mensagem da Conferência quebra linha, os Recentes não repetem o tipo e o Grosso mantém topo e base', () => {
    const css = readFileSync(join(__dirname, 'familia.css'), 'utf8');
    const blocoItem = /\.fam-conf-item\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(blocoItem).toMatch(/white-space:\s*normal/);
    expect(css).toMatch(/\.fam-conf-item > span:not\(\.fam-conf-ponto\)\s*\{[^}]*min-width:\s*0[^}]*overflow-wrap:\s*anywhere/);

    const storage = new Memoria();
    const familia = (id: string): typeof FAMILIA_ARMARIO => ({ ...structuredClone(FAMILIA_ARMARIO), id, nome: `Móvel ${id}` });
    registrarRecente(storage, familia('a1'), 'armario', 10);
    registrarRecente(storage, familia('c1'), 'cadeira', 20);
    registrarRecente(storage, familia('a2'), 'armario', 30);
    const lista = lerRecentes(storage);
    expect(lista.map((r: RecenteCriador) => r.familia.id)).toEqual(['a2', 'c1', 'a1']);
    expect(recentesSemRepetirTipo(lista).map((r) => r.familia.id)).toEqual(['a2', 'c1']);

    const r = resolverFamilia(criarFamiliaCaixaria(), {});
    const topo = r.pecas.find((p) => p.id === 'cx_topo')!;
    const base = r.pecas.find((p) => p.id === 'cx_base')!;
    expect(pecaVisivel(topo, 'grosso', true)).toBe(true);
    expect(pecaVisivel(base, 'grosso', true)).toBe(true);
  });
});

describe('D10 — Cama no Básico', () => {
  it('esconde termos técnicos, usa a contagem resolvida e mostra o nome completo com dica', () => {
    estado().novaFamilia(structuredClone(FAMILIA_GERADOR_CAMA));
    estado().set({ dialogo: null, vista: '3d', nivel: 'basico', modo3d: 'selecionar', vaosMarcados: [], camadaAtiva: 'caixa', alvoSelecao: 'peca' });
    useCorpoSel.getState().selecionar(null);
    const basico = renderToStaticMarkup(createElement(NavegadorFamilia));
    expect(basico).toContain('Peças (6)');
    expect(basico).not.toContain('Peças (7)');
    for (const termo of ['Extrusão', 'Malha importada', 'Revolução', 'Aninhar módulo']) expect(basico).not.toContain(termo);
    expect(basico).toContain('title="Cabeceira de madeira"');
    expect(basico).toContain('>Cabeceira de madeira</span>');

    estado().set({ nivel: 'avancado' });
    const avancado = renderToStaticMarkup(createElement(NavegadorFamilia));
    for (const termo of ['Extrusão', 'Malha importada', 'Revolução']) expect(avancado).toContain(termo);
  });
});
