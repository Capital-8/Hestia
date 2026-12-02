import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// `useProject` usa useSyncExternalStore (sem obtentor no servidor): a renderização estática lê o projeto direto do store.
vi.mock('../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.store.project, useProjectVersion: () => 0 };
});

import { diagnosticarRede, type Diagnostico } from '@hestia/engine';
import { createEmptyProject, FAMILIA_ARMARIO, familiaDaBiblioteca, ProjectStore, type Component, type Familia, type Project } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { DE_CORRECAO, EN_CORRECAO, ES_CORRECAO, FR_CORRECAO, IT_CORRECAO, PL_CORRECAO, PT_CORRECAO } from '../editor/i18n/areas/redeCorrecao.ts';
import { RedeDiagnostico } from './RedeDiagnostico.tsx';
import { acaoDoItem, corrigirTudo, corrigirUm, itensDaRede } from './redeCorrecao.ts';

/* Correção guiada no painel Verificar rede (ficha F10): lista com plano, 'Corrigir', 'Corrigir tudo que for seguro' e a marcação do painel. */

const t = (chave: string, p?: Record<string, string | number>): string => (PT_CORRECAO as Record<string, string>)[chave]?.replace(/\{(\w+)\}/g, (_, n: string) => String(p?.[n] ?? '')) ?? chave;

