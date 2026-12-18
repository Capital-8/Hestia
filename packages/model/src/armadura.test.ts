import { describe, expect, it } from 'vitest';
import {
  ARMADURA_LIMITS,
  acumularResumoArmadura,
  applyCommand,
  comprimentoPolilinha3D,
  createEmptyProject,
  footingOutlineIssue,
  footingPolygon,
  gerarArmaduraEstrutural,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makeSlab,
  makeWall,
  normalizarArmadura,
  pesoAcoKgPorMetro,
  resumoArmaduraProjeto,
  somarMetrosAco,
  somarPesoAco,
  transformFooting,
  validarArmadura,
  type ArmaduraDef,
  type Project,
} from './index.ts';

const expectFinitePoints = (pontos: [number, number, number][]): void => {
  expect(pontos.length).toBeGreaterThanOrEqual(2);
  for (const p of pontos) {
    expect(p).toHaveLength(3);
    expect(p.every((v) => Number.isFinite(v))).toBe(true);
  }
};

describe('armadura: validação, normalização e peso do aço', () => {
  it('pesoAcoKgPorMetro usa 7850 kg/m³ (Ø10 ≈ 0,617 kg/m)', () => {
    expect(pesoAcoKgPorMetro(10)).toBeCloseTo(0.616537, 5);
    expect(pesoAcoKgPorMetro(10)).toBeCloseTo(0.617, 2);
    expect(pesoAcoKgPorMetro(8)).toBeCloseTo((Math.PI * 0.008 ** 2 * 7850) / 4, 12);
    expect(pesoAcoKgPorMetro(12.5)).toBeCloseTo((Math.PI * 0.0125 ** 2 * 7850) / 4, 12);
    expect(pesoAcoKgPorMetro(0)).toBe(0);
    expect(pesoAcoKgPorMetro(Number.NaN)).toBe(0);
  });

  it('validarArmadura aceita regras válidas e devolve issues legíveis para inválidas', () => {
    const boa: ArmaduraDef = { papel: 'malha', direcao: 'vertical', face: 'A', bitolaMm: 8, espacamentoCm: 20 };
    expect(validarArmadura([boa])).toEqual([]);
    expect(validarArmadura(undefined)).toEqual([]);
    expect(validarArmadura([])).toEqual([]);

    expect(validarArmadura('x', 'teste')[0]).toContain('teste');
    expect(validarArmadura([{ ...boa, papel: 'invalido' as never }]).join(' ')).toContain('papel');
    expect(validarArmadura([{ ...boa, bitolaMm: 3 }]).join(' ')).toContain('bitolaMm');
    expect(validarArmadura([{ ...boa, bitolaMm: 41 }]).join(' ')).toContain('bitolaMm');
    expect(validarArmadura([{ ...boa, espacamentoCm: 4 }]).join(' ')).toContain('espacamentoCm');
    expect(validarArmadura([{ ...boa, espacamentoCm: 51 }]).join(' ')).toContain('espacamentoCm');
    expect(validarArmadura([{ ...boa, recobrimentoMm: 5 }]).join(' ')).toContain('recobrimentoMm');
    expect(validarArmadura([{ ...boa, recobrimentoMm: 120 }]).join(' ')).toContain('recobrimentoMm');
    expect(validarArmadura([{ ...boa, quantidade: 1.5 }]).join(' ')).toContain('quantidade');
    expect(validarArmadura([{ ...boa, zonas: [{ de: 2, ate: 1 }] }]).join(' ')).toContain('ate');
    expect(validarArmadura([{ ...boa, zonas: Array.from({ length: ARMADURA_LIMITS.maxZonas + 1 }, () => ({})) }]).join(' ')).toContain('zonas');
    expect(validarArmadura(Array.from({ length: ARMADURA_LIMITS.maxRegras + 1 }, () => boa)).join(' ')).toContain('máximo');
  });

  it('normalizarArmadura aplica padrões e lança erro legível em lista inválida', () => {
    const norm = normalizarArmadura([{ papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 }]);
    expect(norm[0]).toMatchObject({ recobrimentoMm: 25, material: 'CA-50' });
    expect(() => normalizarArmadura([{ papel: 'estribo', bitolaMm: 2 }] as never, 'meu tipo')).toThrow(/meu tipo/);
    expect(() => normalizarArmadura('não')).toThrow(/lista/);
  });

  it('helpers de soma e resumo agregam por bitola e por papel', () => {
    const barras = [
      { id: 'b1', papel: 'longitudinal' as const, bitolaMm: 10, material: 'CA-50', pontos: [[0, 0, 0], [1, 0, 0]] as [number, number, number][], comprimentoM: 1, pesoKg: pesoAcoKgPorMetro(10) },
      { id: 'b2', papel: 'estribo' as const, bitolaMm: 8, material: 'CA-50', pontos: [[0, 0, 0], [2, 0, 0]] as [number, number, number][], comprimentoM: 2, pesoKg: 2 * pesoAcoKgPorMetro(8) },
    ];
    expect(comprimentoPolilinha3D([[0, 0, 0], [3, 4, 0]])).toBeCloseTo(5, 12);
    expect(somarMetrosAco(barras)).toBeCloseTo(3, 12);
    expect(somarPesoAco(barras)).toBeCloseTo(pesoAcoKgPorMetro(10) + 2 * pesoAcoKgPorMetro(8), 12);
    const r = acumularResumoArmadura(barras);
    expect(r.pesoTotalKg).toBeCloseTo(pesoAcoKgPorMetro(10) + 2 * pesoAcoKgPorMetro(8), 12);
    expect(r.porBitola['10']?.metros).toBeCloseTo(1, 12);
    expect(r.porBitola['8']?.metros).toBeCloseTo(2, 12);
    expect(r.porPapel.longitudinal?.metros).toBeCloseTo(1, 12);
    expect(r.porPapel.estribo?.metros).toBeCloseTo(2, 12);
  });
});

