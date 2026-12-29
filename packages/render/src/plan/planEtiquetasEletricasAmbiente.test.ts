import { pointInPolygon } from '@hestia/geom';
import { comandosDoPlano, planejarPontoNaParede, resolveRooms } from '@hestia/engine';
import {
  DEFAULT_DISJOIN,
  clipboardFrom,
  createTool,
  pasteAlignedCommand,
  pasteAlignedToLevelsCommand,
  setPasteClip,
  type PointerInfo,
  type Tool,
  type ToolEnv,
  type ToolId,
  type ToolOptions,
} from '@hestia/tools';
import {
  BIBLIOTECA_MEP,
  ETIQUETAS_MEP_PADRAO,
  ProjectStore,
  createEmptyProject,
  etiquetasMepDe,
  familiaDaBiblioteca,
  makeLevel,
  makeRoom,
  makeWall,
  type Component,
  type EtiquetasMep,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { caixaDaEtiqueta } from './planEtiquetasMep.ts';
import { estatisticasEtiquetasAltura, zerarEstatisticasEtiquetasAltura } from './planEtiquetasMep.ts';
import { estatisticasEtiquetasCircuito, zerarEstatisticasEtiquetasCircuito } from './planCircuitos.ts';
import { caixasSobrepostas } from './roofsRotulos.ts';
import { LIGHT } from './types.ts';

/*
 * Etiquetas dos pontos elétricos: do lado do ambiente, sem sobreposição, potência e altura juntas, e altura padrão sem
 * etiqueta (o ponto inserido pelo clique herda a cota padrão da variante). Valores literais.
 */

const TOMADA = 'fam_tomada_2p_t';
const ESC = 100;

function familiaTomada(p: Project): void {
  const f = BIBLIOTECA_MEP.find((x) => x.id === TOMADA) ?? familiaDaBiblioteca(TOMADA);
  if (!f) throw new Error(`família ausente: ${TOMADA}`);
  p.componentFamilies = { ...(p.componentFamilies ?? {}), [TOMADA]: structuredClone(f) };
}

function sala(largura = 8, altura = 6): ProjectStore {
  const s = new ProjectStore(createEmptyProject('t'));
  familiaTomada(s.project);
  const anel = [
    { x: 0, y: 0 },
    { x: 0, y: altura },
    { x: largura, y: altura },
    { x: largura, y: 0 },
  ];
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i]!;
    const b = anel[(i + 1) % anel.length]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }) });
  }
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: largura / 2, y: altura / 2 } }) });
  return s;
}

function ponto(s: ProjectStore, id: string, x: number, y: number, values?: Component['values']): void {
  s.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: TOMADA, typeId: null, levelId: 'lv_0',
      x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...(values ? { values } : {}),
    },
  });
}

const SO = (k: keyof EtiquetasMep): EtiquetasMep => ({ ...ETIQUETAS_MEP_PADRAO, [k]: true });

function planta(p: Project, etiquetas?: EtiquetasMep, escala = ESC, raw = false) {
  const opc = raw || !etiquetas ? { etiquetas: ETIQUETAS_MEP_PADRAO, escala } : { zoom: 100, etiquetas, escala };
  return componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, opc);
}

function caixaDentro(caixa: ReturnType<typeof caixaDaEtiqueta>, poligono: NonNullable<ReturnType<typeof resolveRooms>[number]['polygon']>): boolean {
  if (!caixa) return false;
  const pts = [
    { x: caixa.minX, y: caixa.minY },
    { x: caixa.maxX, y: caixa.minY },
    { x: caixa.maxX, y: caixa.maxY },
    { x: caixa.minX, y: caixa.maxY },
    { x: (caixa.minX + caixa.maxX) / 2, y: (caixa.minY + caixa.maxY) / 2 },
  ];
  return pts.every((q) => pointInPolygon(q, poligono));
}

