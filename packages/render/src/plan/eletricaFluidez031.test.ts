import { familiaDaBiblioteca, BIBLIOTECA_MEP, createEmptyProject, makeLevel, ProjectStore, type EtiquetasMep } from '@hestia/model';
import { DEFAULT_DISJOIN, createTool, clipboardFrom, setPasteClip, pasteAlignedCommand, pasteAlignedToLevelsCommand, type PointerInfo, type Tool, type ToolEnv, type ToolId, type ToolOptions } from '@hestia/tools';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { estatisticasEtiquetasCircuito, zerarEstatisticasEtiquetasCircuito } from './planCircuitos.ts';
import { estatisticasTuboPlanta, zerarEstatisticasTuboPlanta } from './planTubo.ts';
import { LIGHT } from './types.ts';
import type { Component, Project } from '@hestia/model';

const TOMADA = 'fam_tomada_2p_t';
const TUBO = 'fam_eletrica_tubo_corte';

function grande(): Project {
  const p = createEmptyProject('fluidez-eletrica-031');
  p.componentFamilies = {};
  for (const id of [TOMADA, TUBO]) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    p.componentFamilies![id] = structuredClone(f);
  }
  for (let i = 0; i < 500; i++) {
    p.elements[`t${i}`] = {
      id: `t${i}`, kind: 'component', familyId: TOMADA, typeId: null, levelId: 'lv_0', order: i + 1,
      x: 1 + (i % 20) * 1.5, y: 1 + Math.floor(i / 20) * 1.5, z: 0, rotation: 0, mirrored: false, mark: `t${i}`,
      values: { hInst: 400 },
    } as Component;
  }
  for (let i = 0; i < 40; i++) {
    p.elements[`tu${i}`] = {
      id: `tu${i}`, kind: 'component', familyId: TUBO, typeId: null, levelId: 'lv_0', order: 501 + i,
      x: 2 + i * 0.3, y: 20, z: 0.3, rotation: 0, mirrored: false, mark: `tu${i}`,
      values: { L: 500, DN: 20 },
    } as Component;
  }
  p.circuitosEletricos = {
    c1: {
      id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f',
      pontos: Array.from({ length: 500 }, (_, i) => ({ componenteId: `t${i}`, potenciaVA: 100 })),
    },
  };
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  return p;
}

const ETQ: EtiquetasMep = { circuito: true, tuboDn: true, letraComando: false, potencia: false, altura: false, tuboCota: false, tuboDeclividade: false, tuboSistema: false, conexao: false, quadro: false, conexaoFaltante: false };

function ambienteDasFerramentas(store: ProjectStore): { env: ToolEnv; options: ToolOptions } {
  let selection: string[] = [];
  const options: ToolOptions = {
    wallTypeId: 'wt_alv14', locationLine: 'wallCenter', wallHeight: 2.8, chain: true, wallShape: 'line',
    doorTypeId: 'ot_p80', windowTypeId: 'ot_j120', orthoLock: false, arrayCount: 3, offsetDistance: 1,
    rotateCopy: false, mirrorCopy: false, offsetCopy: true,
    moveDisjoin: DEFAULT_DISJOIN.move, rotateDisjoin: DEFAULT_DISJOIN.rotate, mirrorDisjoin: DEFAULT_DISJOIN.mirror,
    floorTypeId: 'ft_ceram', floorOffset: 0, slabTypeId: 'ls_mac12', slabOffset: 0, slabSlopePercent: 2,
    ceilingTypeId: 'ct_gesso', ceilingOffset: 2.6,
  };
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => 'lv_0',
    selection: () => selection,
    setSelection: (ids) => { selection = [...ids]; },
    exec: (c) => store.exec(c),
    transaction: (l, fn, session) => store.transaction(l, fn, session),
    metersPerPixel: () => 0.01,
    areaPlanId: () => null,
    gridStep: () => 0.1,
    say: () => {}, alert: () => {}, done: () => {},
    options: () => options,
    setOptions: (patch) => Object.assign(options, patch),
  };
  return { env, options };
}

const PT = (x: number, y: number): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false });
function ferramenta(id: ToolId, env: ToolEnv): Tool { const t = createTool(id, env); t.start(); return t; }
function clique(t: Tool, x: number, y: number): void { t.move(PT(x, y)); t.click(PT(x, y)); }