describe('armadura: pilar', () => {
  it('gera longitudinais no perímetro e estribos fechados ao longo da altura, com peso coerente', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.columnTypes!['ct_conc_20x40']!,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_20x40'] = tipo;
    const col = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3 }), order: 1 };
    p.elements.c1 = col;

    const r = gerarArmaduraEstrutural(p, col, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    const estribos = r.barras.filter((b) => b.papel === 'estribo');
    expect(longs).toHaveLength(4);
    expect(estribos).toHaveLength(16);
    expect(r.barras).toHaveLength(20);
    for (const b of longs) {
      expectFinitePoints(b.pontos);
      expect(b.comprimentoM).toBeCloseTo(2.95, 9);
      expect(b.pontos[0]![2]).toBeCloseTo(0.025, 9);
      expect(b.pontos[1]![2]).toBeCloseTo(2.975, 9);
      expect(b.pesoKg).toBeCloseTo(b.comprimentoM * pesoAcoKgPorMetro(12.5), 9);
    }
    for (const b of estribos) {
      expectFinitePoints(b.pontos);
      expect(b.pontos[0]).toEqual(b.pontos[b.pontos.length - 1]);
      // (0,20−0,05)×(0,40−0,05) = 0,15×0,35 -> perímetro 1,0 m
      expect(b.comprimentoM).toBeCloseTo(1.0, 9);
      expect(b.pontos[0]![2]).toBeGreaterThanOrEqual(0.025 - 1e-9);
      expect(b.pontos[0]![2]).toBeLessThanOrEqual(2.975 + 1e-9);
    }
    const somaPesos = r.barras.reduce((s, b) => s + b.pesoKg, 0);
    expect(r.resumo.pesoTotalKg).toBeCloseTo(somaPesos, 9);
    expect(r.resumo.porBitola['12.5']?.metros).toBeCloseTo(4 * 2.95, 9);
    expect(r.resumo.porBitola['8']?.metros).toBeCloseTo(16, 9);
    expect(r.resumo.porPapel.estribo?.metros).toBeCloseTo(16, 9);
    expect(resumoArmaduraProjeto(p).pesoTotalKg).toBeCloseTo(r.resumo.pesoTotalKg, 9);
  });

  it('respeita zonas de espaçamento dos estribos', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.columnTypes!['ct_conc_20x40']!,
      armadura: [
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20, zonas: [{ de: 0, ate: 1, espacamentoCm: 10 }, { de: 1, ate: 3 }] },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_20x40'] = tipo;
    const col = { ...makeColumn({ id: 'cz', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const r = gerarArmaduraEstrutural(p, col, tipo);
    const zs = r.barras.map((b) => b.pontos[0]![2]).sort((a, b) => a - b);
    expect(zs.length).toBeGreaterThan(16);
    for (let i = 1; i < zs.length; i++) {
      const gap = zs[i]! - zs[i - 1]!;
      const meio = (zs[i]! + zs[i - 1]!) / 2;
      expect(gap).toBeLessThanOrEqual((meio < 1 ? 10 : 20) / 100 + 1e-9);
    }
    expect(zs.filter((z) => z >= 1 && z < 1.15).length).toBeGreaterThan(0);
  });

  it('sem regra no tipo devolve vazio com aviso e não lança', () => {
    const p = createEmptyProject();
    const col = { ...makeColumn({ id: 'c0', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    const r = gerarArmaduraEstrutural(p, col, p.columnTypes!['ct_conc_20x40']!);
    expect(r.barras).toEqual([]);
    expect(r.avisos.length).toBeGreaterThan(0);
    expect(r.resumo.pesoTotalKg).toBe(0);
    const r2 = gerarArmaduraEstrutural(p, null, undefined);
    expect(r2.barras).toEqual([]);
    expect(r2.avisos.length).toBeGreaterThan(0);
  });
});

describe('armadura: viga', () => {
  it('gera longitudinais superior/inferior paralelas ao eixo e estribos perpendiculares', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.beamTypes!['bt_conc_15x40']!,
      armadura: [
        { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
        { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.beamTypes!['bt_conc_15x40'] = tipo;
    const beam = { ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    p.elements.b1 = beam;
    const r = gerarArmaduraEstrutural(p, beam, tipo);
    expect(r.avisos).toEqual([]);
    const inf = r.barras.filter((b) => b.papel === 'longitudinal' && b.face === 'inferior');
    const sup = r.barras.filter((b) => b.papel === 'longitudinal' && b.face === 'superior');
    const est = r.barras.filter((b) => b.papel === 'estribo');
    expect(inf).toHaveLength(2);
    expect(sup).toHaveLength(2);
    expect(est).toHaveLength(21);
    for (const b of [...inf, ...sup]) {
      expectFinitePoints(b.pontos);
      expect(b.pontos[0]![0]).toBeCloseTo(0.025, 9);
      expect(b.pontos[1]![0]).toBeCloseTo(3.975, 9);
      expect(b.comprimentoM).toBeCloseTo(3.95, 9);
      expect(b.pontos[0]![1]).toBeGreaterThanOrEqual(-0.05 - 1e-9);
      expect(b.pontos[0]![1]).toBeLessThanOrEqual(0.05 + 1e-9);
    }
    for (const b of inf) expect(b.pontos[0]![2]).toBeCloseTo(-0.375, 9);
    for (const b of sup) expect(b.pontos[0]![2]).toBeCloseTo(-0.025, 9);
    for (const b of est) {
      expectFinitePoints(b.pontos);
      expect(b.pontos[0]).toEqual(b.pontos[b.pontos.length - 1]);
      // (0,10)×(0,35) = 0,9 m de perímetro
      expect(b.comprimentoM).toBeCloseTo(0.9, 9);
    }
    expect(r.resumo.pesoTotalKg).toBeCloseTo(r.barras.reduce((s, b) => s + b.pesoKg, 0), 9);
  });

  it('viga curva (sag) gera longitudinal amostrada ao longo do arco', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.beamTypes!['bt_conc_15x40']!,
      armadura: [{ papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 1 }] as ArmaduraDef[],
    };
    p.beamTypes!['bt_conc_15x40'] = tipo;
    const beam = { ...makeBeam({ id: 'bc', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, sag: 0.4 }), order: 1 };
    const r = gerarArmaduraEstrutural(p, beam, tipo);
    expect(r.barras).toHaveLength(1);
    expect(r.barras[0]!.pontos.length).toBeGreaterThan(2);
    expect(r.barras[0]!.comprimentoM).toBeGreaterThan(4);
    expectFinitePoints(r.barras[0]!.pontos);
  });
});

describe('armadura: parede estrutural', () => {
  const paredeArmada = (): { p: Project; tipoId: string } => {
    const p = createEmptyProject();
    const base = p.wallTypes['wt_conc15']!;
    const armadura: ArmaduraDef[] = [
      { papel: 'malha', direcao: 'vertical', face: 'A', bitolaMm: 8, espacamentoCm: 20 },
      { papel: 'malha', direcao: 'vertical', face: 'B', bitolaMm: 8, espacamentoCm: 20 },
      { papel: 'malha', direcao: 'horizontal', face: 'ambas', bitolaMm: 8, espacamentoCm: 20 },
      { papel: 'conector', direcao: 'normal', bitolaMm: 6, quantidade: 4 },
      { papel: 'borda', bitolaMm: 10 },
    ];
    p.wallTypes['wt_conc15'] = { ...base, estrutural: true, armadura };
    return { p, tipoId: 'wt_conc15' };
  };

  it('gera malha vertical nas faces A e B separadas, malha horizontal, conectores e bordas', () => {
    const { p, tipoId } = paredeArmada();
    const w = { ...makeWall({ id: 'w1', typeId: tipoId, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }), order: 1 };
    p.elements.w1 = w;
    const r = gerarArmaduraEstrutural(p, w, p.wallTypes[tipoId]!);
    expect(r.avisos).toEqual([]);
    const malhas = r.barras.filter((b) => b.papel === 'malha');
    const vertA = malhas.filter((b) => b.face === 'A' && Math.abs(b.pontos[0]![2] - b.pontos[1]![2]) > 0.5);
    const vertB = malhas.filter((b) => b.face === 'B' && Math.abs(b.pontos[0]![2] - b.pontos[1]![2]) > 0.5);
    expect(vertA).toHaveLength(21);
    expect(vertB).toHaveLength(21);
    // wt_conc15 tem 0,184 m totais (0,15 de concreto + acabamentos); recobrimento 2,5 cm -> faces em y = ±0,067
    const face = 0.184 / 2 - 0.025;
    for (const b of vertA) {
      expect(b.pontos[0]![1]).toBeCloseTo(face, 9);
      expect(b.comprimentoM).toBeCloseTo(2.95, 9);
    }
    for (const b of vertB) {
      expect(b.pontos[0]![1]).toBeCloseTo(-face, 9);
      expect(b.comprimentoM).toBeCloseTo(2.95, 9);
    }
    const horizontais = malhas.filter((b) => Math.abs(b.pontos[0]![2] - b.pontos[b.pontos.length - 1]![2]) < 1e-9);
    expect(horizontais).toHaveLength(32);
    expect(horizontais.filter((b) => b.face === 'A')).toHaveLength(16);
    expect(horizontais.filter((b) => b.face === 'B')).toHaveLength(16);

    const conector = r.barras.filter((b) => b.papel === 'conector');
    expect(conector).toHaveLength(4);
    for (const b of conector) {
      expectFinitePoints(b.pontos);
      expect(b.pontos[0]![1]).toBeCloseTo(-face, 9);
      expect(b.pontos[1]![1]).toBeCloseTo(face, 9);
      expect(b.comprimentoM).toBeCloseTo(2 * face, 9);
    }
    const borda = r.barras.filter((b) => b.papel === 'borda');
    expect(borda).toHaveLength(4);
    for (const b of r.barras) expectFinitePoints(b.pontos);
    expect(r.resumo.pesoTotalKg).toBeGreaterThan(0);
  });

  it('não gera malha em tipo não marcado como estrutural, mesmo com regras', () => {
    const p = createEmptyProject();
    const base = p.wallTypes['wt_conc15']!;
    p.wallTypes['wt_conc15'] = { ...base, armadura: [{ papel: 'malha', direcao: 'vertical', bitolaMm: 8, espacamentoCm: 20 }] };
    const w = { ...makeWall({ id: 'w2', typeId: 'wt_conc15', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }), order: 1 };
    const r = gerarArmaduraEstrutural(p, w, p.wallTypes['wt_conc15']!);
    expect(r.barras).toEqual([]);
    expect(r.avisos.join(' ')).toContain('estrutural');
  });
});

describe('armadura: laje e piso', () => {
  it('gera malha inferior x/y recortada no contorno da laje com z na face inferior', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.slabTypes['ls_mac12']!,
      estrutural: true,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.slabTypes['ls_mac12'] = tipo;
    const slab = {
      ...makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', heightOffset: 0.3, boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }),
      order: 1,
    };
    p.elements.s1 = slab;
    const r = gerarArmaduraEstrutural(p, slab, tipo);
    expect(r.avisos).toEqual([]);
    const xs = r.barras.filter((b) => Math.abs(b.pontos[0]![0] - b.pontos[1]![0]) > 0.5);
    const ys = r.barras.filter((b) => Math.abs(b.pontos[0]![1] - b.pontos[1]![1]) > 0.5);
    expect(xs).toHaveLength(16);
    expect(ys).toHaveLength(21);
    for (const b of r.barras) {
      expectFinitePoints(b.pontos);
      expect(b.comprimentoM).toBeCloseTo(xs.includes(b) ? 3.95 : 2.95, 9);
      for (const pt of b.pontos) {
        expect(pt[0]).toBeGreaterThanOrEqual(0.025 - 1e-9);
        expect(pt[0]).toBeLessThanOrEqual(3.975 + 1e-9);
        expect(pt[1]).toBeGreaterThanOrEqual(0.025 - 1e-9);
        expect(pt[1]).toBeLessThanOrEqual(2.975 + 1e-9);
        expect(pt[2]).toBeCloseTo(0.205, 9);
      }
      expect(b.face).toBe('inferior');
    }
    expect(r.resumo.pesoTotalKg).toBeGreaterThan(0);
  });

  it('recorta a malha em torno de furos (segmentos não atravessam o furo)', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.slabTypes['ls_mac12']!,
      estrutural: true,
      armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 }] as ArmaduraDef[],
    };
    p.slabTypes['ls_mac12'] = tipo;
    const slab = {
      ...makeSlab({
        id: 'sf', typeId: 'ls_mac12', levelId: 'lv_0', heightOffset: 0.3,
        boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
        holes: [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }]],
      }),
      order: 1,
    };
    const r = gerarArmaduraEstrutural(p, slab, tipo);
    expect(r.barras.length).toBeGreaterThan(16);
    for (const b of r.barras) {
      const mid = [0, 1, 2].map((k) => (b.pontos[0]![k]! + b.pontos[1]![k]!) / 2);
      const noFuro = mid[0]! > 1 && mid[0]! < 2 && mid[1]! > 1 && mid[1]! < 2;
      expect(noFuro).toBe(false);
    }
  });

  it('piso estrutural gera malha com quantidade e respeita a espessura do tipo', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.floorTypes['ft_laje12']!,
      estrutural: true,
      armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, quantidade: 3 }] as ArmaduraDef[],
    };
    p.floorTypes['ft_laje12'] = tipo;
    const floor = { ...makeFloor({ id: 'fl1', typeId: 'ft_laje12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }] }), order: 1 };
    const r = gerarArmaduraEstrutural(p, floor, tipo);
    expect(r.barras).toHaveLength(3);
    for (const b of r.barras) {
      expectFinitePoints(b.pontos);
      expect(b.comprimentoM).toBeCloseTo(1.95, 9);
      expect(b.pontos[0]![2]).toBeCloseTo(-0.15 + 0.025, 9);
    }
  });
});