describe('etiquetas dos pontos elétricos do lado do ambiente', () => {
  it('6 pontos próximos na mesma parede: sem sobreposição, todas dentro do ambiente e potência+altura numa linha', () => {
    const s = sala(8, 6);
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const id = `t${i}`;
      ids.push(id);
      ponto(s, id, 2 + i * 0.04, 0, { hInst: 400 });
    }
    s.exec({
      type: 'addCircuitoEletrico',
      circuito: {
        id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f',
        pontos: ids.map((id) => ({ componenteId: id, potenciaVA: 100 })),
      },
    });
    const ops = planta(s.project, { ...ETIQUETAS_MEP_PADRAO, potencia: true, altura: true });
    expect(ops.labels.map((l) => l.text)).toEqual(Array(6).fill('100 VA · h=0,40'));
    const caixas = ops.labels.map((l) => caixaDaEtiqueta(l)!);
    expect(caixas).toHaveLength(6);
    const ambiente = resolveRooms(s.project, 'lv_0')[0]!.polygon!;
    for (const c of caixas) expect(caixaDentro(c, ambiente)).toBe(true);
    for (let i = 0; i < caixas.length; i++) {
      for (let j = i + 1; j < caixas.length; j++) expect(caixasSobrepostas(caixas[i]!, caixas[j]!)).toBe(false);
    }
  });

  it('circuito, potência, altura e letra de comando saem para dentro da sala, sem ficar do lado de fora da parede', () => {
    const s = sala(8, 6);
    ponto(s, 't0', 0, 3, { hInst: 400 });
    // Ponto na parede oeste: a etiqueta precisa ficar com x > 0 (dentro da sala), não do lado de fora (x < 0).
    s.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't0', potenciaVA: 100 }] },
    });
    const ops = planta(s.project, { ...ETIQUETAS_MEP_PADRAO, circuito: true, potencia: true, altura: true });
    expect(ops.labels.map((l) => l.text).sort()).toEqual(['100 VA · h=0,40', 'C1']);
    const ambiente = resolveRooms(s.project, 'lv_0')[0]!.polygon!;
    for (const l of ops.labels) expect(caixaDentro(caixaDaEtiqueta(l), ambiente)).toBe(true);
  });
});

describe('altura padrão do ponto inserido pelo clique', () => {
  function inserirPadrao(s: ProjectStore): string {
    const plano = planejarPontoNaParede(s.project, {
      familiaId: TOMADA, paredeId: 'w0', posicaoAoLongo: 2, nivelId: 'lv_0', agrupar: false, separado: true,
    });
    expect(plano.ok).toBe(true);
    for (const cmd of comandosDoPlano(plano)) s.exec(cmd);
    return plano.dispositivoId!;
  }

  it('altura padrão da variante baixa não gera etiqueta; alterar a altura gera h=0,40', () => {
    const s = sala(8, 6);
    const id = inserirPadrao(s);
    const componente = s.project.elements[id] as Component;
    // Ficha elet-fix-placa-aparencia: tomada 4×2 retrato 76 × 114 mm → centro em 300 mm dá hInst = 300 − 57 = 243 mm.
    expect(componente.values?.hInst).toBe(243);
    expect(planta(s.project, SO('altura')).labels).toEqual([]);
    s.exec({ type: 'updateComponent', id, patch: { values: { ...(componente.values ?? {}), hInst: 400 } } });
    const ls = planta(s.project, SO('altura')).labels;
    expect(ls.map((l) => l.text)).toEqual(['h=0,40']);
    expect(caixaDentro(caixaDaEtiqueta(ls[0]!), resolveRooms(s.project, 'lv_0')[0]!.polygon!)).toBe(true);
  });

  it('altura padrão media e alta (nota e hInst do tipo) também não geram etiqueta', () => {
    const s = sala(8, 6);
    ponto(s, 'b', 2, 0, { hInst: 300 });
    ponto(s, 'm', 3, 0, { hInst: 1100 });
    ponto(s, 'a', 4, 0, { hInst: 1700 });
    expect(planta(s.project, SO('altura')).labels).toEqual([]);
  });
});

describe('planta idêntica com tudo desligado', () => {
  it('com etiquetas desligadas o desenho é o mesmo de antes, mesmo com paredes, sala, circuitos e altura alterada', () => {
    const s = sala(8, 6);
    ponto(s, 't0', 2, 0, { hInst: 400 });
    s.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't0', potenciaVA: 100 }] },
    });
    const sem = JSON.stringify(componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, {}));
    const off = JSON.stringify(componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { etiquetas: etiquetasMepDe(s.project.settings), escala: ESC }));
    expect(off).toBe(sem);
    expect(planta(s.project, ETIQUETAS_MEP_PADRAO).labels).toEqual([]);
  });
});

