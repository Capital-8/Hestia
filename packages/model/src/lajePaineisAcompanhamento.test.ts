import { describe, expect, it } from 'vitest';
import { boxOf, multiArea, type Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasPaineisLaje,
  isBeam,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  makeWall,
  migrateProject,
  slabTypeThickness,
  zerarEstatisticasPaineisLaje,
  type Beam,
  type Element,
  type Id,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number, extra: Partial<Beam> = {}): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by }, ...extra });

const armadura = (bitolaMm: number) => [{ papel: 'malha' as const, direcao: 'x' as const, face: 'inferior' as const, bitolaMm, espacamentoCm: 20 }];

function casaLaje(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Laje acompanhada'));
  for (const v of [
    reto('borda_esq', 0, 0, 0, 4),
    reto('borda_dir', 8, 0, 8, 4),
    reto('borda_baixo', 0, 0, 8, 0),
    reto('borda_cima', 0, 4, 8, 4),
    reto('meio', 4, 0, 4, 4),
  ]) s.exec({ type: 'addBeam', beam: v });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }) });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  return s;
}

const paineis = (s: ProjectStore): Slab[] =>
  Object.values(s.project.elements)
    .filter(isSlab)
    .sort((a, b) => a.id.localeCompare(b.id));

const areaDe = (s: Slab): number => multiArea([[s.boundary, ...s.holes]]);