describe('armadura: sapata e outline livre', () => {
  it('gera malha inferior x/y no contorno e arranque vertical no pilar associado', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.footingTypes!['ft_iso_100x100']!,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
        { papel: 'arranque', bitolaMm: 10, quantidade: 4 },
      ] as ArmaduraDef[],
    };
    p.footingTypes!['ft_iso_100x100'] = tipo;
    const col = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const foot = { ...makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c1' }), order: 2 };
    p.elements.c1 = col;
    p.elements.f1 = foot;
    const r = gerarArmaduraEstrutural(p, foot, tipo);
    expect(r.avisos).toEqual([]);
    const malha = r.barras.filter((b) => b.papel === 'malha');
    const arranques = r.barras.filter((b) => b.papel === 'arranque');
    expect(malha).toHaveLength(12);
    expect(arranques).toHaveLength(4);
    for (const b of malha) {
      expectFinitePoints(b.pontos);
      expect(b.comprimentoM).toBeCloseTo(0.95, 9);
      expect(b.pontos[0]![2]).toBeCloseTo(-0.4 + 0.025, 9);
    }
    for (const b of arranques) {
      expectFinitePoints(b.pontos);
      expect(b.pontos[0]![2]).toBeCloseTo(-0.375, 9);
      expect(b.pontos[1]![2]).toBeCloseTo(3, 9);
      expect(b.pontos[0]![0]).toBeCloseTo(b.pontos[1]![0], 9);
      expect(b.pontos[0]![1]).toBeCloseTo(b.pontos[1]![1], 9);
    }
    expect(r.resumo.pesoTotalKg).toBeGreaterThan(0);
  });

  it('footingPolygon usa outline livre relativo a at antes de rotation, e transformFooting o mantém consistente', () => {
    const outline = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
    const f = makeFooting({ id: 'fo', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 10, y: 20 }, rotation: Math.PI / 2, outline });
    const poly = footingPolygon(f, { width: 1, length: 1 });
    expect(poly).toHaveLength(4);
    expect(poly[0]!.x).toBeCloseTo(10, 9);
    expect(poly[0]!.y).toBeCloseTo(21, 9);
    expect(poly[1]!.x).toBeCloseTo(9, 9);
    expect(poly[1]!.y).toBeCloseTo(20, 9);
    expect(poly[2]!.x).toBeCloseTo(10, 9);
    expect(poly[2]!.y).toBeCloseTo(19, 9);
    expect(poly[3]!.x).toBeCloseTo(11, 9);
    expect(poly[3]!.y).toBeCloseTo(20, 9);

    const f0 = makeFooting({ id: 'f0', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 2, y: 3 }, rotation: 0, outline: [{ x: 1, y: 2 }, { x: 0, y: 1 }, { x: -1, y: 0 }] });
    const mirrored = transformFooting({ ...f0, order: 1 }, { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } });
    expect(mirrored.outline).toEqual([{ x: 1, y: -2 }, { x: 0, y: -1 }, { x: -1, y: 0 }]);
    // O ponto original (2+1, 3+2)=(3,5) espelhado em y=0 vira (3,-5) e o transformado deve dar o mesmo.
    const world = footingPolygon(mirrored, { width: 1, length: 1 })[0]!;
    expect(world.x).toBeCloseTo(3, 9);
    expect(world.y).toBeCloseTo(-5, 9);

    const p = createEmptyProject();
    p.elements.f0 = { ...f0, order: 1 };
    applyCommand(p, { type: 'transform', ids: ['f0'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } });
    expect(p.elements.f0!.kind === 'footing' && p.elements.f0.outline?.[0]).toEqual({ x: 1, y: -2 });
  });

  it('footingOutlineIssue valida pontos finitos, simples, área não nula e quantidade mínima', () => {
    expect(footingOutlineIssue([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }])).toBeNull();
    expect(footingOutlineIssue([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toMatch(/3 pontos/);
    expect(footingOutlineIssue([{ x: 0, y: 0 }, { x: 1, y: Number.NaN }, { x: 0, y: 1 }])).toMatch(/inválido/);
    expect(footingOutlineIssue([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 1, y: 0 }])).toMatch(/cruza/);
    expect(footingOutlineIssue([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }])).toMatch(/área nula/);
  });

  it('malha de sapata com outline livre respeita o polígono', () => {
    const p = createEmptyProject();
    const tipo = { ...p.footingTypes!['ft_iso_100x100']!, armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, quantidade: 3 }] as ArmaduraDef[] };
    p.footingTypes!['ft_iso_100x100'] = tipo;
    const foot = {
      ...makeFooting({
        id: 'fo2', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 },
        outline: [{ x: -0.6, y: -0.4 }, { x: 0.6, y: -0.4 }, { x: 0.6, y: 0.4 }, { x: -0.6, y: 0.4 }],
      }),
      order: 1,
    };
    const r = gerarArmaduraEstrutural(p, foot, tipo);
    expect(r.barras).toHaveLength(3);
    for (const b of r.barras) {
      expectFinitePoints(b.pontos);
      expect(b.comprimentoM).toBeCloseTo(1.15, 9);
      expect(Math.abs(b.pontos[0]![0])).toBeLessThanOrEqual(0.6);
      expect(Math.abs(b.pontos[0]![1])).toBeLessThanOrEqual(0.4);
    }
  });

  it('resumoArmaduraProjeto ignora elementos sem regras e agrega os demais', () => {
    const p = createEmptyProject();
    const tipo = { ...p.columnTypes!['ct_conc_20x40']!, armadura: [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 }] as ArmaduraDef[] };
    p.columnTypes!['ct_conc_20x40'] = tipo;
    p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    p.elements.c2 = { ...makeColumn({ id: 'c2', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 4, y: 0 }, height: 3 }), order: 2 };
    const r = resumoArmaduraProjeto(p);
    expect(r.porBitola['12.5']?.metros).toBeCloseTo(4 * 2.95, 9);
    expect(r.porPapel.longitudinal?.metros).toBeCloseTo(4 * 2.95, 9);
    expect(r.pesoTotalKg).toBeCloseTo(4 * 2.95 * pesoAcoKgPorMetro(12.5), 9);
    expect(resumoArmaduraProjeto(createEmptyProject())).toEqual({ pesoTotalKg: 0, porBitola: {}, porPapel: {} });
  });
});