function grande(): Project {
  const p = createEmptyProject('fluidez-etiquetas');
  familiaTomada(p);
  for (let i = 0; i < 500; i++) {
    p.elements[`t${i}`] = {
      id: `t${i}`, kind: 'component', familyId: TOMADA, typeId: null, levelId: 'lv_0', order: i + 1,
      x: 1 + (i % 20) * 1.5, y: 1 + Math.floor(i / 20) * 1.5, z: 0, rotation: 0, mirrored: false, mark: `t${i}`,
      values: { hInst: 400 },
    };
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

describe('fluidez das etiquetas com 500 pontos', () => {
  it('mover ou inserir um ponto recalcula só ele, não os outros 499; teto de tempo folgado', () => {
    const s = new ProjectStore(grande());
    const etiquetas: EtiquetasMep = { ...ETIQUETAS_MEP_PADRAO, potencia: true, altura: true };
    zerarEstatisticasEtiquetasAltura();
    zerarEstatisticasEtiquetasCircuito();
    const tFrio = performance.now();
    const frio = componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas, escala: 50 });
    const msFrio = performance.now() - tFrio;
    expect(frio.labels.filter((l) => l.text === '100 VA · h=0,40')).toHaveLength(500);
    expect(estatisticasEtiquetasAltura()).toEqual({ calculos: 500, acertos: 0 });
    expect(estatisticasEtiquetasCircuito()).toEqual({ calculos: 500, acertos: 0 });

    const antes = new Map(Array.from({ length: 500 }, (_, i) => [`t${i}`, s.project.elements[`t${i}`] as Component]));
    zerarEstatisticasEtiquetasAltura();
    zerarEstatisticasEtiquetasCircuito();
    s.exec({ type: 'transform', ids: ['t0'], transform: { kind: 'translate', d: { x: 0.2, y: 0.1 } } });
    const tMover = performance.now();
    componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas, escala: 50 });
    const msMover = performance.now() - tMover;
    expect(estatisticasEtiquetasAltura()).toEqual({ calculos: 1, acertos: 499 });
    expect(estatisticasEtiquetasCircuito()).toEqual({ calculos: 1, acertos: 499 });
    for (let i = 1; i < 500; i++) expect(s.project.elements[`t${i}`]).toBe(antes.get(`t${i}`));

    zerarEstatisticasEtiquetasAltura();
    zerarEstatisticasEtiquetasCircuito();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'tNovo', kind: 'component', familyId: TOMADA, typeId: null, levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'tNovo', values: { hInst: 400 },
      },
    });
    const tInserir = performance.now();
    componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas, escala: 50 });
    const msInserir = performance.now() - tInserir;
    expect(estatisticasEtiquetasAltura()).toEqual({ calculos: 1, acertos: 500 });
    expect(estatisticasEtiquetasCircuito()).toEqual({ calculos: 0, acertos: 500 });

    console.log(`500 etiquetas: frio ${msFrio.toFixed(1)} ms, mover ${msMover.toFixed(1)} ms, inserir ${msInserir.toFixed(1)} ms`);
    expect(msFrio).toBeLessThan(5000);
    expect(msMover).toBeLessThan(2000);
    expect(msInserir).toBeLessThan(2000);
  }, 60_000);
});

function ambienteDasFerramentas(store: ProjectStore): { store: ProjectStore; env: ToolEnv; options: ToolOptions } {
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
    say: () => {},
    alert: () => {},
    done: () => {},
    options: () => options,
    setOptions: (patch) => Object.assign(options, patch),
  };
  return { store, env, options };
}

const PT = (x: number, y: number): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false });
function ferramenta(id: ToolId, env: ToolEnv): Tool {
  const t = createTool(id, env);
  t.start();
  return t;
}
function clique(t: Tool, x: number, y: number): void {
  t.move(PT(x, y));
  t.click(PT(x, y));
}