describe('fluidez 031: planta elétrica com 500 pontos e eletrodutos', () => {
  it('mover, inserir e todas as ferramentas do Modificar não recalculam os outros, com teto de tempo folgado', () => {
    const store = new ProjectStore(grande());
    const { env, options } = ambienteDasFerramentas(store);
    const desenhar = (levelId = 'lv_0') => componentsPlanOps(store.project, levelId, LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas: ETQ, escala: 50 });
    zerarEstatisticasEtiquetasCircuito(); zerarEstatisticasTuboPlanta();
    const tFrio = performance.now();
    const frio = desenhar();
    const msFrio = performance.now() - tFrio;
    expect(frio.labels.filter((l) => l.text === 'C1')).toHaveLength(500);
    // Os 40 trechos são descidas no mesmo pavimento: sem rótulo de prumada e sem "DN 20" (o predominante, dito na legenda).
    expect(frio.labels.filter((l) => l.text.includes('DN 20'))).toHaveLength(0);
    expect(estatisticasEtiquetasCircuito()).toEqual({ calculos: 500, acertos: 0 });
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 40, acertos: 0 });

    const medir = (nome: string, fn: () => void, esperado: { circuito: number; tubo: number }): void => {
      zerarEstatisticasEtiquetasCircuito(); zerarEstatisticasTuboPlanta();
      const t0 = performance.now();
      fn();
      const ops = desenhar();
      const ms = performance.now() - t0;
      expect(ops.labels.length, nome).toBeGreaterThan(0);
      expect(estatisticasEtiquetasCircuito().calculos, `${nome}: circuito`).toBe(esperado.circuito);
      expect(estatisticasTuboPlanta().calculos, `${nome}: tubo`).toBe(esperado.tubo);
      expect(ms, `${nome}: teto de tempo`).toBeLessThan(2000);
    };

    // Mover um ponto: só o ponto movido recalcula; os outros 499 e os 40 tubos ficam em cache.
    env.setSelection(['t0']);
    medir('mover', () => { const t = ferramenta('move', env); clique(t, 1, 1); clique(t, 1.5, 1.5); }, { circuito: 1, tubo: 0 });
    expect((store.project.elements.t0 as Component).x).toBeCloseTo(1.5, 6);
    store.undo(); desenhar();

    // Inserir um ponto novo (fora de circuito) não recalcula os 500 nem os tubos.
    medir('inserir', () => {
      store.exec({ type: 'addComponent', component: { id: 'tNovo', kind: 'component', familyId: TOMADA, typeId: null, levelId: 'lv_0', order: 1000, x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'tNovo', values: { hInst: 400 } } as Component });
    }, { circuito: 0, tubo: 0 });
    store.undo(); desenhar();

    // Todas as ferramentas do Modificar sobre os elementos novos (500 pontos).
    env.setSelection(['t0']);
    medir('copiar', () => { const t = ferramenta('copy', env); clique(t, 1, 1); clique(t, 3, 1); }, { circuito: 0, tubo: 0 });
    store.undo(); desenhar();
    env.setSelection(['t0']);
    medir('girar', () => { const t = ferramenta('rotate', env); clique(t, 0, 0); clique(t, 1, 0); expect(t.type?.('90')).toBe(true); }, { circuito: 1, tubo: 0 });
    store.undo(); desenhar();
    env.setSelection(['t0']);
    medir('espelhar', () => { const t = ferramenta('mirror', env); clique(t, 0, 0); clique(t, 0, 1); }, { circuito: 1, tubo: 0 });
    store.undo(); desenhar();
    env.setSelection(['t0']); options.arrayKind = 'linear'; options.arrayCount = 3;
    medir('matriz', () => { const t = ferramenta('array', env); clique(t, 1, 1); clique(t, 3, 1); }, { circuito: 0, tubo: 0 });
    store.undo(); desenhar();
    const clip = clipboardFrom(store.project, ['t0'])!;
    setPasteClip(clip);
    medir('colar', () => { const t = ferramenta('paste', env); t.move(PT(80, 80)); t.click(PT(80, 80)); }, { circuito: 0, tubo: 0 });
    store.undo(); desenhar();
    medir('colar em níveis', () => { const multi = pasteAlignedToLevelsCommand(store.project, clip, ['lv_1'])!; store.exec(multi.command); }, { circuito: 0, tubo: 0 });
    store.undo(); desenhar();
    medir('colar alinhado', () => { const al = pasteAlignedCommand(store.project, clip, 'lv_0')!; store.exec(al.command); }, { circuito: 0, tubo: 0 });
    store.undo(); desenhar();
    medir('apagar', () => { store.exec({ type: 'deleteElements', ids: ['t1'] }); }, { circuito: 0, tubo: 0 });
    store.undo(); desenhar();

    // Ativar/desativar ferramentas não desenha nem recalcula.
    env.setSelection(['t0']);
    zerarEstatisticasEtiquetasCircuito(); zerarEstatisticasTuboPlanta();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array'] as const) { const t = ferramenta(id, env); t.cancel?.(); }
    expect(estatisticasEtiquetasCircuito().calculos).toBe(0);
    expect(estatisticasTuboPlanta().calculos).toBe(0);

    // Desfazer e refazer um movimento: só o elemento alterado recalcula.
    env.setSelection(['t0']);
    const mover = ferramenta('move', env); clique(mover, 1, 1); clique(mover, 1.4, 1.4); desenhar();
    medir('desfazer', () => store.undo(), { circuito: 1, tubo: 0 });
    medir('refazer', () => store.redo(), { circuito: 1, tubo: 0 });
    setPasteClip(null);
    console.log(`[fluidez 031] 500 pontos + 40 tubos: frio ${msFrio.toFixed(1)} ms`);
    expect(msFrio).toBeLessThan(6000);
  }, 60_000);
});
