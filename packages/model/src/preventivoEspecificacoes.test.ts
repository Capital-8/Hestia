import { describe, expect, it } from 'vitest';
import {
  CAMPOS_ESPECIFICACAO,
  EQUIPAMENTOS_ESPECIFICACAO,
  ProjectStore,
  coberturaPreventivaDaVista,
  createEmptyProject,
  equipamentosUsadosNoProjeto,
  especificacaoDoEquipamento,
  makeLevel,
  makePlanView,
  notasGeraisPadraoPreventivo,
  notasGeraisPreventivo,
  rotuloCampoEspecificacao,
  rotuloEquipamentoPreventivo,
  tituloNotasGeraisPreventivo,
  tituloQuadroEspecificacao,
  valorPadraoEspecificacao,
  type Component,
  type Familia,
  type Lang,
  type Project,
} from './index.ts';

/* 0.3.0: especificações e notas gerais do preventivo, comandos e cobertura por vista. */

const IDIOMAS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
const familia = (id: string, extra: Partial<Familia> = {}): Familia => ({ id, nome: id, categoria: 'equipamento', parametros: [], planos: [], pecas: [], aninhados: [], ferragens: [], conectores: [], tipos: [], ...extra } as unknown as Familia);
const comp = (id: string, familyId: string): Component => ({ id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: '', });

function projeto(): Project {
  const p = createEmptyProject('prev');
  p.componentFamilies = {
    fam_inc_central_alarme: familia('fam_inc_central_alarme'),
    fam_inc_avisador_sonoro: familia('fam_inc_avisador_sonoro'),
    fam_inc_acionador_manual: familia('fam_inc_acionador_manual'),
    fam_inc_detector_fumaca: familia('fam_inc_detector_fumaca'),
    fam_inc_detector_temperatura: familia('fam_inc_detector_temperatura'),
    fam_luz_teste: familia('fam_luz_teste', { categoria: 'luminaria' }),
  };
  p.elements = {
    c: { ...comp('c', 'fam_inc_central_alarme'), order: 1 },
    s: { ...comp('s', 'fam_inc_avisador_sonoro'), order: 2 },
    a: { ...comp('a', 'fam_inc_acionador_manual'), order: 3 },
    d: { ...comp('d', 'fam_inc_detector_temperatura'), order: 4 },
    l: { ...comp('l', 'fam_luz_teste'), order: 5 },
  };
  p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'alarme', tensao: 24, cor: '#d9480f', pontos: [] } };
  return p;
}

describe('textos padrão próprios nos sete idiomas', () => {
  it('cada idioma tem rótulos, títulos, valores padrão e notas gerais preenchidos', () => {
    for (const lang of IDIOMAS) {
      expect(rotuloEquipamentoPreventivo('central', lang).trim()).not.toBe('');
      expect(rotuloCampoEspecificacao('grauProtecao', lang).trim()).not.toBe('');
      expect(tituloQuadroEspecificacao('central', lang)).toContain(rotuloEquipamentoPreventivo('central', lang));
      expect(tituloNotasGeraisPreventivo(lang).trim()).not.toBe('');
      expect(valorPadraoEspecificacao('central', 'modelo', lang)).toContain('(');
      expect(notasGeraisPadraoPreventivo(lang).length).toBeGreaterThanOrEqual(3);
      expect(notasGeraisPadraoPreventivo(lang).every((x) => x.trim() !== '')).toBe(true);
    }
    // Os textos são próprios de cada idioma (não repetem o inglês nos demais).
    for (const lang of ['es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(tituloQuadroEspecificacao('central', lang)).not.toBe(tituloQuadroEspecificacao('central', 'en'));
      expect(tituloNotasGeraisPreventivo(lang)).not.toBe(tituloNotasGeraisPreventivo('en'));
      expect(notasGeraisPadraoPreventivo(lang)).not.toEqual(notasGeraisPadraoPreventivo('en'));
    }
    expect(EQUIPAMENTOS_ESPECIFICACAO).toEqual(['central', 'sirene', 'acionador', 'detector', 'cabo', 'luminaria']);
    expect(CAMPOS_ESPECIFICACAO).toEqual(['modelo', 'tensao', 'autonomia', 'grauProtecao']);
  });
});

describe('equipamentos usados no projeto', () => {
  it('lista na ordem fixa só os equipamentos usados (central, sirene, acionador, detector, cabo e luminária)', () => {
    const p = projeto();
    expect(equipamentosUsadosNoProjeto(p)).toEqual(['central', 'sirene', 'acionador', 'detector', 'cabo', 'luminaria']);
    expect(equipamentosUsadosNoProjeto(createEmptyProject())).toEqual([]);
  });

  it('circuito de iluminação comum não cria o quadro de cabo; detector de fumaça conta como detector', () => {
    const p = projeto();
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, cor: '#d9480f', pontos: [] } };
    p.elements = { d: { ...comp('d', 'fam_inc_detector_fumaca'), order: 1 } };
    expect(equipamentosUsadosNoProjeto(p)).toEqual(['detector']);
  });
});