describe('ferramentas do Modificar nos elementos novos (500 pontos elétricos)', () => {
  it('mover, copiar, colar, girar, espelhar, matriz, alinhar, colar em níveis, apagar, desfazer e refazer', () => {
    const store = new ProjectStore(grande());
    const { env, options } = ambienteDasFerramentas(store);
    const etiquetas: EtiquetasMep = { ...ETIQUETAS_MEP_PADRAO, potencia: true, altura: true };
    const desenhar = (levelId = 'lv_0') =>
      componentsPlanOps(store.project, levelId, LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas, escala: 50 });
    // Aquece os caches dos 500 pontos antes das ferramentas.
    desenhar();

    const medir = (nome: string, fn: () => void, esperado: { altura: number; circuito: number }, levelId = 'lv_0'): void => {
      zerarEstatisticasEtiquetasAltura();
      zerarEstatisticasEtiquetasCircuito();
      const t0 = performance.now();
      fn();
      const ops = desenhar(levelId);
      const ms = performance.now() - t0;
      expect(ops.labels.length, nome).toBeGreaterThan(0);
      expect(estatisticasEtiquetasAltura().calculos, `${nome}: altura`).toBe(esperado.altura);
      expect(estatisticasEtiquetasCircuito().calculos, `${nome}: circuito`).toBe(esperado.circuito);
      expect(ms, `${nome}: teto de tempo`).toBeLessThan(2000);
    };

    // Ativar e desativar as ferramentas do Modificar não recalcula etiquetas.
    env.setSelection(['t0']);
    zerarEstatisticasEtiquetasAltura();
    zerarEstatisticasEtiquetasCircuito();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = ferramenta(id, env);
      t.cancel?.();
    }
    expect(estatisticasEtiquetasAltura().calculos).toBe(0);
    expect(estatisticasEtiquetasCircuito().calculos).toBe(0);

    // Mover
    env.setSelection(['t0']);
    medir('mover', () => {
      const t = ferramenta('move', env);
      clique(t, 1, 1);
      clique(t, 1.5, 1.5);
    }, { altura: 1, circuito: 1 });
    expect((store.project.elements.t0 as Component).x).toBeCloseTo(1.5, 6);
    store.undo();
    desenhar();

    // Copiar (ferramenta)
    env.setSelection(['t0']);
    medir('copiar', () => {
      const t = ferramenta('copy', env);
      clique(t, 1, 1);
      clique(t, 3, 1);
    }, { altura: 1, circuito: 0 });
    store.undo();
    desenhar();

    // Girar
    env.setSelection(['t0']);
    medir('girar', () => {
      const t = ferramenta('rotate', env);
      clique(t, 0, 0);
      clique(t, 1, 0);
      expect(t.type?.('90')).toBe(true);
    }, { altura: 1, circuito: 1 });
    store.undo();
    desenhar();

    // Espelhar
    env.setSelection(['t0']);
    medir('espelhar', () => {
      const t = ferramenta('mirror', env);
      clique(t, 0, 0);
      clique(t, 0, 1);
    }, { altura: 1, circuito: 1 });
    store.undo();
    desenhar();

    // Matriz linear (3 cópias num passo)
    env.setSelection(['t0']);
    options.arrayKind = 'linear';
    options.arrayCount = 3;
    medir('matriz', () => {
      const t = ferramenta('array', env);
      clique(t, 1, 1);
      clique(t, 3, 1);
    }, { altura: 2, circuito: 0 });
    store.undo();
    desenhar();

    // Alinhar à parede (eixo y = 3)
    store.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -5, y: 3 }, b: { x: 90, y: 3 } }) });
    env.setSelection(['t0']);
    options.alignPrefer = 'eixos';
    medir('alinhar', () => {
      const t = ferramenta('align', env);
      clique(t, 20, 3);
      clique(t, 1, 1);
    }, { altura: 1, circuito: 1 });
    expect((store.project.elements.t0 as Component).y).toBeCloseTo(3, 6);
    store.undo();
    desenhar();
    // A parede auxiliar também sai no desfazer do teste de alinhamento? Ela foi criada antes; mantém no projeto.
    store.exec({ type: 'deleteElements', ids: ['wAlt'] });
    desenhar();

    // Colar no mesmo nível (buffer de copiar)
    const clip = clipboardFrom(store.project, ['t0'])!;
    expect(clip.components).toHaveLength(1);
    setPasteClip(clip);
    medir('colar', () => {
      const t = ferramenta('paste', env);
      t.move(PT(80, 80));
      t.click(PT(80, 80));
    }, { altura: 1, circuito: 0 });
    store.undo();
    desenhar();

    // Colar em outro nível
    medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(store.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      store.exec(multi.command);
    }, { altura: 1, circuito: 0 }, 'lv_1');
    store.undo();
    desenhar();
    const alinhado = pasteAlignedCommand(store.project, clip, 'lv_0')!;
    store.exec(alinhado.command);
    expect(Object.values(store.project.elements).filter((e) => e.kind === 'component')).toHaveLength(501);
    store.undo();
    desenhar();

    // Apagar
    medir('apagar', () => {
      store.exec({ type: 'deleteElements', ids: ['t1'] });
    }, { altura: 0, circuito: 0 });
    expect(store.project.elements.t1).toBeUndefined();
    store.undo();
    desenhar();
    expect(store.project.elements.t1).toBeDefined();

    // Desfazer e refazer não recalculam os outros pontos.
    env.setSelection(['t0']);
    const mover = ferramenta('move', env);
    clique(mover, 1, 1);
    clique(mover, 1.4, 1.4);
    desenhar();
    medir('desfazer', () => store.undo(), { altura: 1, circuito: 1 });
    medir('refazer', () => store.redo(), { altura: 1, circuito: 1 });
    setPasteClip(null);
  }, 60_000);
});
