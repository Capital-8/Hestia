import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasTabelaFerros,
  makeBeam,
  makeColumn,
  makeFloor,
  makeSlab,
  tabelaFerrosDoProjeto,
  zerarEstatisticasTabelaFerros,
  type ArmaduraDef,
  type Project,
} from './index.ts';

const regraLong = (): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' });
const regraMalha = (): ArmaduraDef => ({ papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x', recobrimentoMm: 25, material: 'CA-50' });
const QUADRADO: Array<{ x: number; y: number }> = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];

function base(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Dobro de concreto'));
  s.exec({
    type: 'upsertSlabType',
    slabType: { ...s.project.slabTypes['ls_mac12']!, estrutural: true, armadura: [regraMalha()] },
  });
  s.exec({
    type: 'upsertFloorType',
    floorType: { ...s.project.floorTypes['ft_laje12']!, estrutural: true, armadura: [regraMalha()] },
  });
  s.exec({
    type: 'upsertBeamType',
    beamType: { ...s.project.beamTypes['bt_conc_20x50']!, armadura: [regraLong()] },
  });
  s.exec({
    type: 'upsertBeamType',
    beamType: { ...s.project.beamTypes['bt_conc_15x40']!, armadura: [regraLong()] },
  });
  s.exec({
    type: 'upsertColumnType',
    columnType: { ...s.project.columnTypes['ct_conc_20x40']!, armadura: [regraLong()] },
  });
  return s;
}

function porMarca(p: Project) {
  return new Map(tabelaFerrosDoProjeto(p).grupos.map((g) => [g.marca, g]));
}

function adicionarLaje(s: ProjectStore, id: string, marca: string, levelId = 'lv_0', heightOffset = 0): void {
  s.exec({ type: 'addSlab', slab: makeSlab({ id, typeId: 'ls_mac12', levelId, boundary: QUADRADO, marca, heightOffset }) });
}

function adicionarViga20x50(
  s: ProjectStore,
  id: string,
  marca: string,
  a: { x: number; y: number },
  b: { x: number; y: number },
  extra: { zOffset?: number; levelId?: string } = {},
): void {
  const beam = makeBeam({
    id,
    typeId: 'bt_conc_20x50',
    levelId: extra.levelId ?? 'lv_0',
    a,
    b,
    marca,
    ...(extra.zOffset !== undefined ? { zOffset: extra.zOffset } : {}),
  });
  s.exec({ type: 'addBeam', beam });
}

describe('tabela de ferros: concreto entre viga, laje/piso e pilar sem contar em dobro', () => {
  it('laje 4x4 m com 4 vigas de 0,20×0,50 m nas bordas: a laje desconta a união em planta', () => {
    const s = base();
    adicionarLaje(s, 'l1', 'L1');
    // Quatro vigas centradas nas bordas de 4×4 m: a meia largura interna (0,10 m) de cada uma cobre a faixa
    // perimetral da laje; a união em planta é 4×4 − 3,8×3,8 = 1,56 m² (os cantos não contam duas vezes).
    adicionarViga20x50(s, 'v_s', 'VS', { x: 0, y: 0 }, { x: 4, y: 0 });
    adicionarViga20x50(s, 'v_n', 'VN', { x: 0, y: 4 }, { x: 4, y: 4 });
    adicionarViga20x50(s, 'v_o', 'VO', { x: 0, y: 0 }, { x: 0, y: 4 });
    adicionarViga20x50(s, 'v_l', 'VL', { x: 4, y: 0 }, { x: 4, y: 4 });
    const g = porMarca(s.project);
    const laje = g.get('L1')!;
    // Volume: 16×0,12 − 1,56×0,12 = 1,92 − 0,1872 = 1,7328 m³; fôrma: 16 − 1,56 = 14,44 m².
    expect(laje.volumeConcretoM3).toBeCloseTo(1.7328, 9);
    expect(laje.areaFormaM2).toBeCloseTo(14.44, 9);
    for (const marca of ['VS', 'VN', 'VO', 'VL']) {
      const v = g.get(marca)!;
      // Viga inteira: 0,20×0,50×4 = 0,40 m³.
      expect(v.volumeConcretoM3).toBeCloseTo(0.4, 9);
      // Fôrma: (0,20 + 2×0,50)×4 = 4,80; a laje encosta 0,12 m em cada lado ao longo dos 4 m: 4,80 − 2×0,12×4 = 3,84 m².
      expect(v.areaFormaM2).toBeCloseTo(3.84, 9);
    }
    const t = tabelaFerrosDoProjeto(s.project);
    expect(t.volumeConcretoM3).toBeCloseTo(3.3328, 9);
    expect(t.areaFormaM2).toBeCloseTo(29.8, 9);
    expect(t.resumo.volumeConcretoM3).toBeCloseTo(t.volumeConcretoM3, 9);
    expect(t.resumo.areaFormaM2).toBeCloseTo(t.areaFormaM2, 9);
  });

  it('viga abaixo da laje sem contato: nada muda na laje nem na viga', () => {
    const s = base();
    adicionarLaje(s, 'l1', 'L1');
    // Viga com topo em −0,20 m, abaixo da face inferior da laje (−0,12 m): não há sobreposição de altura.
    adicionarViga20x50(s, 'v1', 'V1', { x: 0, y: 2 }, { x: 4, y: 2 }, { zOffset: -0.2 });
    const g = porMarca(s.project);
    expect(g.get('L1')!.volumeConcretoM3).toBeCloseTo(1.92, 9);
    expect(g.get('L1')!.areaFormaM2).toBeCloseTo(16, 9);
    expect(g.get('V1')!.volumeConcretoM3).toBeCloseTo(0.4, 9);
    expect(g.get('V1')!.areaFormaM2).toBeCloseTo(4.8, 9);
  });

  it('viga invertida com coincidência parcial: desconta só a parte comum da altura', () => {
    const s = base();
    adicionarLaje(s, 'l1', 'L1');
    // Viga de 0,50 m com topo em +0,42 m: ocupa [−0,08, +0,42]; a laje ocupa [−0,12, 0]. Comum = 0,08 m.
    adicionarViga20x50(s, 'v1', 'V1', { x: 0, y: 2 }, { x: 4, y: 2 }, { zOffset: 0.42 });
    const g = porMarca(s.project);
    const laje = g.get('L1')!;
    // Pegada da viga dentro da laje: 0,20×4 = 0,80 m²; volume descontado = 0,80×0,08 = 0,064 m³.
    expect(laje.volumeConcretoM3).toBeCloseTo(1.856, 9);
    expect(laje.areaFormaM2).toBeCloseTo(15.2, 9);
    const v = g.get('V1')!;
    expect(v.volumeConcretoM3).toBeCloseTo(0.4, 9);
    // Fôrma: 4,80 − 2 lados × 0,08 m de altura comum × 4 m = 4,16 m².
    expect(v.areaFormaM2).toBeCloseTo(4.16, 9);
  });

  it('duas vigas que se cruzam descontam a interseção uma só vez', () => {
    const s = base();
    adicionarLaje(s, 'l1', 'L1');
    adicionarViga20x50(s, 'vx', 'VX', { x: 0, y: 2 }, { x: 4, y: 2 });
    adicionarViga20x50(s, 'vy', 'VY', { x: 2, y: 0 }, { x: 2, y: 4 });
    const g = porMarca(s.project);
    // União em planta: 0,80 + 0,80 − 0,20×0,20 = 1,56 m² (não 1,60).
    expect(g.get('L1')!.volumeConcretoM3).toBeCloseTo(1.7328, 9);
    expect(g.get('L1')!.areaFormaM2).toBeCloseTo(14.44, 9);
    // As duas vigas contam inteiras.
    expect(g.get('VX')!.volumeConcretoM3).toBeCloseTo(0.4, 9);
    expect(g.get('VY')!.volumeConcretoM3).toBeCloseTo(0.4, 9);
    expect(g.get('VX')!.areaFormaM2).toBeCloseTo(3.84, 9);
    expect(g.get('VY')!.areaFormaM2).toBeCloseTo(3.84, 9);
  });

  it('laje sem viga continua igual ao cálculo anterior (área cheia vezes espessura)', () => {
    const s = base();
    adicionarLaje(s, 'l1', 'L1');
    const t = tabelaFerrosDoProjeto(s.project);
    expect(t.volumeConcretoM3).toBeCloseTo(1.92, 9);
    expect(t.areaFormaM2).toBeCloseTo(16, 9);
  });

  it('pilar conta inteiro: viga e laje descontam a parte comum com o pilar; piso estrutural segue a mesma regra', () => {
    const s = base();
    adicionarLaje(s, 'l1', 'L1', 'lv_1', 0);
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 2 }, height: 3, marca: 'P1' }) });
    adicionarViga20x50(s, 'v1', 'V1', { x: 0, y: 2 }, { x: 4, y: 2 }, { levelId: 'lv_1' });
    const g = porMarca(s.project);
    // Pilar 0,20×0,40 sobre laje em lv_1 (cota 3, laje [2,88, 3]): área comum pilar×laje = 0,08; viga×laje = 0,20×4 = 0,80;
    // pilar∩viga em planta = 0,20×0,20 = 0,04; união = 0,84 m²; altura comum = 0,12 m.
    expect(g.get('L1')!.volumeConcretoM3).toBeCloseTo(1.8192, 9);
    expect(g.get('L1')!.areaFormaM2).toBeCloseTo(15.16, 9);
    // Viga [2,50, 3] × pilar [0, 3]: comum 0,50 m × 0,04 m² = 0,02 m³; volume = 0,40 − 0,02 = 0,38 m³.
    expect(g.get('V1')!.volumeConcretoM3).toBeCloseTo(0.38, 9);
    expect(g.get('V1')!.areaFormaM2).toBeCloseTo(3.84, 9);
    // Pilar inteiro: 0,20×0,40×3 = 0,24 m³; fôrma = 2×(0,20+0,40)×3 = 3,60 m².
    expect(g.get('P1')!.volumeConcretoM3).toBeCloseTo(0.24, 9);
    expect(g.get('P1')!.areaFormaM2).toBeCloseTo(3.6, 9);

    const p = base();
    p.exec({
      type: 'addFloor',
      floor: makeFloor({ id: 'f1', typeId: 'ft_laje12', levelId: 'lv_0', boundary: QUADRADO, marca: 'PI1' }),
    });
    adicionarViga20x50(p, 'v2', 'V2', { x: 0, y: 2 }, { x: 4, y: 2 });
    const gf = porMarca(p.project);
    // Piso ft_laje12: estrutura de 0,12 m com recuo de 0,03 m → faixa [−0,15, −0,03]; a viga [−0,50, 0] coincide 0,12 m.
    expect(gf.get('PI1')!.volumeConcretoM3).toBeCloseTo(1.824, 9);
    expect(gf.get('PI1')!.areaFormaM2).toBeCloseTo(15.2, 9);
    expect(gf.get('V2')!.areaFormaM2).toBeCloseTo(3.84, 9);
  });
});

