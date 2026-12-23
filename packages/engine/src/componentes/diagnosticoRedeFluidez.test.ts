import { describe, expect, it } from 'vitest';
import { createEmptyProject, FAMILIA_ARMARIO, ProjectStore, type Component, type Element, type Familia, type Project } from '@hestia/model';
import { diagnosticarRede, estatisticasDiagnosticoRede, reiniciarEstatisticasDiagnosticoRede } from './diagnosticoRede.ts';

const TOTAL = 4000;

function familia(id: string): Familia {
  return {
    ...structuredClone(FAMILIA_ARMARIO),
    id,
    nome: id,
    pecas: [],
    ferragens: [],
    conectores: [],
    planos: [],
    escolhas: [],
    tipos: [],
    tipoPadrao: undefined,
    corpos: [],
    parametros: [],
    ligacoes: [
      { id: 'ini', nome: 'ini', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'entrada' },
      { id: 'fim', nome: 'fim', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['1000', '0', '0'], direcao: ['1', '0', '0'], fluxo: 'saida' },
    ],
  };
}

/** Projeto grande de rede: 4.000 componentes; `a` e `b` são um par conectado, o resto fica solto. */
function projetoGrande(): ProjectStore {
  const base = createEmptyProject('Rede grande');
  const el: Record<string, Component> = {};
  const componente = (id: string, i: number, extra: Partial<Component> = {}): Component => ({
    id, kind: 'component', familyId: 't', typeId: null, levelId: 'lv_0', order: i, x: i * 2, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', ...extra,
  });
  for (let i = 0; i < TOTAL; i++) {
    const id = i === 0 ? 'a' : i === 1 ? 'b' : `c${i}`;
    const extra: Partial<Component> = i === 0
      ? { ligacoes: { fim: { componenteId: 'b', ligacaoId: 'ini' } } }
      : i === 1
        ? { ligacoes: { ini: { componenteId: 'a', ligacaoId: 'fim' } } }
        : {};
    el[id] = componente(id, i, extra);
  }
  return new ProjectStore({ ...base, componentFamilies: { t: familia('t') }, elements: el });
}

function copiaComComponentesNovos(p: Project): Project {
  const elements: Record<string, Element> = {};
  for (const [id, e] of Object.entries(p.elements)) elements[id] = { ...e };
  return { ...p, elements };
}

describe('fluidez do diagnóstico de rede em projeto grande (4.000 componentes)', () => {
  it('cache por componente: selecionar/reabrir não recalcula; mover ou inserir recalcula só o afetado (e o vizinho conectado)', () => {
    const store = projetoGrande();
    const cache = new Map<Project, ReturnType<typeof diagnosticarRede>>();
    const p0 = store.project;
    reiniciarEstatisticasDiagnosticoRede();
    const t0 = performance.now();
    const d0 = diagnosticarRede(p0);
    const msInicial = performance.now() - t0;
    cache.set(p0, d0);
    expect(d0.length).toBeGreaterThan(0);
    expect(estatisticasDiagnosticoRede().projetos).toBe(1);
    expect(estatisticasDiagnosticoRede().componentes).toBe(TOTAL);
    expect(diagnosticarRede(p0)).toBe(d0);
    expect(estatisticasDiagnosticoRede()).toEqual({ projetos: 1, componentes: TOTAL });
    expect(d0).toEqual(diagnosticarRede(copiaComComponentesNovos(p0)));

    // Mover um componente solto: só ele recalcula; os outros 3.999 aproveitam o cache.
    reiniciarEstatisticasDiagnosticoRede();
    store.exec({ type: 'updateComponent', id: 'c100', patch: { x: 999 } });
    const t1 = performance.now();
    const d1 = diagnosticarRede(store.project);
    const msEdicao = performance.now() - t1;
    expect(estatisticasDiagnosticoRede()).toEqual({ projetos: 1, componentes: 1 });
    expect(d1).toEqual(diagnosticarRede(copiaComComponentesNovos(store.project)));

    // Mover `a` do par conectado: recalcula `a` e o vizinho `b` (a ligação aponta para a ref de `a`), não os outros.
    reiniciarEstatisticasDiagnosticoRede();
    store.exec({ type: 'updateComponent', id: 'a', patch: { x: 50 } });
    diagnosticarRede(store.project);
    expect(estatisticasDiagnosticoRede()).toEqual({ projetos: 1, componentes: 2 });

    // Inserir um componente novo: só ele é diagnosticado.
    reiniciarEstatisticasDiagnosticoRede();
    store.exec({
      type: 'addComponent',
      component: { id: 'novo', kind: 'component', familyId: 't', typeId: null, levelId: 'lv_0', x: 500, y: 0, z: 0, rotation: 0, mirrored: false, mark: '' },
    });
    const d2 = diagnosticarRede(store.project);
    expect(estatisticasDiagnosticoRede()).toEqual({ projetos: 1, componentes: 1 });
    expect(d2).toEqual(diagnosticarRede(copiaComComponentesNovos(store.project)));

    // Selecionar/reabrir sem mudar o projeto não recalcula nada.
    const pFinal = store.project;
    reiniciarEstatisticasDiagnosticoRede();
    expect(diagnosticarRede(pFinal)).toBe(d2);
    expect(estatisticasDiagnosticoRede()).toEqual({ projetos: 0, componentes: 0 });

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] diagnóstico de rede 4.000 componentes: inicial ${msInicial.toFixed(1)} ms, editar 1 componente ${msEdicao.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(4000);
    expect(msEdicao).toBeLessThan(1500);
    expect(cache.get(p0)).toBe(d0);
  }, 30000);
});