const familia = (id: string): Familia => ({
  ...structuredClone(FAMILIA_ARMARIO), id, nome: id, pecas: [], ferragens: [], conectores: [], planos: [], escolhas: [], tipos: [], tipoPadrao: undefined, corpos: [], parametros: [],
  ligacoes: [
    { id: 'ini', nome: 'ini', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'entrada' },
    { id: 'fim', nome: 'fim', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['1000', '0', '0'], direcao: ['1', '0', '0'], fluxo: 'saida' },
  ],
});
const inst = (id: string, x: number, familyId: string, ligacoes?: Component['ligacoes']): Component => ({ id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', ligacoes });

/** Duas peças afastadas 50 mm; mais, se `extra`, outro par afastado 30 mm mais adiante (y diferente não existe: usa x). */
function projeto(extra = false): Project {
  const els: Component[] = [inst('a', 0, 't', { fim: { componenteId: 'b', ligacaoId: 'ini' } }), inst('b', 1.05, 't', { ini: { componenteId: 'a', ligacaoId: 'fim' } })];
  if (extra) els.push(inst('c', 5, 't', { fim: { componenteId: 'd', ligacaoId: 'ini' } }), inst('d', 6.03, 't', { ini: { componenteId: 'c', ligacaoId: 'fim' } }));
  return { ...createEmptyProject('t'), componentFamilies: { t: familia('t') }, elements: Object.fromEntries(els.map((c) => [c.id, c])) };
}
const loja = (extra = false): ProjectStore => new ProjectStore(projeto(extra));
const afastadas = (p: Project): Diagnostico[] => diagnosticarRede(p).filter((d) => d.codigo === 'conexao_afastada');

describe('itens da lista e botões', () => {
  it('aviso com plano mostra Corrigir; sem plano nem origem, nenhum botão', () => {
    const itens = itensDaRede(projeto(), (d) => d.codigo);
    const af = itens.find((i) => i.d.codigo === 'conexao_afastada');
    expect(af && acaoDoItem(af.correcao)).toBe('corrigir');
    const aberta = itens.find((i) => i.d.codigo === 'ligacao_aberta');
    expect(aberta && acaoDoItem(aberta.correcao)).toBeNull();
  });

  it('eletroduto sem correção automática mas com porta livre: o botão vira Traçar eletroduto daqui', () => {
    expect(acaoDoItem({ ok: false, motivo: 'x', tracar: { componentId: 'q', ligacaoId: 'a' } })).toBe('tracar');
    expect(acaoDoItem({ ok: false, motivo: 'x' })).toBeNull();
  });
});

describe('Corrigir (um aviso)', () => {
  it('corrige, relata a descrição e deixa UM passo de desfazer', () => {
    const s = loja();
    const antes = s.project;
    const msg = corrigirUm(s, afastadas(s.project)[0]!, t as never);
    expect(msg).toMatch(/^Corrigido: Mover .* 50 mm/);
    expect(afastadas(s.project)).toEqual([]);
    s.undo();
    expect(s.project).toEqual(antes);
  });

  it('sem correção segura: mostra o motivo e não grava nada', () => {
    const s = loja();
    const v = s.version;
    const msg = corrigirUm(s, { codigo: 'ponto_potencia_zero', elementId: 'a', circuitoId: 'c' }, t as never);
    expect(msg).toMatch(/^Não corrigido: .*decisão do usuário/);
    expect(s.version).toBe(v);
  });
});

describe('Corrigir tudo que for seguro', () => {
  it('converge, relata N corrigidos e M sem correção, e não aumenta os avisos', () => {
    const s = loja(true);
    const antes = diagnosticarRede(s.project).length;
    const msg = corrigirTudo(s, t as never);
    expect(afastadas(s.project)).toEqual([]);
    expect(diagnosticarRede(s.project).length).toBeLessThanOrEqual(antes);
    expect(msg).toBe(`2 corrigido(s), ${diagnosticarRede(s.project).length} sem correção automática`);
  });

  it('um passo de desfazer por correção', () => {
    const s = loja(true);
    corrigirTudo(s, t as never);
    s.undo();
    expect(afastadas(s.project)).toHaveLength(1);
    s.undo();
    expect(afastadas(s.project)).toHaveLength(2);
  });

  it('rede sem nada corrigível: 0 corrigidos e nada gravado', () => {
    const s = new ProjectStore({ ...createEmptyProject('t'), componentFamilies: { t: familia('t') }, elements: { a: inst('a', 0, 't') } });
    const v = s.version;
    expect(corrigirTudo(s, t as never)).toBe(`0 corrigido(s), ${diagnosticarRede(s.project).length} sem correção automática`);
    expect(s.version).toBe(v);
  });

  it('o tampão não entra no Corrigir tudo (decisão do usuário)', () => {
    const fam = structuredClone(familiaDaBiblioteca('fam_krona_soldavel_tubo_corte')!);
    const tampao = structuredClone(familiaDaBiblioteca('fam_krona_soldavel_tampao')!);
    const tubo: Component = { id: 't0', kind: 'component', familyId: fam.id, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0.5, rotation: 0, inclinacao: [Math.PI / 2, 0], mirrored: false, mark: '', values: { L: 1000, DN: 25 } };
    const s = new ProjectStore({ ...createEmptyProject('t'), componentFamilies: { [fam.id]: fam, [tampao.id]: tampao }, elements: { t0: tubo } });
    const itens = itensDaRede(s.project, (d) => d.codigo);
    expect(itens.filter((i) => i.d.codigo === 'ligacao_aberta').every((i) => i.correcao.ok && !i.correcao.plano.automatico)).toBe(true);
    expect(corrigirTudo(s, t as never)).toMatch(/^0 corrigido/);
  });
});

describe('painel', () => {
  it('marcação: botão Corrigir no aviso com plano, Corrigir tudo no topo, Ir para sempre', () => {
    editor.store.load(projeto());
    const html = renderToStaticMarkup(createElement(RedeDiagnostico));
    expect(html).toContain('rede-corrigir-tudo');
    expect(html).toContain('rede-corrigir"');
    expect(html).toContain('Corrigir tudo que for seguro');
    expect(html).toContain('Ir para');
  });
});

describe('textos nas sete línguas', () => {
  it('todas têm as mesmas chaves do português, sem texto vazio', () => {
    for (const d of [EN_CORRECAO, ES_CORRECAO, DE_CORRECAO, FR_CORRECAO, IT_CORRECAO, PL_CORRECAO]) {
      expect(Object.keys(d).sort()).toEqual(Object.keys(PT_CORRECAO).sort());
      expect(Object.values(d).every((v) => v.length > 2)).toBe(true);
    }
  });
});