function cenarioGrande(n = 40): ProjectStore {
  const s = base();
  for (let i = 0; i < n; i++) {
    const x = i * 10;
    const boundary = [{ x, y: 0 }, { x: x + 4, y: 0 }, { x: x + 4, y: 4 }, { x, y: 4 }];
    s.exec({ type: 'addSlab', slab: makeSlab({ id: `l${i}`, typeId: 'ls_mac12', levelId: 'lv_1', boundary, marca: `L${i + 1}` }) });
    s.exec({
      type: 'addBeam',
      beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_20x50', levelId: 'lv_1', a: { x, y: 2 }, b: { x: x + 4, y: 2 }, marca: `V${i + 1}` }),
    });
    s.exec({
      type: 'addColumn',
      column: makeColumn({ id: `p${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: x + 2, y: 2 }, height: 3, marca: `P${i + 1}` }),
    });
  }
  return s;
}

describe('fluidez do concreto entre vigas, lajes/pisos e pilares em cenário grande', () => {
  it('mover, selecionar, editar ou inserir um elemento não recalcula as outras células', () => {
    const n = 40;
    const total = 3 * n;
    const s = cenarioGrande(n);
    zerarEstatisticasTabelaFerros();
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros()).toEqual({ geracoes: total, reusos: 0 });

    // Selecionar/redesenhar sem mudança reaproveita tudo.
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros()).toEqual({ geracoes: total, reusos: total });

    // Mover uma viga: regenera a viga e só a laje que ela toca (o pilar não depende da viga).
    let antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['v0'], transform: { kind: 'translate', d: { x: 0, y: 0.1 } } });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(2);
    expect(estatisticasTabelaFerros().reusos - antes.reusos).toBe(total - 2);

    // Mover um pilar: regenera o pilar, a laje e a viga que o tocam; as outras células ficam em cache.
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['p1'], transform: { kind: 'translate', d: { x: 0, y: 0.1 } } });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(3);
    expect(estatisticasTabelaFerros().reusos - antes.reusos).toBe(total - 3);

    // Girar, espelhar e copiar uma viga: só os elementos daquela célula (e a cópia) entram de novo.
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['v2'], transform: { kind: 'rotate', about: { x: 22, y: 2 }, angle: Math.PI / 2 } });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(2);
    expect(estatisticasTabelaFerros().reusos - antes.reusos).toBe(total - 2);

    antes = estatisticasTabelaFerros();
    s.exec({ type: 'transform', ids: ['v3'], transform: { kind: 'mirror', a: { x: 0, y: 2 }, b: { x: 1, y: 2 } } });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(2);
    expect(estatisticasTabelaFerros().reusos - antes.reusos).toBe(total - 2);

    antes = estatisticasTabelaFerros();
    s.exec({
      type: 'transform',
      ids: ['v4'],
      transform: { kind: 'translate', d: { x: 0, y: 0 } },
      copy: { idMap: { v4: 'v4copy' } },
    });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(2);
    expect(estatisticasTabelaFerros().reusos - antes.reusos).toBe(total - 1);

    // Editar a laje (com a cópia da viga ainda sobre ela): regenera a laje e as duas vigas que a tocam, mas não o pilar.
    const totalComCopia = total + 1;
    antes = estatisticasTabelaFerros();
    s.exec({ type: 'updateElements', ids: ['l4'], patch: { heightOffset: 0.05 } });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(3);
    expect(estatisticasTabelaFerros().reusos - antes.reusos).toBe(totalComCopia - 3);

    // Inserir uma viga longe de todas as lajes/pilares: só ela é gerada.
    antes = estatisticasTabelaFerros();
    s.exec({
      type: 'addBeam',
      beam: makeBeam({ id: 'v_longe', typeId: 'bt_conc_20x50', levelId: 'lv_1', a: { x: 5000, y: 0 }, b: { x: 5004, y: 0 }, marca: 'VLONGE' }),
    });
    tabelaFerrosDoProjeto(s.project);
    expect(estatisticasTabelaFerros().geracoes - antes.geracoes).toBe(1);
    expect(estatisticasTabelaFerros().reusos - antes.reusos).toBe(totalComCopia);
  });

  it('teto de tempo folgado para montar e reconsultar 120 elementos estruturais', () => {
    const s = cenarioGrande(40);
    zerarEstatisticasTabelaFerros();
    const t0 = performance.now();
    const t = tabelaFerrosDoProjeto(s.project);
    const frio = performance.now() - t0;
    expect(t.linhas.length).toBeGreaterThanOrEqual(120);
    const t1 = performance.now();
    for (let i = 0; i < 10; i++) tabelaFerrosDoProjeto(s.project);
    const quente = (performance.now() - t1) / 10;
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] viga/laje/pilar 40 células (120 elementos): frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(2)} ms`);
    expect(frio).toBeLessThan(8000);
    expect(quente).toBeLessThan(100);
    expect(estatisticasTabelaFerros()).toMatchObject({ geracoes: 120 });
  }, 60_000);
});