describe('edição e padrões', () => {
  it('campo editado sobrepõe o padrão só no campo alterado; restaurar volta ao padrão', () => {
    const store = new ProjectStore(projeto());
    const antes = especificacaoDoEquipamento(store.project, 'central', 'pt');
    expect(antes.modelo).toContain('Central modular');
    store.exec({ type: 'setPreventivoEspecificacao', equipamento: 'central', campo: 'modelo', valor: 'Central do projeto' });
    const depois = especificacaoDoEquipamento(store.project, 'central', 'pt');
    expect(depois.modelo).toBe('Central do projeto');
    expect(depois.tensao).toBe(antes.tensao);
    store.undo();
    expect(especificacaoDoEquipamento(store.project, 'central', 'pt').modelo).toBe(antes.modelo);
  });

  it('notas gerais editadas: alterar, acrescentar, remover e restaurar; lista vazia é respeitada', () => {
    const store = new ProjectStore(projeto());
    const padrao = notasGeraisPreventivo(store.project, 'pt');
    store.exec({ type: 'setPreventivoNotasGerais', linhas: ['Nota 1', 'Nota 2'] });
    expect(notasGeraisPreventivo(store.project, 'pt')).toEqual(['Nota 1', 'Nota 2']);
    store.exec({ type: 'setPreventivoNotasGerais', linhas: [] });
    expect(notasGeraisPreventivo(store.project, 'pt')).toEqual([]);
    store.exec({ type: 'setPreventivoNotasGerais', linhas: undefined });
    expect(notasGeraisPreventivo(store.project, 'pt')).toEqual(padrao);
    expect('preventivoNotasGerais' in store.project).toBe(false);
  });

  it('comandos recusam equipamento/campo/valor inválidos sem alterar o projeto', () => {
    const store = new ProjectStore(projeto());
    expect(() => store.exec({ type: 'setPreventivoEspecificacao', equipamento: 'porta' as never, campo: 'modelo', valor: 'x' })).toThrow();
    expect(() => store.exec({ type: 'setPreventivoEspecificacao', equipamento: 'central', campo: 'cor' as never, valor: 'x' })).toThrow();
    expect(() => store.exec({ type: 'setPreventivoEspecificacao', equipamento: 'central', campo: 'modelo', valor: 1 as never })).toThrow();
    expect(store.project.preventivoEspecificacoes).toBeUndefined();
  });
});

describe('cobertura do preventivo por vista', () => {
  it('comando grava na planta adicional ou na padrão do nível, normaliza e apaga ao desligar', () => {
    const base = projeto();
    base.planViews = [makePlanView({ id: 'pv_prev', levelId: 'lv_0', name: 'Preventivo', discipline: 'preventivo' })];
    const store = new ProjectStore(base);
    store.exec({ type: 'setCoberturaPreventivaVista', alvo: { tipo: 'planta', id: 'pv_prev' }, cobertura: { extintores: true, detectores: false, hidrantes: true } });
    expect(coberturaPreventivaDaVista(store.project, 'lv_0', 'pv_prev')).toEqual({ extintores: true, hidrantes: true });
    expect(coberturaPreventivaDaVista(store.project, 'lv_0')).toEqual({});
    store.exec({ type: 'setCoberturaPreventivaVista', alvo: { tipo: 'nivel', id: 'lv_0' }, cobertura: { detectores: true } });
    expect(coberturaPreventivaDaVista(store.project, 'lv_0')).toEqual({ detectores: true });
    store.exec({ type: 'setCoberturaPreventivaVista', alvo: { tipo: 'planta', id: 'pv_prev' }, cobertura: undefined });
    expect('coberturaPreventiva' in (store.project.planViews ?? [])[0]!).toBe(false);
    expect(coberturaPreventivaDaVista(store.project, 'lv_0')).toEqual({ detectores: true });
  });

  it('alvo inexistente lança e não altera o projeto', () => {
    const store = new ProjectStore(projeto());
    expect(() => store.exec({ type: 'setCoberturaPreventivaVista', alvo: { tipo: 'nivel', id: 'lv_9' }, cobertura: { extintores: true } })).toThrow();
    expect(() => store.exec({ type: 'setCoberturaPreventivaVista', alvo: { tipo: 'planta', id: 'pv_9' }, cobertura: { extintores: true } })).toThrow();
    expect('coberturaPreventiva' in store.project.levels[0]!).toBe(false);
    expect(store.project.planViews).toBeUndefined();
  });

  it('nível novo sem campo e planta de outro nível não contaminam a leitura', () => {
    const p = projeto();
    p.levels = p.levels.map((l) => (l.id === 'lv_0' ? { ...l, coberturaPreventiva: { hidrantes: true } } : l));
    p.levels.push(makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 }));
    p.planViews = [makePlanView({ id: 'pv_1', levelId: 'lv_1', name: 'Outra', discipline: 'preventivo', coberturaPreventiva: { extintores: true } })];
    expect(coberturaPreventivaDaVista(p, 'lv_0')).toEqual({ hidrantes: true });
    expect(coberturaPreventivaDaVista(p, 'lv_0', 'pv_1')).toEqual({ hidrantes: true });
  });
});