describe('laje dividida: acompanha a viga', () => {
  it('1: mover, mudar largura, apagar e criar viga refazem o grupo no mesmo desfazer', () => {
    // Mover viga: o grupo se divide no novo eixo e um único desfazer devolve viga e painéis idênticos.
    const s = casaLaje();
    const antes = JSON.stringify(s.project);
    zerarEstatisticasPaineisLaje();
    s.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(paineis(s).map((p) => p.id)).toEqual(['laje', 'laje_2']);
    expect(boxOf((s.project.elements.laje as Slab).boundary).maxX).toBeCloseTo(5, 6);
    expect(boxOf((s.project.elements.laje_2 as Slab).boundary).minX).toBeCloseTo(5, 6);
    const depois = JSON.stringify(s.project);
    s.undo();
    expect(JSON.stringify(s.project)).toBe(antes);
    s.redo();
    expect(JSON.stringify(s.project)).toBe(depois);

    // Mudar largura do tipo de viga (face de fora do painel acompanha a nova largura).
    const w = casaLaje();
    const base = w.project.beamTypes!['bt_conc_20x50']!;
    const antesLargura = JSON.stringify(w.project);
    zerarEstatisticasPaineisLaje();
    w.exec({ type: 'upsertBeamType', beamType: { ...base, width: 0.4 } });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(boxOf((w.project.elements.laje_2 as Slab).boundary).maxX).toBeCloseTo(8.2, 6);
    w.undo();
    expect(JSON.stringify(w.project)).toBe(antesLargura);

    // Apagar a viga do meio: os dois painéis viram um só, no mesmo passo de desfazer.
    const d = casaLaje();
    const antesApagar = structuredClone(d.project);
    zerarEstatisticasPaineisLaje();
    d.exec({ type: 'deleteElements', ids: ['meio'] });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(paineis(d)).toHaveLength(1);
    expect(areaDe(paineis(d)[0]!)).toBeCloseTo(8.2 * 4.2, 5);
    d.undo();
    expect(d.project).toEqual(antesApagar);

    // Criar viga dentro do grupo divide os painéis no mesmo passo de desfazer.
    const c = casaLaje();
    const antesCriar = JSON.stringify(c.project);
    zerarEstatisticasPaineisLaje();
    c.exec({ type: 'addBeam', beam: reto('nova', 0, 2, 8, 2) });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(paineis(c)).toHaveLength(4);
    c.undo();
    expect(JSON.stringify(c.project)).toBe(antesCriar);
  });

  it('2: preserva id, tipo, espessura, nível, marca e armadura; novo herda do vizinho de maior contato; unidos ficam com os dados do maior e aviso', () => {
    const s = casaLaje();
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 }) });
    const aEsq = armadura(8);
    const aDir = armadura(10);
    s.exec({
      type: 'updateElements',
      ids: ['laje'],
      patch: { typeId: 'ls_mac15', mark: 'PE', marca: 'LJ-L', armadura: aEsq },
    });
    s.exec({
      type: 'updateElements',
      ids: ['laje_2'],
      patch: { typeId: 'ls_mac12', mark: 'PD', marca: 'LJ-R', armadura: aDir, levelId: 'lv_1' },
    });
    s.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    const esq = s.project.elements.laje as Slab;
    const dir = s.project.elements.laje_2 as Slab;
    expect(esq.id).toBe('laje');
    expect(esq.typeId).toBe('ls_mac15');
    expect(slabTypeThickness(s.project.slabTypes[esq.typeId]!)).toBeCloseTo(0.17, 9);
    expect(esq.levelId).toBe('lv_0');
    expect(esq.mark).toBe('PE');
    expect(esq.marca).toBe('LJ-L');
    expect(esq.armadura).toEqual(aEsq);
    expect(dir.id).toBe('laje_2');
    expect(dir.typeId).toBe('ls_mac12');
    expect(slabTypeThickness(s.project.slabTypes[dir.typeId]!)).toBeCloseTo(0.12, 9);
    expect(dir.levelId).toBe('lv_1');
    expect(dir.mark).toBe('PD');
    expect(dir.marca).toBe('LJ-R');
    expect(dir.armadura).toEqual(aDir);

    // Viga nova divide o painel direito: o pedaço novo herda os dados do vizinho de maior contato.
    const n = casaLaje();
    const aDir2 = armadura(12);
    n.exec({ type: 'updateElements', ids: ['laje_2'], patch: { typeId: 'ls_mac15', mark: 'DIREITA', marca: 'LJ-D', armadura: aDir2 } });
    n.exec({ type: 'addBeam', beam: reto('nova', 7, 0, 7, 4) });
    const todos = paineis(n);
    expect(todos).toHaveLength(3);
    const novo = todos.find((p) => p.id !== 'laje' && p.id !== 'laje_2')!;
    expect(novo).toBeDefined();
    expect(boxOf(novo.boundary).minX).toBeCloseTo(7, 6);
    expect(novo.typeId).toBe('ls_mac15');
    expect(novo.mark).toBe('DIREITA');
    expect(novo.marca).toBe('LJ-D');
    expect(novo.armadura).toEqual(aDir2);
    expect(novo.grupoLancamento).toBe('gl_laje');

    // Dois painéis que viram um: fica com os dados do maior e avisa.
    const m = casaLaje();
    m.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    const aMaior = armadura(8);
    m.exec({ type: 'updateElements', ids: ['laje'], patch: { typeId: 'ls_mac15', mark: 'MAIOR', marca: 'LJ-M', armadura: aMaior } });
    m.exec({ type: 'updateElements', ids: ['laje_2'], patch: { typeId: 'ls_mac12', mark: 'MENOR', marca: 'LJ-N', armadura: armadura(10) } });
    m.exec({ type: 'deleteElements', ids: ['meio'] });
    const unico = paineis(m);
    expect(unico).toHaveLength(1);
    expect(unico[0]!.id).toBe('laje');
    expect(unico[0]!.mark).toBe('MAIOR');
    expect(unico[0]!.marca).toBe('LJ-M');
    expect(unico[0]!.typeId).toBe('ls_mac15');
    expect(unico[0]!.armadura).toEqual(aMaior);
    expect(unico[0]!.avisoPainelUnido).toBe(true);
  });

  it('3: painel com contorno editado à mão sai do acompanhamento e não muda quando a viga se move', () => {
    const s = casaLaje();
    const outroAntes = s.project.elements.laje_2;
    zerarEstatisticasPaineisLaje();
    s.exec({ type: 'updateElements', ids: ['laje'], patch: { boundary: rect(0, 0, 3, 4) } });
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    expect(s.project.elements.laje_2).toBe(outroAntes);
    const editado = s.project.elements.laje as Slab;
    expect(editado.contornoEditado).toBe(true);
    expect(editado.grupoLancamento).toBe('gl_laje');
    zerarEstatisticasPaineisLaje();
    s.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(s.project.elements.laje).toBe(editado);
    const atual = s.project.elements.laje as Slab;
    expect(atual.id).toBe('laje');
    expect(boxOf(atual.boundary).maxX).toBeCloseTo(3, 6);
    expect(atual.contornoEditado).toBe(true);
    for (const p of paineis(s).filter((x) => x.id !== 'laje')) {
      expect(multiArea([[p.boundary, ...p.holes]])).toBeGreaterThan(0);
      expect(boxOf(p.boundary).minX).toBeGreaterThanOrEqual(3 - 1e-6);
    }
  });

  it('5: projeto sem grupos de laje tem custo zero ao criar, mover, editar e apagar viga', () => {
    const p = createEmptyProject('Sem grupos');
    const elements: Record<Id, Element> = {};
    let order = 1;
    for (let i = 0; i < 2500; i++) {
      elements[`w_${i}`] = {
        ...makeWall({
          id: `w_${i}`,
          typeId: p.defaults.wallTypeId,
          levelId: 'lv_0',
          a: { x: -50 - (i % 50), y: -50 - Math.floor(i / 50) },
          b: { x: -49 - (i % 50), y: -50 - Math.floor(i / 50) },
        }),
        order: order++,
      };
    }
    elements.laje = { ...makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }), order: order++ };
    elements.v = { ...reto('v', 4, 0, 4, 4), order: order++ } as Beam;
    p.elements = elements;
    p.nextOrder = order;
    const s = new ProjectStore(p);
    zerarEstatisticasPaineisLaje();
    const t0 = performance.now();
    s.exec({ type: 'addBeam', beam: reto('v2', 2, 0, 2, 4) });
    s.exec({ type: 'transform', ids: ['v'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    s.exec({ type: 'updateElements', ids: ['v'], patch: { a: { x: 5, y: 0 }, b: { x: 5, y: 4 } } });
    s.exec({ type: 'deleteElements', ids: ['v2'] });
    const ms = performance.now() - t0;
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    expect(ms).toBeLessThan(1500);
    expect((s.project.elements.laje as Slab).grupoLancamento).toBeUndefined();
  });

  it('6: copiar grupo continua funcionando, espelhar mantém dados e abrir arquivo antigo não quebra', () => {
    const s = casaLaje();
    s.exec({ type: 'updateElements', ids: ['laje'], patch: { mark: 'ESQ', marca: 'LJ-ESQ', armadura: armadura(8) } });
    const originais = new Map(paineis(s).map((p) => [p.id, p]));
    const idMap: Record<Id, Id> = {
      laje: 'laje_c',
      laje_2: 'laje_2_c',
      borda_esq: 'be_c',
      borda_dir: 'bd_c',
      borda_baixo: 'bb_c',
      borda_cima: 'bc_c',
      meio: 'meio_c',
    };
    s.exec({
      type: 'transform',
      ids: Object.keys(idMap),
      transform: { kind: 'translate', d: { x: 20, y: 0 } },
      copy: { idMap },
    });
    expect((s.project.elements.laje_c as Slab).grupoLancamento).toBe('gl_laje_c');
    expect((s.project.elements.laje_c as Slab).grupoContorno).toBeDefined();
    // Mover a viga da cópia refaz só o grupo copiado; o original não muda.
    s.exec({ type: 'transform', ids: ['meio_c'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    expect(boxOf((s.project.elements.laje_c as Slab).boundary).maxX).toBeCloseTo(25, 6);
    for (const [id, antes] of originais) expect(s.project.elements[id]).toBe(antes);
    // Espelhar o grupo todo preserva os dados e os apoios na aresta refletida.
    const antesEspelho = s.project.elements.laje_c as Slab;
    const dadosAntes = { mark: antesEspelho.mark, marca: antesEspelho.marca, armadura: antesEspelho.armadura };
    s.exec({
      type: 'transform',
      ids: ['laje_c', 'laje_2_c', 'be_c', 'bd_c', 'bb_c', 'bc_c', 'meio_c'],
      transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } },
    });
    const espelhado = s.project.elements.laje_c as Slab;
    expect(espelhado.mark).toBe(dadosAntes.mark);
    expect(espelhado.marca).toBe(dadosAntes.marca);
    expect(espelhado.armadura).toEqual(dadosAntes.armadura);
    expect(espelhado.grupoContorno?.length).toBe(4);

    // Arquivo antigo: painéis com grupo e apoios, mas sem os campos novos de acompanhamento.
    const antigo = casaLaje();
    const raw = JSON.parse(JSON.stringify(antigo.project)) as { schemaVersion: number; elements: Record<string, Record<string, unknown>> };
    raw.schemaVersion -= 1;
    for (const e of Object.values(raw.elements)) {
      delete e.grupoContorno;
      delete e.grupoFuros;
      delete e.contornoEditado;
      delete e.avisoPainelUnido;
    }
    const aberto = migrateProject(raw);
    expect(aberto.elements.laje).toBeDefined();
    expect((aberto.elements.laje as Slab).grupoLancamento).toBe('gl_laje');
    const sAntigo = new ProjectStore(aberto);
    zerarEstatisticasPaineisLaje();
    sAntigo.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    const ids = Object.values(sAntigo.project.elements).filter(isSlab).map((p) => p.id).sort();
    expect(ids).toEqual(['laje', 'laje_2']);
    expect(boxOf((sAntigo.project.elements.laje as Slab).boundary).maxX).toBeCloseTo(5, 5);
  });

  it('fluidez: mover uma viga num grupo grande só recalcula o grupo afetado; selecionar e inserir longe não recalculam', () => {
    const p = createEmptyProject('Laje — acompanhamento fluido');
    const elements: Record<Id, Element> = {};
    let order = 1;
    for (let i = 0; i < 2000; i++) {
      elements[`w_${i}`] = {
        ...makeWall({
          id: `w_${i}`,
          typeId: p.defaults.wallTypeId,
          levelId: 'lv_0',
          a: { x: -80 - (i % 40), y: -80 - Math.floor(i / 40) },
          b: { x: -79 - (i % 40), y: -80 - Math.floor(i / 40) },
        }),
        order: order++,
      };
    }
    const addBeam = (id: string, ax: number, ay: number, bx: number, by: number): void => {
      elements[id] = { ...reto(id, ax, ay, bx, by), order: order++ } as Beam;
    };
    // Dois grupos independentes: um em 0..40 x 0..20 (malha 8x4 = 32 painéis) e outro em 100..140 x 0..20.
    for (let i = 1; i < 8; i++) addBeam(`ga_v${i}`, i * 5, 0, i * 5, 20);
    for (let i = 1; i < 4; i++) addBeam(`ga_h${i}`, 0, i * 5, 40, i * 5);
    for (let i = 1; i < 8; i++) addBeam(`gb_v${i}`, 100 + i * 5, 0, 100 + i * 5, 20);
    for (let i = 1; i < 4; i++) addBeam(`gb_h${i}`, 100, i * 5, 140, i * 5);
    elements.laje_a = { ...makeSlab({ id: 'laje_a', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 40, 20) }), order: order++ };
    elements.laje_b = { ...makeSlab({ id: 'laje_b', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(100, 0, 140, 20) }), order: order++ };
    p.elements = elements;
    p.nextOrder = order;
    const s = new ProjectStore(p);
    s.exec({ type: 'splitSlabByBeams', id: 'laje_a' });
    s.exec({ type: 'splitSlabByBeams', id: 'laje_b' });
    const grupoB = paineis(s).filter((x) => x.grupoLancamento === 'gl_laje_b').map((x) => [x.id, x] as const);
    expect(grupoB).toHaveLength(32);
    const refsB = new Map(grupoB);
    zerarEstatisticasPaineisLaje();
    const t0 = performance.now();
    // Selecionar/ler painéis não recalcula nada.
    for (const [id] of grupoB) expect((s.project.elements[id] as Slab).apoiosBorda?.length).toBeGreaterThan(0);
    // Inserir viga longe dos grupos não recalcula.
    s.exec({ type: 'addBeam', beam: reto('longe', 300, 300, 310, 300) });
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    // Mover uma viga do grupo A recalcula só o grupo A (uma divisão), sem refazer o grupo B.
    const calcAntes = estatisticasPaineisLaje().calculos;
    s.exec({ type: 'transform', ids: ['ga_v4'], transform: { kind: 'translate', d: { x: 0.5, y: 0 } } });
    expect(estatisticasPaineisLaje().calculos - calcAntes).toBe(1);
    for (const [id, ref] of refsB) expect(s.project.elements[id]).toBe(ref);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(3000);
    console.log(`[fluidez] lajePaineis acompanhamento: 2000 paredes + 2 grupos de 32 painéis, seleção/inserção longe 0 recálculos, mover viga 1 recálculo, ${ms.toFixed(1)} ms`);
  });

  it('relatório: projeto sem grupo mantém contagem de divisões em zero', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 's', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 4) }) });
    s.exec({ type: 'addBeam', beam: reto('v', 2, 0, 2, 4) });
    zerarEstatisticasPaineisLaje();
    s.exec({ type: 'updateElements', ids: ['v'], patch: { a: { x: 3, y: 0 }, b: { x: 3, y: 4 } } });
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    expect((s.project.elements.v as Beam).a.x).toBe(3);
    expect(isBeam(s.project.elements.v)).toBe(true);
  });
});
