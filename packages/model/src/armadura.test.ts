import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARMADURA_DOBRAS,
  ARMADURA_LIMITS,
  acumularResumoArmadura,
  applyCommand,
  comprimentoPolilinha3D,
  createEmptyProject,
  DEFAULT_PILE_TYPES,
  footingOutlineIssue,
  footingPolygon,
  footingShapeDims,
  gerarArmaduraEstrutural,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makeSlab,
  makeWall,
  migrateProject,
  normalizarArmadura,
  pesoAcoKgPorMetro,
  raioDobraCentroM,
  comprimentoRetoGanchoM,
  resumoArmaduraProjeto,
  somarMetrosAco,
  somarPesoAco,
  transformFooting,
  validarArmadura,
  type ArmaduraBarra,
  type ArmaduraDef,
  type ArmaduraGerada,
  type FootingType,
  type Project,
} from './index.ts';

const expectFinitePoints = (pontos: [number, number, number][]): void => {
  expect(pontos.length).toBeGreaterThanOrEqual(2);
  for (const p of pontos) {
    expect(p).toHaveLength(3);
    expect(p.every((v) => Number.isFinite(v))).toBe(true);
  }
};

/** Confere os metadados aditivos e a coerência de comprimento/peso de uma barra gerada. */
const conferirBarra = (b: ArmaduraBarra): void => {
  expectFinitePoints(b.pontos);
  expect(b.comprimentoM).toBeCloseTo(comprimentoPolilinha3D(b.pontos), 9);
  expect(b.comprimentoCorteM).toBeCloseTo(b.comprimentoM, 12);
  expect(b.pesoKg).toBeCloseTo(b.comprimentoCorteM! * pesoAcoKgPorMetro(b.bitolaMm), 9);
  expect(b.diametroM).toBeCloseTo(b.bitolaMm / 1000, 12);
  expect(b.raioM).toBeCloseTo(b.bitolaMm / 2000, 12);
  expect(Array.isArray(b.ganchos)).toBe(true);
  for (const g of b.ganchos!) {
    expect(g.anguloGraus).toBeGreaterThan(0);
    expect(g.comprimentoRetoM).toBeGreaterThanOrEqual(0);
    expect(g.raioDobraM).toBeGreaterThan(0);
  }
};

/** Interpola o ponto da polilinha que cruza o plano `axisIndex = valor` (para obter a seção da barra). */
const cruzarPlano = (pontos: readonly [number, number, number][], axisIndex: 0 | 1 | 2, valor: number): [number, number, number] => {
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    const va = a[axisIndex]! - valor;
    const vb = b[axisIndex]! - valor;
    if (Math.abs(va) < 1e-9) return a;
    if (va * vb <= 0 && Math.abs(b[axisIndex]! - a[axisIndex]!) > 1e-12) {
      const t = (valor - a[axisIndex]!) / (b[axisIndex]! - a[axisIndex]!);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  }
  throw new Error(`A polilinha não cruza o plano ${axisIndex}=${valor}.`);
};

const distanciaEntre = (a: [number, number, number], b: [number, number, number]): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Dois segmentos 2D se cruzam propriamente (sem contar toque/adjacência). */
const segmentosCruzam2D = (
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): boolean => {
  const orient = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }): number =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return orient(a, b, c) * orient(a, b, d) < -1e-14 && orient(c, d, a) * orient(c, d, b) < -1e-14;
};

const facePts = (
  barras: readonly ArmaduraBarra[],
  face: string,
  camada: number | undefined,
): Array<[number, number, number]> =>
  barras
    .filter((b) => b.face === face && (camada === undefined || b.camada === camada))
    .map((b) => cruzarPlano(b.pontos, 2, 1.5));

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
    // Campos aditivos opcionais: gancho, forma e camada.
    expect(validarArmadura([{ ...boa, gancho: 135, forma: 'malha', camada: 1 }])).toEqual([]);
    expect(validarArmadura([{ ...boa, gancho: 'reta', forma: 'u', camada: 0 }])).toEqual([]);
    expect(validarArmadura([{ ...boa, gancho: '90' }])).toEqual([]);
    expect(validarArmadura([{ ...boa, gancho: 45 }]).join(' ')).toContain('gancho');
    expect(validarArmadura([{ ...boa, forma: 'invalida' as never }]).join(' ')).toContain('forma');
    expect(validarArmadura([{ ...boa, camada: -1 }]).join(' ')).toContain('camada');
    expect(validarArmadura([{ ...boa, camada: 1.5 }]).join(' ')).toContain('camada');
    expect(validarArmadura([{ ...boa, camada: ARMADURA_LIMITS.camadaMax + 1 }]).join(' ')).toContain('camada');
    expect(validarArmadura([{ ...boa, folgaCamadaMm: 0 }])).toEqual([]);
    expect(validarArmadura([{ ...boa, folgaCamadaMm: -1 }]).join(' ')).toContain('folgaCamadaMm');
    expect(validarArmadura([{ ...boa, folgaCamadaMm: ARMADURA_LIMITS.folgaCamadaMaxMm + 1 }]).join(' ')).toContain('folgaCamadaMm');
    for (const face of ['C', 'D', 'cantos', 'lateralA', 'lateralB', 'laterais'] as const) {
      expect(validarArmadura([{ ...boa, face }])).toEqual([]);
    }
  });

  it('normalizarArmadura aplica padrões e lança erro legível em lista inválida', () => {
    const norm = normalizarArmadura([{ papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 }]);
    expect(norm[0]).toMatchObject({ recobrimentoMm: 25, material: 'CA-50' });
    const norm2 = normalizarArmadura([{ papel: 'estribo', bitolaMm: 8, espacamentoCm: 20, gancho: 135, forma: 'estribo', camada: 2 }]);
    expect(norm2[0]).toMatchObject({ gancho: 135, forma: 'estribo', camada: 2 });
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
      // Superfície no cobrimento: z = 25 mm + raio 6,25 mm nas duas pontas.
      expect(b.comprimentoM).toBeCloseTo(3 - 2 * (0.025 + 0.00625), 9);
      expect(b.pontos[0]![2]).toBeCloseTo(0.03125, 9);
      expect(b.pontos[b.pontos.length - 1]![2]).toBeCloseTo(2.96875, 9);
      expect(b.pesoKg).toBeCloseTo(b.comprimentoCorteM! * pesoAcoKgPorMetro(12.5), 9);
      expect(b.diametroM).toBeCloseTo(0.0125, 12);
      expect(b.raioM).toBeCloseTo(0.00625, 12);
      expect(b.ganchos).toEqual([]);
    }
    for (const b of estribos) {
      expectFinitePoints(b.pontos);
      // Estribo com cantos arredondados + gancho 135°: caminho maior que o perímetro simples (retângulo 0,142×0,342 = 0,968 m).
      expect(b.comprimentoM).toBeGreaterThan(0.968);
      expect(b.comprimentoM).toBeCloseTo(1.0753, 2);
      expect(b.pontos[0]).not.toEqual(b.pontos[b.pontos.length - 1]);
      expect(b.ganchos).toHaveLength(2);
      for (const g of b.ganchos!) {
        expect(g.anguloGraus).toBe(135);
        expect(g.comprimentoRetoM).toBeCloseTo(5 * 0.008, 9);
        expect(g.raioDobraM).toBeCloseTo(2.5 * 0.008, 12);
      }
      expect(b.pontos[0]![2]).toBeGreaterThanOrEqual(0.029 - 1e-9);
      expect(b.pontos[0]![2]).toBeLessThanOrEqual(2.971 + 1e-9);
    }
    const somaPesos = r.barras.reduce((s, b) => s + b.pesoKg, 0);
    expect(r.resumo.pesoTotalKg).toBeCloseTo(somaPesos, 9);
    expect(r.resumo.porBitola['12.5']?.metros).toBeCloseTo(4 * 2.9375, 9);
    const metrosEstribos = estribos.reduce((s, b) => s + b.comprimentoM, 0);
    expect(r.resumo.porBitola['8']?.metros).toBeCloseTo(metrosEstribos, 9);
    expect(r.resumo.porPapel.estribo?.metros).toBeCloseTo(metrosEstribos, 9);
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
    for (const b of inf) {
      expectFinitePoints(b.pontos);
      // Superfície no cobrimento: 25 mm + raio 8 mm nas pontas da viga.
      expect(b.pontos[0]![0]).toBeCloseTo(0.033, 9);
      expect(b.pontos[b.pontos.length - 1]![0]).toBeCloseTo(3.967, 9);
      expect(b.comprimentoM).toBeCloseTo(3.934, 9);
      expect(b.pontos[0]![2]).toBeCloseTo(-0.359, 9);
      // Duas barras separadas lateralmente dentro do estribo.
      expect(b.pontos[0]![1]).toBeGreaterThanOrEqual(-0.05 - 1e-9);
      expect(b.pontos[0]![1]).toBeLessThanOrEqual(0.05 + 1e-9);
    }
    for (const b of sup) {
      expectFinitePoints(b.pontos);
      expect(b.pontos[0]![0]).toBeCloseTo(0.03125, 9);
      expect(b.pontos[b.pontos.length - 1]![0]).toBeCloseTo(3.96875, 9);
      expect(b.comprimentoM).toBeCloseTo(3.9375, 9);
      expect(b.pontos[0]![2]).toBeCloseTo(-0.03925, 9);
    }
    expect(inf[0]!.pontos[0]![1]).not.toBeCloseTo(inf[1]!.pontos[0]![1]!, 3);
    expect(sup[0]!.pontos[0]![1]).not.toBeCloseTo(sup[1]!.pontos[0]![1]!, 3);
    for (const b of est) {
      expectFinitePoints(b.pontos);
      expect(b.comprimentoM).toBeGreaterThan(0.9);
      expect(b.ganchos).toHaveLength(2);
      expect(b.ganchos![0]!.anguloGraus).toBe(135);
      // Pontos dentro da seção com cobrimento pela superfície.
      for (const pt of b.pontos) {
        expect(pt[1]).toBeGreaterThanOrEqual(-0.046 - 1e-9);
        expect(pt[1]).toBeLessThanOrEqual(0.046 + 1e-9);
        expect(pt[2]).toBeGreaterThanOrEqual(-0.371 - 1e-9);
        expect(pt[2]).toBeLessThanOrEqual(-0.029 + 1e-9);
      }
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
    // wt_conc15 tem 0,184 m totais; cobrimento pela superfície: face - (2,5 cm + raio 4 mm) = 0,063 m.
    const faceVertical = 0.184 / 2 - 0.025 - 0.004;
    for (const b of vertA) {
      expect(b.pontos[0]![1]).toBeCloseTo(faceVertical, 9);
      expect(b.comprimentoM).toBeCloseTo(3 - 2 * 0.029, 9);
    }
    for (const b of vertB) {
      expect(b.pontos[0]![1]).toBeCloseTo(-faceVertical, 9);
      expect(b.comprimentoM).toBeCloseTo(3 - 2 * 0.029, 9);
    }
    const horizontais = malhas.filter((b) => Math.abs(b.pontos[0]![2] - b.pontos[b.pontos.length - 1]![2]) < 1e-9);
    expect(horizontais).toHaveLength(32);
    expect(horizontais.filter((b) => b.face === 'A')).toHaveLength(16);
    expect(horizontais.filter((b) => b.face === 'B')).toHaveLength(16);
    // Horizontal fica na camada interna (deslocada por Ø da vertical), sem atravessar a malha vertical.
    const faceHorizontal = 0.184 / 2 - 0.025 - 0.008 - 0.004;
    expect(faceHorizontal).toBeLessThan(faceVertical);
    for (const b of horizontais) {
      expect(b.face === 'A' ? b.pontos[0]![1] : -b.pontos[0]![1]).toBeCloseTo(faceHorizontal, 9);
      expect(b.comprimentoM).toBeCloseTo(4 - 2 * 0.029, 9);
    }

    const conector = r.barras.filter((b) => b.papel === 'conector');
    expect(conector).toHaveLength(4);
    const faceConector = 0.184 / 2 - 0.025 - 0.003;
    for (const b of conector) {
      expectFinitePoints(b.pontos);
      expect(b.pontos[0]![1]).toBeCloseTo(-faceConector, 9);
      expect(b.pontos[b.pontos.length - 1]![1]).toBeCloseTo(faceConector, 9);
      // Dobras/ganchos nas pontas: maior que a travessa reta e com dois ganchos de 90°.
      expect(b.comprimentoM).toBeGreaterThan(2 * faceConector);
      expect(b.ganchos).toHaveLength(2);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.ganchos![0]!.comprimentoRetoM).toBeCloseTo(10 * 0.006, 9);
      expect(b.pontos.length).toBeGreaterThan(4);
    }
    const borda = r.barras.filter((b) => b.papel === 'borda');
    expect(borda).toHaveLength(4);
    for (const b of borda) {
      expect(b.ganchos).toHaveLength(2);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.comprimentoM).toBeGreaterThan(2.9);
    }
    for (const b of r.barras) {
      expectFinitePoints(b.pontos);
      for (const pt of b.pontos) {
        const d = Math.min(pt[0], 4 - pt[0], pt[1] + 0.092, 0.092 - pt[1], pt[2], 3 - pt[2]);
        expect(d).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
      }
    }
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
    const isX = (b: (typeof r.barras)[number]): boolean => xs.includes(b);
    for (const b of r.barras) {
      expectFinitePoints(b.pontos);
      expect(b.comprimentoM).toBeCloseTo(isX(b) ? 4 - 2 * 0.029 : 3 - 2 * 0.029, 9);
      for (const pt of b.pontos) {
        expect(pt[0]).toBeGreaterThanOrEqual(0.029 - 1e-9);
        expect(pt[0]).toBeLessThanOrEqual(3.971 + 1e-9);
        expect(pt[1]).toBeGreaterThanOrEqual(0.029 - 1e-9);
        expect(pt[1]).toBeLessThanOrEqual(2.971 + 1e-9);
        // X externo em 0,18 + 0,029 = 0,209; Y interno deslocado por Ø8 -> 0,217 (camadas distintas).
        expect(pt[2]).toBeCloseTo(isX(b) ? 0.209 : 0.217, 9);
      }
      expect(b.face).toBe('inferior');
    }
    expect(xs[0]!.camada).toBe(0);
    expect(ys[0]!.camada).toBe(1);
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
      expect(b.comprimentoM).toBeCloseTo(2 - 2 * 0.029, 9);
      expect(b.pontos[0]![2]).toBeCloseTo(-0.15 + 0.025 + 0.004, 9);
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
      expect(b.comprimentoM).toBeCloseTo(1 - 2 * 0.03, 9);
      // X externo em -0,4 + 0,03 = -0,37; Y interno deslocado por Ø10 -> -0,36.
      const dirX = Math.abs(b.pontos[0]![0] - b.pontos[1]![0]) > 0.5;
      expect(b.pontos[0]![2]).toBeCloseTo(dirX ? -0.37 : -0.36, 9);
    }
    for (const b of arranques) {
      expectFinitePoints(b.pontos);
      // Pé apoia acima da malha inferior (topo em -0,355); superfície da barra em -0,355.
      expect(b.pontos[0]![2]).toBeCloseTo(-0.35, 9);
      const topo = b.pontos[b.pontos.length - 1]!;
      expect(topo[2]).toBeCloseTo(2.97, 9);
      // O trecho vertical chega ao topo do pilar.
      const penultimo = b.pontos[b.pontos.length - 2]!;
      expect(penultimo[0]).toBeCloseTo(topo[0], 9);
      expect(penultimo[1]).toBeCloseTo(topo[1], 9);
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.ganchos![0]!.comprimentoRetoM).toBeGreaterThan(0.01);
      // Pé horizontal desloca-se para fora do eixo vertical.
      expect(Math.hypot(b.pontos[0]![0] - topo[0], b.pontos[0]![1] - topo[1])).toBeGreaterThan(0.03);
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
      expect(b.comprimentoM).toBeCloseTo(1.2 - 2 * 0.03, 9);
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
    expect(r.porBitola['12.5']?.metros).toBeCloseTo(4 * 2.9375, 9);
    expect(r.porPapel.longitudinal?.metros).toBeCloseTo(4 * 2.9375, 9);
    expect(r.pesoTotalKg).toBeCloseTo(4 * 2.9375 * pesoAcoKgPorMetro(12.5), 9);
    expect(resumoArmaduraProjeto(createEmptyProject())).toEqual({ pesoTotalKg: 0, porBitola: {}, porPapel: {} });
  });
});

describe('armadura: geometria real (dobras, ganchos, camadas e cobrimento pela superfície)', () => {
  it('constantes de dobra/gancho seguem a regra didática (CA-50/CA-60, 90/135/180°)', () => {
    expect(raioDobraCentroM(8, 'CA-50')).toBeCloseTo(0.02, 12); // pino 4Ø -> eixo 2,5Ø
    expect(raioDobraCentroM(25, 'CA-50')).toBeCloseTo(0.075, 12); // >20 mm: pino 5Ø -> eixo 3Ø
    expect(raioDobraCentroM(8, 'CA-60')).toBeCloseTo(0.024, 12); // CA-60: pino 5Ø -> eixo 3Ø
    expect(raioDobraCentroM(25, 'CA-60')).toBeCloseTo(0.0875, 12); // CA-60 >20: pino 6Ø -> eixo 3,5Ø
    expect(comprimentoRetoGanchoM(10, 90)).toBeCloseTo(0.1, 12);
    expect(comprimentoRetoGanchoM(10, 135)).toBeCloseTo(0.05, 12);
    expect(comprimentoRetoGanchoM(10, 180)).toBeCloseTo(0.1, 12);
    expect(ARMADURA_DOBRAS.segmentosArco[90]).toBeGreaterThanOrEqual(4);
    expect(ARMADURA_DOBRAS.segmentosArco[180]).toBeLessThanOrEqual(8);
  });

  it('pilar: longitudinais sem sobreposição dentro do estribo arredondado, gancho 135° e gancho de extremidade opcional', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.columnTypes!['ct_conc_20x40']!,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 8, gancho: 90 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_20x40'] = tipo;
    const col = { ...makeColumn({ id: 'cg', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    p.elements.cg = col;
    const r = gerarArmaduraEstrutural(p, col, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    const estribos = r.barras.filter((b) => b.papel === 'estribo');
    expect(longs).toHaveLength(8);
    expect(estribos).toHaveLength(16);

    for (const b of r.barras) {
      conferirBarra(b);
      for (const pt of b.pontos) {
        const d = Math.min(0.1 - Math.abs(pt[0]), 0.2 - Math.abs(pt[1]), pt[2], 3 - pt[2]);
        expect(d).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
      }
    }

    // Longitudinais: posições na seção sem sobreposição (distância > soma dos raios).
    const posLong = longs.map((b) => {
      const pt = cruzarPlano(b.pontos, 2, 1.5);
      return [pt[0], pt[1], pt[2]] as [number, number, number];
    });
    for (let i = 0; i < posLong.length; i++) {
      for (let j = i + 1; j < posLong.length; j++) {
        expect(distanciaEntre(posLong[i]!, posLong[j]!)).toBeGreaterThan(longs[i]!.raioM! + longs[j]!.raioM! + 1e-4);
      }
    }
    for (const b of longs) {
      expect(b.ganchos).toHaveLength(2);
      for (const g of b.ganchos!) {
        expect(g.anguloGraus).toBe(90);
        expect(g.comprimentoRetoM).toBeCloseTo(10 * 0.0125, 9);
        expect(g.raioDobraM).toBeCloseTo(0.03125, 9);
      }
      expect(b.comprimentoM).toBeGreaterThan(2.9375);
      // Trecho reto do gancho de 90° nas duas extremidades.
      expect(distanciaEntre(b.pontos[0]!, b.pontos[1]!)).toBeCloseTo(10 * 0.0125, 9);
      const n = b.pontos.length;
      expect(distanciaEntre(b.pontos[n - 1]!, b.pontos[n - 2]!)).toBeCloseTo(10 * 0.0125, 9);
    }

    // Estribos: bbox envolve os longitudinais com folga >= Øest/2; arcos densificados e gancho 135° reto >= 5Ø.
    for (const est of estribos) {
      const xs = est.pontos.map((q) => q[0]);
      const ys = est.pontos.map((q) => q[1]);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      for (const pt of posLong) {
        expect(pt[0] - minX).toBeGreaterThanOrEqual(0.008 / 2 - 1e-6);
        expect(maxX - pt[0]).toBeGreaterThanOrEqual(0.008 / 2 - 1e-6);
        expect(pt[1] - minY).toBeGreaterThanOrEqual(0.008 / 2 - 1e-6);
        expect(maxY - pt[1]).toBeGreaterThanOrEqual(0.008 / 2 - 1e-6);
      }
      expect(est.pontos.length).toBeGreaterThan(8);
      expect(est.ganchos).toHaveLength(2);
      for (const g of est.ganchos!) {
        expect(g.anguloGraus).toBe(135);
        expect(g.comprimentoRetoM).toBeCloseTo(5 * 0.008, 9);
        expect(g.raioDobraM).toBeCloseTo(2.5 * 0.008, 9);
      }
      expect(distanciaEntre(est.pontos[0]!, est.pontos[1]!)).toBeCloseTo(5 * 0.008, 9);
      const m = est.pontos.length;
      expect(distanciaEntre(est.pontos[m - 1]!, est.pontos[m - 2]!)).toBeCloseTo(5 * 0.008, 9);
      // Comprimento maior que o perímetro simples do retângulo do estribo (bbox).
      expect(est.comprimentoM).toBeGreaterThan(2 * (maxX - minX + (maxY - minY)));
    }

    // Recobrimento padrão do tipo (quando a regra não define) e override da regra.
    const tipoRec = {
      ...tipo,
      recobrimentoMm: 40,
      armadura: [{ papel: 'longitudinal', bitolaMm: 10, quantidade: 4 }] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_20x40'] = tipoRec;
    const rRec = gerarArmaduraEstrutural(p, col, tipoRec);
    expect(rRec.avisos).toEqual([]);
    for (const b of rRec.barras) {
      expect(Math.min(...b.pontos.map((q) => q[2]))).toBeCloseTo(0.04 + 0.005, 9);
    }
    const tipoRecOverride = {
      ...tipoRec,
      armadura: [{ papel: 'longitudinal', bitolaMm: 10, quantidade: 4, recobrimentoMm: 30 }] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_20x40'] = tipoRecOverride;
    const rRec2 = gerarArmaduraEstrutural(p, col, tipoRecOverride);
    expect(rRec2.barras.length).toBeGreaterThan(0);
    for (const b of rRec2.barras) expect(Math.min(...b.pontos.map((q) => q[2]))).toBeCloseTo(0.03 + 0.005, 9);
  });

  it('pilar: faces A e B distribuem cada quantidade na própria face, sem sobreposição entre regras', () => {
    const p = createEmptyProject();
    const regras: ArmaduraDef[] = [
      { papel: 'longitudinal', direcao: 'vertical', face: 'A', bitolaMm: 12.5, quantidade: 3, recobrimentoMm: 25 },
      { papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25 },
      { papel: 'longitudinal', direcao: 'vertical', face: 'B', bitolaMm: 16, quantidade: 3, recobrimentoMm: 25 },
    ];
    const tipo = { ...p.columnTypes!['ct_conc_20x40']!, armadura: regras };
    p.columnTypes!['ct_conc_20x40'] = tipo;
    const col = { ...makeColumn({ id: 'cf', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    p.elements.cf = col;
    const r = gerarArmaduraEstrutural(p, col, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    expect(longs).toHaveLength(6);
    const faceA = longs.filter((b) => b.face === 'A');
    const faceB = longs.filter((b) => b.face === 'B');
    expect(faceA).toHaveLength(3);
    expect(faceB).toHaveLength(3);
    const cover = 0.025;
    const estD = 0.005;
    const xA = -(0.1 - cover - estD - 0.0125 / 2);
    const xB = 0.1 - cover - estD - 0.016 / 2;
    const pts = longs.map((b) => cruzarPlano(b.pontos, 2, 1.5));
    for (const b of faceA) {
      const q = cruzarPlano(b.pontos, 2, 1.5);
      expect(q[0]).toBeCloseTo(xA, 9);
    }
    for (const b of faceB) {
      const q = cruzarPlano(b.pontos, 2, 1.5);
      expect(q[0]).toBeCloseTo(xB, 9);
    }
    // Três alturas distintas em cada face (pontas + meio), recuadas dos cantos arredondados do estribo.
    const ysA = faceA.map((b) => cruzarPlano(b.pontos, 2, 1.5)[1]).sort((a, b) => a - b);
    const ysB = faceB.map((b) => cruzarPlano(b.pontos, 2, 1.5)[1]).sort((a, b) => a - b);
    const Rst = 2.5 * estD;
    const Cy = 0.2 - cover - estD / 2 - Rst;
    const maxRad = Math.max(0.0125 / 2, 0.016 / 2);
    const recuoA = 0.0125 / 2 + maxRad + 0.002;
    const recuoB = 0.016 / 2 + maxRad + 0.002;
    expect(ysA[0]).toBeCloseTo(-(Cy - recuoA), 9);
    expect(ysA[1]).toBeCloseTo(0, 9);
    expect(ysA[2]).toBeCloseTo(-ysA[0]!, 9);
    expect(ysB[0]).toBeCloseTo(-(Cy - recuoB), 9);
    expect(ysB[1]).toBeCloseTo(0, 9);
    expect(ysB[2]).toBeCloseTo(-ysB[0]!, 9);
    for (let i = 0; i < pts.length; i++) {
      conferirBarra(longs[i]!);
      for (let j = i + 1; j < pts.length; j++) {
        expect(distanciaEntre(pts[i]!, pts[j]!)).toBeGreaterThan(longs[i]!.raioM! + longs[j]!.raioM! + 1e-4);
      }
    }
    // Duas regras na mesma face não podem gerar barras sobrepostas: a segunda é descartada com aviso.
    const tipoDup = {
      ...tipo,
      armadura: [
        { papel: 'longitudinal', face: 'A', bitolaMm: 12.5, quantidade: 3, camada: 0 },
        { papel: 'longitudinal', face: 'A', bitolaMm: 12.5, quantidade: 3, camada: 0 },
        { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_20x40'] = tipoDup;
    const dup = gerarArmaduraEstrutural(p, col, tipoDup);
    expect(dup.barras.filter((b) => b.papel === 'longitudinal')).toHaveLength(3);
    expect(dup.avisos.join(' ')).toMatch(/sobreposição com outra regra/);
  });

  it('pilar: 4 faces A/B/C/D, cantos e camadas explícitas sem sobreposição', () => {
    const p = createEmptyProject();
    const regras: ArmaduraDef[] = [
      { papel: 'longitudinal', face: 'A', bitolaMm: 12.5, quantidade: 2, camada: 0 },
      { papel: 'longitudinal', face: 'A', bitolaMm: 10, quantidade: 2, camada: 1 },
      { papel: 'longitudinal', face: 'B', bitolaMm: 12.5, quantidade: 2 },
      { papel: 'longitudinal', face: 'C', bitolaMm: 12.5, quantidade: 2 },
      { papel: 'longitudinal', face: 'D', bitolaMm: 12.5, quantidade: 1 },
      { papel: 'longitudinal', face: 'cantos', bitolaMm: 16, quantidade: 4 },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
    ];
    const tipo = { ...p.columnTypes!['ct_conc_20x40']!, armadura: regras };
    p.columnTypes!['ct_conc_20x40'] = tipo;
    const col = { ...makeColumn({ id: 'c4', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    p.elements.c4 = col;
    const r = gerarArmaduraEstrutural(p, col, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    expect(longs).toHaveLength(13);
    expect(longs.filter((b) => b.face === 'A' && b.camada === 0)).toHaveLength(2);
    expect(longs.filter((b) => b.face === 'A' && b.camada === 1)).toHaveLength(2);
    expect(longs.filter((b) => b.face === 'B')).toHaveLength(2);
    expect(longs.filter((b) => b.face === 'C')).toHaveLength(2);
    expect(longs.filter((b) => b.face === 'D')).toHaveLength(1);
    expect(longs.filter((b) => b.face === 'cantos')).toHaveLength(4);
    const pts = longs.map((b) => cruzarPlano(b.pontos, 2, 1.5));
    for (let i = 0; i < longs.length; i++) {
      conferirBarra(longs[i]!);
      const pt = pts[i]!;
      expect(0.1 - Math.abs(pt[0])).toBeGreaterThanOrEqual(0.025 + longs[i]!.raioM! - 1e-6);
      expect(0.2 - Math.abs(pt[1])).toBeGreaterThanOrEqual(0.025 + longs[i]!.raioM! - 1e-6);
      for (let j = i + 1; j < longs.length; j++) {
        expect(distanciaEntre(pt, pts[j]!)).toBeGreaterThan(longs[i]!.raioM! + longs[j]!.raioM! + 0.001);
      }
    }
    // Camada 1 da face A fica mais interna que a camada 0 (Ø12,5 + folga 10 mm + raio Ø10).
    const xA0 = Math.abs(facePts(longs, 'A', 0)[0]![0]);
    const xA1 = Math.abs(facePts(longs, 'A', 1)[0]![0]);
    expect(xA0 - xA1).toBeCloseTo(0.0125 + 0.01 + 0.01 / 2 - 0.0125 / 2, 9);
    // C/D ficam nas faces y = ±(profundidade/2 - ...), distintos das faces A/B.
    expect(facePts(longs, 'C', undefined).every((q) => q[1] < 0)).toBe(true);
    expect(facePts(longs, 'D', undefined).every((q) => q[1] > 0)).toBe(true);
  });

  it('viga: camadas explícitas (inferior/superior) e armadura de pele nas duas laterais', () => {
    const p = createEmptyProject();
    const regras: ArmaduraDef[] = [
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2, camada: 0 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 2, camada: 1 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, camada: 0 },
      { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      { papel: 'pele', bitolaMm: 6, espacamentoCm: 15, face: 'laterais' },
    ];
    const tipo = { ...p.beamTypes!['bt_conc_15x40']!, armadura: regras };
    p.beamTypes!['bt_conc_15x40'] = tipo;
    const beam = { ...makeBeam({ id: 'bl', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    p.elements.bl = beam;
    const r = gerarArmaduraEstrutural(p, beam, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    expect(longs).toHaveLength(6);
    const inf0 = longs.filter((b) => b.face === 'inferior' && b.camada === 0);
    const inf1 = longs.filter((b) => b.face === 'inferior' && b.camada === 1);
    const sup0 = longs.filter((b) => b.face === 'superior' && b.camada === 0);
    expect(inf0).toHaveLength(2);
    expect(inf1).toHaveLength(2);
    expect(sup0).toHaveLength(2);
    const zInf0 = cruzarPlano(inf0[0]!.pontos, 0, 2)[2];
    const zInf1 = cruzarPlano(inf1[0]!.pontos, 0, 2)[2];
    expect(zInf0).toBeCloseTo(-0.4 + 0.025 + 0.008 + 0.008, 9);
    expect(zInf1).toBeCloseTo(-0.4 + 0.025 + 0.008 + (0.016 + 0.01) + 0.00625, 9);
    expect(cruzarPlano(sup0[0]!.pontos, 0, 2)[2]).toBeCloseTo(-0.025 - 0.008 - 0.005, 9);
    const pele = r.barras.filter((b) => b.papel === 'pele');
    expect(pele).toHaveLength(6);
    expect(pele.filter((b) => b.face === 'lateralA')).toHaveLength(3);
    expect(pele.filter((b) => b.face === 'lateralB')).toHaveLength(3);
    for (const b of pele) {
      conferirBarra(b);
      const pto = cruzarPlano(b.pontos, 0, 2);
      expect(Math.abs(pto[1])).toBeCloseTo(0.15 / 2 - 0.025 - 0.008 - 0.006 / 2, 9);
      expect(0.2 - Math.abs(pto[2] + 0.2)).toBeGreaterThan(0.025 + 0.008 + 0.006 / 2);
    }
    // Sem sobreposição entre todas as barras (longitudinais e pele) ao longo do vão.
    const secoes = r.barras.filter((b) => b.papel !== 'estribo').map((b) => ({ b, pt: cruzarPlano(b.pontos, 0, 2) }));
    for (let i = 0; i < secoes.length; i++) {
      for (let j = i + 1; j < secoes.length; j++) {
        expect(distanciaEntre(secoes[i]!.pt, secoes[j]!.pt)).toBeGreaterThan(secoes[i]!.b.raioM! + secoes[j]!.b.raioM! + 0.001);
      }
    }
  });

  it('pilar circular: estribo circular com ganchos e barras dentro do círculo com cobrimento', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.columnTypes!['ct_round_30']!,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6, gancho: 135 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_round_30'] = tipo;
    const col = { ...makeColumn({ id: 'cr', typeId: 'ct_round_30', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const r = gerarArmaduraEstrutural(p, col, tipo);
    expect(r.avisos).toEqual([]);
    expect(r.barras.filter((b) => b.papel === 'longitudinal')).toHaveLength(6);
    const est = r.barras.filter((b) => b.papel === 'estribo');
    expect(est.length).toBeGreaterThan(0);
    for (const b of r.barras) {
      conferirBarra(b);
      for (const pt of b.pontos) {
        const raio = Math.hypot(pt[0], pt[1]);
        expect(0.15 - raio).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
        expect(pt[2]).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(3 - 0.025 - b.raioM! + 1e-6);
      }
    }
    for (const b of est) expect(b.ganchos).toHaveLength(2);
  });

  it('viga: 4+ longitudinais sem sobreposição (camadas verticais), estribo envolvente e ganchos 90/135°, canto alternado', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.beamTypes!['bt_conc_15x40']!,
      armadura: [
        { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 4, gancho: 90 },
        { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 3, gancho: 135 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.beamTypes!['bt_conc_15x40'] = tipo;
    const beam = { ...makeBeam({ id: 'bg', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    p.elements.bg = beam;
    const r = gerarArmaduraEstrutural(p, beam, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    const inf = longs.filter((b) => b.face === 'inferior');
    const sup = longs.filter((b) => b.face === 'superior');
    expect(inf).toHaveLength(4);
    expect(sup).toHaveLength(3);
    expect(longs.length).toBeGreaterThanOrEqual(4);
    const est = r.barras.filter((b) => b.papel === 'estribo');
    expect(est).toHaveLength(21);

    for (const b of r.barras) {
      conferirBarra(b);
      for (const pt of b.pontos) {
        const d = Math.min(pt[0], 4 - pt[0], pt[1] + 0.075, 0.075 - pt[1], pt[2] + 0.4, -pt[2]);
        expect(d).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
      }
    }

    // Seção no meio do vão: barras separadas lateral/verticalmente sem sobreposição.
    const secoes = longs.map((b) => {
      const pt = cruzarPlano(b.pontos, 0, 2);
      return { b, pt };
    });
    for (let i = 0; i < secoes.length; i++) {
      for (let j = i + 1; j < secoes.length; j++) {
        expect(distanciaEntre(secoes[i]!.pt, secoes[j]!.pt)).toBeGreaterThan(secoes[i]!.b.raioM! + secoes[j]!.b.raioM! + 1e-4);
      }
    }
    // Camadas verticais na face inferior (4 barras não cabem numa única camada de 15 cm).
    const zInf = new Set(inf.map((b) => cruzarPlano(b.pontos, 0, 2)[2]!.toFixed(4)));
    expect(zInf.size).toBeGreaterThanOrEqual(2);

    // Estribo envolve todos os longitudinais (bbox no plano y-z com folga >= Øest/2).
    const e0 = est[0]!;
    const ys = e0.pontos.map((q) => q[1]);
    const zs = e0.pontos.map((q) => q[2]);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    for (const { pt } of secoes) {
      expect(pt[1] - minY).toBeGreaterThanOrEqual(0.004 - 1e-6);
      expect(maxY - pt[1]).toBeGreaterThanOrEqual(0.004 - 1e-6);
      expect(pt[2] - minZ).toBeGreaterThanOrEqual(0.004 - 1e-6);
      expect(maxZ - pt[2]).toBeGreaterThanOrEqual(0.004 - 1e-6);
    }
    for (const b of est) {
      expect(b.pontos.length).toBeGreaterThan(8);
      expect(b.ganchos).toHaveLength(2);
      expect(b.ganchos![0]!.anguloGraus).toBe(135);
      expect(b.comprimentoM).toBeGreaterThan(2 * (maxY - minY + (maxZ - minZ)));
      expect(distanciaEntre(b.pontos[0]!, b.pontos[1]!)).toBeCloseTo(5 * 0.008, 9);
      const m = b.pontos.length;
      expect(distanciaEntre(b.pontos[m - 1]!, b.pontos[m - 2]!)).toBeCloseTo(5 * 0.008, 9);
    }
    // Canto do gancho alterna entre estribos consecutivos (coordenadas y/z do início do gancho mudam).
    expect(Math.abs(e0.pontos[0]![1] - est[1]!.pontos[0]![1])).toBeGreaterThan(0.001);
    expect(Math.abs(e0.pontos[0]![2] - est[1]!.pontos[0]![2])).toBeGreaterThan(0.001);

    for (const b of inf) {
      expect(b.ganchos).toHaveLength(2);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.ganchos![0]!.comprimentoRetoM).toBeCloseTo(10 * 0.016, 9);
      expect(b.comprimentoM).toBeGreaterThan(3.934);
      expect(distanciaEntre(b.pontos[0]!, b.pontos[1]!)).toBeCloseTo(10 * 0.016, 9);
    }
    for (const b of sup) {
      expect(b.ganchos).toHaveLength(2);
      expect(b.ganchos![0]!.anguloGraus).toBe(135);
      expect(b.ganchos![0]!.comprimentoRetoM).toBeCloseTo(5 * 0.0125, 9);
      expect(b.comprimentoM).toBeGreaterThan(3.9375);
    }
  });

  it('laje: malhas inferior e superior em camadas X/Y distintas, sem sobreposição e com cobrimento', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.slabTypes['ls_mac12']!,
      estrutural: true,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'ambas', bitolaMm: 8, espacamentoCm: 20 },
        { papel: 'malha', direcao: 'y', face: 'ambas', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.slabTypes['ls_mac12'] = tipo;
    const slab = {
      ...makeSlab({ id: 's2', typeId: 'ls_mac12', levelId: 'lv_0', heightOffset: 0.3, boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }),
      order: 1,
    };
    p.elements.s2 = slab;
    const r = gerarArmaduraEstrutural(p, slab, tipo);
    expect(r.avisos).toEqual([]);
    for (const b of r.barras) {
      conferirBarra(b);
      for (const pt of b.pontos) {
        const d = Math.min(pt[0], 4 - pt[0], pt[1], 3 - pt[1], pt[2] - 0.18, 0.3 - pt[2]);
        expect(d).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
      }
    }
    const xInf = r.barras.find((b) => b.face === 'inferior' && Math.abs(b.pontos[0]![0] - b.pontos[1]![0]) > 0.5)!;
    const yInf = r.barras.find((b) => b.face === 'inferior' && Math.abs(b.pontos[0]![1] - b.pontos[1]![1]) > 0.5)!;
    const xSup = r.barras.find((b) => b.face === 'superior' && Math.abs(b.pontos[0]![0] - b.pontos[1]![0]) > 0.5)!;
    const ySup = r.barras.find((b) => b.face === 'superior' && Math.abs(b.pontos[0]![1] - b.pontos[1]![1]) > 0.5)!;
    expect(xInf.pontos[0]![2]).toBeCloseTo(0.209, 9);
    expect(yInf.pontos[0]![2]).toBeCloseTo(0.217, 9);
    expect(xSup.pontos[0]![2]).toBeCloseTo(0.271, 9);
    expect(ySup.pontos[0]![2]).toBeCloseTo(0.263, 9);
    expect(Math.abs(xInf.pontos[0]![2] - yInf.pontos[0]![2])).toBeCloseTo(0.008, 9);
    expect(Math.abs(xSup.pontos[0]![2] - ySup.pontos[0]![2])).toBeCloseTo(0.008, 9);
    expect(xInf.pontos[0]![2]).toBeLessThan(xSup.pontos[0]![2]);
    expect(xInf.camada).toBe(0);
    expect(yInf.camada).toBe(1);
  });

  it('sapata: malhas X/Y em camadas distintas e arranque com pé dobrado apoiado acima da malha inferior', () => {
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
    const col = { ...makeColumn({ id: 'cf', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const foot = { ...makeFooting({ id: 'ff', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'cf' }), order: 2 };
    p.elements.cf = col;
    p.elements.ff = foot;
    const r = gerarArmaduraEstrutural(p, foot, tipo);
    expect(r.avisos).toEqual([]);
    for (const b of r.barras) conferirBarra(b);
    const malha = r.barras.filter((b) => b.papel === 'malha');
    const xBar = malha.find((b) => Math.abs(b.pontos[0]![0] - b.pontos[1]![0]) > 0.5)!;
    const yBar = malha.find((b) => Math.abs(b.pontos[0]![1] - b.pontos[1]![1]) > 0.5)!;
    expect(xBar.pontos[0]![2]).toBeCloseTo(-0.37, 9);
    expect(yBar.pontos[0]![2]).toBeCloseTo(-0.36, 9);
    const topoMalha = -0.4 + 0.025 + 0.01 + 0.01; // cobrimento + Øx + Øy (topo da camada interna)
    const arranques = r.barras.filter((b) => b.papel === 'arranque');
    expect(arranques).toHaveLength(4);
    for (const b of arranques) {
      // Pé horizontal acima da malha inferior (superfície da barra em z = -0,355).
      expect(b.pontos[0]![2] - b.raioM!).toBeGreaterThanOrEqual(topoMalha - 1e-9);
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.ganchos![0]!.comprimentoRetoM).toBeGreaterThan(0.01);
      expect(b.pontos.length).toBeGreaterThan(4);
      const topo = b.pontos[b.pontos.length - 1]!;
      expect(topo[2]).toBeCloseTo(2.97, 9);
      // Todas as barras ficam dentro do contorno da sapata (com folga de cobrimento) ou do pilar acima.
      for (const pt of b.pontos) {
        const dxy = Math.min(0.5 - Math.abs(pt[0]), 0.5 - Math.abs(pt[1]));
        expect(dxy).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
        if (pt[2] <= 0) expect(pt[2] + 0.4).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
      }
    }
  });

  it('seções/espessuras pequenas demais retornam avisos e não geram barras fora do concreto', () => {
    const p = createEmptyProject();
    // Pilar 6×6 cm: não cabe estribo nem 4 longitudinais.
    const ct = {
      ...p.columnTypes!['ct_conc_30x30']!,
      width: 0.06,
      depth: 0.06,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_30x30'] = ct;
    const cs = { ...makeColumn({ id: 'cs', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const rcs = gerarArmaduraEstrutural(p, cs, ct);
    expect(rcs.avisos.length).toBeGreaterThan(0);
    expect(rcs.barras).toEqual([]);
    expect(rcs.resumo.pesoTotalKg).toBe(0);

    // Viga 5×5 cm.
    const bt = {
      ...p.beamTypes!['bt_conc_15x40']!,
      width: 0.05,
      depth: 0.05,
      armadura: [
        { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 4 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.beamTypes!['bt_conc_15x40'] = bt;
    const bs = { ...makeBeam({ id: 'bs', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    const rbs = gerarArmaduraEstrutural(p, bs, bt);
    expect(rbs.avisos.length).toBeGreaterThan(0);
    expect(rbs.barras).toEqual([]);

    // Parede com 4 cm de espessura total.
    const wt = {
      ...p.wallTypes['wt_conc15']!,
      estrutural: true,
      layers: [{ function: 'structure' as const, materialId: 'mat_concreto', thickness: 0.04, wraps: false }],
      armadura: [{ papel: 'malha', direcao: 'vertical', face: 'ambas', bitolaMm: 8, espacamentoCm: 20 }] as ArmaduraDef[],
    };
    p.wallTypes['wt_fina'] = { ...wt, id: 'wt_fina' };
    const ws = { ...makeWall({ id: 'ws', typeId: 'wt_fina', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }), order: 1 };
    const rws = gerarArmaduraEstrutural(p, ws, p.wallTypes['wt_fina']!);
    expect(rws.avisos.length).toBeGreaterThan(0);
    expect(rws.barras).toEqual([]);

    // Laje com 4 cm.
    const st = {
      ...p.slabTypes['ls_mac12']!,
      estrutural: true,
      layers: [{ function: 'structure' as const, materialId: 'mat_concreto', thickness: 0.04, wraps: false }],
      armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 }] as ArmaduraDef[],
    };
    p.slabTypes['ls_fina'] = { ...st, id: 'ls_fina' };
    const ss = {
      ...makeSlab({ id: 'ss', typeId: 'ls_fina', levelId: 'lv_0', heightOffset: 0.3, boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }),
      order: 1,
    };
    const rss = gerarArmaduraEstrutural(p, ss, p.slabTypes['ls_fina']!);
    expect(rss.avisos.length).toBeGreaterThan(0);
    expect(rss.barras).toEqual([]);

    // Sapata com 5 cm.
    const ft = {
      ...p.footingTypes!['ft_iso_100x100']!,
      thickness: 0.05,
      armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 }] as ArmaduraDef[],
    };
    p.footingTypes!['ft_fina'] = { ...ft, id: 'ft_fina' };
    const fs = { ...makeFooting({ id: 'fs', typeId: 'ft_fina', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    const rfs = gerarArmaduraEstrutural(p, fs, p.footingTypes!['ft_fina']!);
    expect(rfs.avisos.length).toBeGreaterThan(0);
    expect(rfs.barras).toEqual([]);

    // Contorno de laje pequeno demais para o cobrimento da malha.
    const st2 = {
      ...p.slabTypes['ls_mac12']!,
      estrutural: true,
      armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 }] as ArmaduraDef[],
    };
    p.slabTypes['ls_mac12'] = st2;
    const slSmall = {
      ...makeSlab({ id: 'ss2', typeId: 'ls_mac12', levelId: 'lv_0', heightOffset: 0.3, boundary: [{ x: 0, y: 0 }, { x: 0.04, y: 0 }, { x: 0.04, y: 0.04 }, { x: 0, y: 0.04 }] }),
      order: 1,
    };
    const rSmall = gerarArmaduraEstrutural(p, slSmall, st2);
    expect(rSmall.avisos.length).toBeGreaterThan(0);
    expect(rSmall.barras).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Distribuição simétrica, pilar circular, matriz de disposições, sapata (malha superior/borda) e arranque por nível/altura
// ---------------------------------------------------------------------------------------------------------------------

/** Segmentos 2D que se cruzam propriamente (sem contar toque/adjacência). */

/** Ponto está dentro do contorno retangular arredondado (retângulo erodido do estribo + raio da barra). */
const dentroDoContornoArredondado = (x: number, y: number, hx: number, hy: number, rho: number, tol = 1e-6): boolean => {
  const r = Math.max(0, Math.min(rho, hx, hy));
  const cx = Math.max(0, hx - r);
  const cy = Math.max(0, hy - r);
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax > cx + tol && ay > cy + tol) return Math.hypot(ax - cx, ay - cy) <= r + tol;
  return ax <= hx + tol && ay <= hy + tol;
};

const existePonto = (pts: ReadonlyArray<{ x: number; y: number }>, x: number, y: number, tol = 1e-6): boolean =>
  pts.some((p) => Math.hypot(p.x - x, p.y - y) <= tol);

const conferirCoberturaPontos = (
  barras: readonly ArmaduraBarra[],
  halfW: number,
  halfH: number,
  cover: number,
  origem: { x: number; y: number } = { x: 0, y: 0 },
): void => {
  for (const b of barras) {
    for (const pt of b.pontos) {
      expect(halfW - Math.abs(pt[0] - origem.x)).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
      expect(halfH - Math.abs(pt[1] - origem.y)).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
    }
  }
};

describe('armadura: validação, distribuição simétrica, pilar circular, matriz e arranque', () => {
  it('valida e normaliza os novos campos de arranque (arranqueNivelId/arranqueDeslocamentoM/arranqueAlturaM)', () => {
    const base: ArmaduraDef = { papel: 'arranque', bitolaMm: 10, quantidade: 4 };
    expect(validarArmadura([base])).toEqual([]);
    expect(validarArmadura([{ ...base, arranqueNivelId: 'lv_0', arranqueDeslocamentoM: 1.2 }])).toEqual([]);
    expect(validarArmadura([{ ...base, arranqueNivelId: 'lv_1', arranqueDeslocamentoM: -1.2 }])).toEqual([]);
    expect(validarArmadura([{ ...base, arranqueAlturaM: 0 }])).toEqual([]);
    expect(validarArmadura([{ ...base, arranqueAlturaM: 0.8 }])).toEqual([]);
    for (const arranqueNivelId of ['', '   ', 123 as never, 'x'.repeat(101)]) {
      expect(validarArmadura([{ ...base, arranqueNivelId }]).join(' ')).toContain('arranqueNivelId');
    }
    for (const arranqueDeslocamentoM of [Number.NaN, Number.POSITIVE_INFINITY, -1000.1, 1000.1, '1' as never]) {
      expect(validarArmadura([{ ...base, arranqueDeslocamentoM }]).join(' ')).toContain('arranqueDeslocamentoM');
    }
    for (const arranqueAlturaM of [Number.NaN, Number.POSITIVE_INFINITY, -0.01, 1000.1, '0.8' as never]) {
      expect(validarArmadura([{ ...base, arranqueAlturaM }]).join(' ')).toContain('arranqueAlturaM');
    }
    const norm = normalizarArmadura([
      { ...base, arranqueNivelId: 'lv_0', arranqueDeslocamentoM: 1.2, arranqueAlturaM: 0.8 },
    ]);
    expect(norm[0]).toMatchObject({ arranqueNivelId: 'lv_0', arranqueDeslocamentoM: 1.2, arranqueAlturaM: 0.8 });
  });

  it('projeto real: regras do pilar 20×40 incluem D Ø20 qtd 1 (ρ = 0) e geram todas as barras sem avisos', () => {
    const p = createEmptyProject();
    const regras: ArmaduraDef[] = [
      { recobrimentoMm: 25, material: 'CA-50', papel: 'longitudinal', direcao: 'vertical', face: 'A', bitolaMm: 12.5, quantidade: 3 },
      { recobrimentoMm: 25, material: 'CA-50', papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, espacamentoCm: 15 },
      { recobrimentoMm: 25, material: 'CA-50', papel: 'longitudinal', direcao: 'vertical', face: 'B', bitolaMm: 16, quantidade: 3 },
      { recobrimentoMm: 25, material: 'CA-50', papel: 'longitudinal', direcao: 'vertical', face: 'C', bitolaMm: 16, quantidade: 1 },
      { recobrimentoMm: 25, material: 'CA-50', papel: 'longitudinal', direcao: 'vertical', face: 'D', bitolaMm: 20, quantidade: 1 },
    ];
    const tipo = { ...p.columnTypes!['ct_conc_20x40']!, armadura: regras };
    p.columnTypes!['ct_conc_20x40'] = tipo;
    const col = { ...makeColumn({ id: 'cp', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    p.elements.cp = col;
    const r = gerarArmaduraEstrutural(p, col, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    const estribos = r.barras.filter((b) => b.papel === 'estribo');
    expect(longs.filter((b) => b.face === 'A' && b.bitolaMm === 12.5)).toHaveLength(3);
    expect(longs.filter((b) => b.face === 'B' && b.bitolaMm === 16)).toHaveLength(3);
    expect(longs.filter((b) => b.face === 'C' && b.bitolaMm === 16)).toHaveLength(1);
    expect(longs.filter((b) => b.face === 'D' && b.bitolaMm === 20)).toHaveLength(1);
    expect(estribos).toHaveLength(21);
    expect(r.barras).toHaveLength(29);
    for (const b of r.barras) {
      conferirBarra(b);
      for (const pt of b.pontos) {
        expect(0.1 - Math.abs(pt[0])).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
        expect(0.2 - Math.abs(pt[1])).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
        expect(pt[2]).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(3 - 0.025 - b.raioM! + 1e-6);
      }
    }
    // A barra D Ø20 fica no meio da face D, no trecho reto onde não precisa do arco do canto.
    const dBar = longs.find((b) => b.face === 'D')!;
    const dPos = cruzarPlano(dBar.pontos, 2, 1.5);
    expect(dPos[0]).toBeCloseTo(0, 9);
    expect(dPos[1]).toBeCloseTo(0.2 - 0.025 - 0.005 - 0.02 / 2, 9);
    // Sem sobreposição entre os longitudinais de regras/faces diferentes.
    const pos = longs.map((b) => cruzarPlano(b.pontos, 2, 1.5));
    for (let i = 0; i < longs.length; i++) {
      for (let j = i + 1; j < longs.length; j++) {
        expect(distanciaEntre(pos[i]!, pos[j]!)).toBeGreaterThan(longs[i]!.raioM! + longs[j]!.raioM! + 1e-4);
      }
    }
  });

  it('pilar retangular: ambas/faces/ausente distribuem 1..12 de forma simétrica e uniforme no contorno arredondado', () => {
    const p = createEmptyProject();
    const cover = 0.025;
    const dEst = 0.008;
    const dLong = 0.0125;
    const rad = dLong / 2;
    const radEst = dEst / 2;
    const Rst = 2.5 * dEst;
    const hx = 0.1 - cover - dEst - rad;
    const hy = 0.2 - cover - dEst - rad;
    const rho = Rst - radEst - rad;
    const cx = hx - rho;
    const cy = hy - rho;
    for (let n = 1; n <= 12; n++) {
      const tipo = {
        ...p.columnTypes!['ct_conc_20x40']!,
        armadura: [
          { papel: 'longitudinal', bitolaMm: dLong * 1000, quantidade: n },
          { papel: 'estribo', bitolaMm: dEst * 1000, espacamentoCm: 20 },
        ] as ArmaduraDef[],
      };
      p.columnTypes!['ct_conc_20x40'] = tipo;
      const col = { ...makeColumn({ id: 'cs', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
      const r = gerarArmaduraEstrutural(p, col, tipo);
      expect(r.avisos, `n=${n}`).toEqual([]);
      const longs = r.barras.filter((b) => b.papel === 'longitudinal');
      expect(longs).toHaveLength(n);
      const pts = longs.map((b) => {
        const q = cruzarPlano(b.pontos, 2, 1.5);
        return { x: q[0], y: q[1] };
      });
      for (const b of longs) {
        conferirBarra(b);
        for (const pt of b.pontos) {
          expect(0.1 - Math.abs(pt[0])).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
          expect(0.2 - Math.abs(pt[1])).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
        }
      }
      for (const q of pts) {
        expect(dentroDoContornoArredondado(q.x, q.y, hx, hy, rho), `n=${n} pt=${q.x},${q.y}`).toBe(true);
      }
      // Sem colisão entre barras.
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          expect(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y)).toBeGreaterThan(dLong + 0.001);
        }
      }
      if (n === 1) {
        expect(pts[0]).toEqual({ x: 0, y: 0 });
      } else if (n === 2) {
        expect(pts.every((q) => Math.abs(q.y) < 1e-9)).toBe(true);
        expect(Math.abs(pts[0]!.x)).toBeCloseTo(hx, 9);
        expect(Math.abs(pts[1]!.x)).toBeCloseTo(hx, 9);
      } else if (n === 4) {
        const dx = cx + rho / Math.SQRT2;
        const dy = cy + rho / Math.SQRT2;
        for (const q of pts) {
          expect(Math.abs(Math.abs(q.x) - dx)).toBeLessThan(1e-6);
          expect(Math.abs(Math.abs(q.y) - dy)).toBeLessThan(1e-6);
        }
      } else {
        // Reflexão em x sempre; em y para contagens pares (simetria do contorno em D2).
        for (const q of pts) {
          expect(existePonto(pts, -q.x, q.y), `n=${n} reflexo x`).toBe(true);
          if (n % 2 === 0) expect(existePonto(pts, q.x, -q.y), `n=${n} reflexo y`).toBe(true);
        }
        // Contagens pares têm a mesma quantidade em faces opostas (classificando faces retas e cantos por quadrante).
        if (n % 2 === 0) {
          const esquerda = pts.filter((q) => q.x < -1e-6).length;
          const direita = pts.filter((q) => q.x > 1e-6).length;
          const topo = pts.filter((q) => q.y > 1e-6).length;
          const base = pts.filter((q) => q.y < -1e-6).length;
          expect(esquerda).toBe(direita);
          expect(topo).toBe(base);
        }
      }
      // `faces` e ausência de `face` seguem a mesma regra de perímetro.
      for (const face of ['faces', undefined] as const) {
        const tipoAlt = {
          ...tipo,
          armadura: [
            { papel: 'longitudinal', bitolaMm: dLong * 1000, quantidade: n, ...(face ? { face } : {}) },
            { papel: 'estribo', bitolaMm: dEst * 1000, espacamentoCm: 20 },
          ] as ArmaduraDef[],
        };
        p.columnTypes!['ct_conc_20x40'] = tipoAlt;
        const rAlt = gerarArmaduraEstrutural(p, col, tipoAlt);
        expect(rAlt.avisos, `n=${n} face=${String(face)}`).toEqual([]);
        expect(rAlt.barras.filter((b) => b.papel === 'longitudinal')).toHaveLength(n);
      }
    }
    // Quadrado: contagem múltipla de 4 tem simetria de rotação de 90° (igualdade entre as 4 faces).
    for (const n of [8, 12]) {
      const tipoQ = {
        ...p.columnTypes!['ct_conc_30x30']!,
        armadura: [
          { papel: 'longitudinal', bitolaMm: 12.5, quantidade: n },
          { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
        ] as ArmaduraDef[],
      };
      p.columnTypes!['ct_conc_30x30'] = tipoQ;
      const colQ = { ...makeColumn({ id: 'cq', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
      const rq = gerarArmaduraEstrutural(p, colQ, tipoQ);
      expect(rq.avisos).toEqual([]);
      const pts = rq.barras
        .filter((b) => b.papel === 'longitudinal')
        .map((b) => {
          const q = cruzarPlano(b.pontos, 2, 1.5);
          return { x: q[0], y: q[1] };
        });
      expect(pts).toHaveLength(n);
      for (const q of pts) expect(existePonto(pts, -q.y, q.x, 1e-6), `quadrado n=${n} rotação 90°`).toBe(true);
    }
  });

  it('pilar: camadas 0/1/2 e camada além do raio de dobra (ρ<0) recuam face/cantos sem invadir o estribo', () => {
    const p = createEmptyProject();
    const cover = 0.025;
    const dEst = 0.008;
    const radEst = dEst / 2;
    const Rst = 2.5 * dEst;
    // Face A com 3 camadas explícitas de Ø10: Δ(camada1) = 10 + 10 = 20 mm > ρ = 11 mm; Δ(camada2) = 40 mm.
    const tipo = {
      ...p.columnTypes!['ct_conc_20x40']!,
      armadura: [
        { papel: 'longitudinal', face: 'A', bitolaMm: 10, quantidade: 2, camada: 0 },
        { papel: 'longitudinal', face: 'A', bitolaMm: 10, quantidade: 2, camada: 1 },
        { papel: 'longitudinal', face: 'A', bitolaMm: 10, quantidade: 2, camada: 2 },
        { papel: 'estribo', bitolaMm: dEst * 1000, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_20x40'] = tipo;
    const col = { ...makeColumn({ id: 'cc', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const r = gerarArmaduraEstrutural(p, col, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    expect(longs).toHaveLength(6);
    const rhoBase = Rst - radEst - 0.005;
    expect(rhoBase).toBeGreaterThan(0);
    const deltas = [0, 0.01 + 0.01, 0.02 + 0.01 + 0.01];
    for (let camada = 0; camada < 3; camada++) {
      const barras = longs.filter((b) => b.camada === camada);
      expect(barras).toHaveLength(2);
      const hxE = 0.1 - cover - dEst - 0.005 - deltas[camada]!;
      const hyE = 0.2 - cover - dEst - 0.005 - deltas[camada]!;
      for (const b of barras) {
        conferirBarra(b);
        const q = cruzarPlano(b.pontos, 2, 1.5);
        expect(Math.abs(q[0])).toBeCloseTo(hxE, 9);
        expect(dentroDoContornoArredondado(q[0], q[1], hxE, hyE, rhoBase - deltas[camada]!)).toBe(true);
      }
    }
    const pts = longs.map((b) => cruzarPlano(b.pontos, 2, 1.5));
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        expect(distanciaEntre(pts[i]!, pts[j]!)).toBeGreaterThan(longs[i]!.raioM! + longs[j]!.raioM! + 1e-4);
      }
    }
    // Cantos: uma única camada explícita (não contígua) é colapsada para a primeira camada (Δ = 0), como documentado;
    // o canto continua na diagonal interna do arco de dobra do estribo.
    const tipoC = {
      ...tipo,
      armadura: [
        { papel: 'longitudinal', face: 'cantos', bitolaMm: 12.5, quantidade: 4, camada: 1 },
        { papel: 'estribo', bitolaMm: dEst * 1000, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_conc_20x40'] = tipoC;
    const rc = gerarArmaduraEstrutural(p, col, tipoC);
    expect(rc.avisos).toEqual([]);
    const cantos = rc.barras.filter((b) => b.papel === 'longitudinal');
    expect(cantos).toHaveLength(4);
    const hxC = 0.1 - cover - dEst - 0.0125 / 2;
    const hyC = 0.2 - cover - dEst - 0.0125 / 2;
    const rhoC = Rst - radEst - 0.0125 / 2;
    const dxC = hxC - rhoC + rhoC / Math.SQRT2;
    const dyC = hyC - rhoC + rhoC / Math.SQRT2;
    for (const b of cantos) {
      const q = cruzarPlano(b.pontos, 2, 1.5);
      expect(Math.abs(Math.abs(q[0]) - dxC)).toBeLessThan(1e-6);
      expect(Math.abs(Math.abs(q[1]) - dyC)).toBeLessThan(1e-6);
    }
  });

  it('pilar circular: estribo circular real (raio largura/2 − cob − Øest/2), fechamento em gancho em U com pontas paralelas afastadas e longitinais envolvidos', () => {
    const p = createEmptyProject();
    const cover = 0.025;
    const half = 0.15;
    const dEst = 0.008;
    const dLong = 0.0125;
    const radEst = dEst / 2;
    const radLong = dLong / 2;
    const Rc = half - cover - radEst;
    const rLong = half - cover - dEst - radLong;
    const regras: ArmaduraDef[] = [
      { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6, gancho: 135 },
      { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
    ];
    const tipo = { ...p.columnTypes!['ct_round_30']!, armadura: regras };
    p.columnTypes!['ct_round_30'] = tipo;
    const col = { ...makeColumn({ id: 'crg', typeId: 'ct_round_30', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3, rotation: 0 }), order: 1 };
    p.elements.crg = col;
    const r = gerarArmaduraEstrutural(p, col, tipo);
    expect(r.avisos).toEqual([]);
    const longs = r.barras.filter((b) => b.papel === 'longitudinal');
    const estribos = r.barras.filter((b) => b.papel === 'estribo');
    expect(longs).toHaveLength(6);
    expect(estribos).toHaveLength(16);
    for (const b of longs) {
      conferirBarra(b);
      expect(b.ganchos).toHaveLength(2);
      expect(b.ganchos!.every((g) => g.anguloGraus === 135)).toBe(true);
      for (const pt of b.pontos) {
        const raio = Math.hypot(pt[0] - 1, pt[1] - 2);
        // Superfície da barra dentro do círculo com cobrimento: raio + raio da barra <= R − cob.
        expect(raio + b.raioM!).toBeLessThanOrEqual(half - cover + 1e-6);
        expect(pt[2]).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(3 - cover - b.raioM! + 1e-6);
      }
      const meio = cruzarPlano(b.pontos, 2, 1.5);
      expect(Math.hypot(meio[0] - 1, meio[1] - 2)).toBeCloseTo(rLong, 3);
    }
    const posLong = longs.map((b) => {
      const q = cruzarPlano(b.pontos, 2, 1.5);
      return { x: q[0] - 1, y: q[1] - 2 };
    });
    for (const est of estribos) {
      conferirBarra(est);
      expect(est.ganchos).toHaveLength(2);
      for (const g of est.ganchos!) {
        expect(g.anguloGraus).toBe(135);
        expect(g.comprimentoRetoM).toBeCloseTo(5 * dEst, 9);
        expect(g.raioDobraM).toBeCloseTo(2.5 * dEst, 9);
      }
      const z = est.pontos[0]![2];
      for (const pt of est.pontos) expect(pt[2]).toBeCloseTo(z, 12);
      expect(z).toBeGreaterThanOrEqual(cover + radEst - 1e-6);
      expect(z).toBeLessThanOrEqual(3 - cover - radEst + 1e-6);
      const raios = est.pontos.map((q) => Math.hypot(q[0] - 1, q[1] - 2));
      // Todos os pontos (anel e ponta sobreposta) dentro do concreto; o anel principal fica exatamente no raio Rc.
      expect(Math.max(...raios)).toBeCloseTo(Rc, 9);
      expect(raios.every((q) => q <= Rc + 1e-9)).toBe(true);
      expect(raios.filter((q) => Math.abs(q - Rc) < 1e-9).length).toBeGreaterThan(16);
      // Fechamento em U de verdade (igual ao canto do estribo retangular girado para dentro): duas pontas retas
      // paralelas, de comprimento 5Ø, separadas por 2·R = 5Ø, com as pontas afastadas — não se tocam nem cruzam.
      const compHook = 5 * dEst;
      const raioDobra = 2.5 * dEst;
      const p0 = { x: est.pontos[0]![0] - 1, y: est.pontos[0]![1] - 2 };
      const p1 = { x: est.pontos[1]![0] - 1, y: est.pontos[1]![1] - 2 };
      const q0 = { x: est.pontos[est.pontos.length - 2]![0] - 1, y: est.pontos[est.pontos.length - 2]![1] - 2 };
      const q1 = { x: est.pontos[est.pontos.length - 1]![0] - 1, y: est.pontos[est.pontos.length - 1]![1] - 2 };
      expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeCloseTo(compHook, 9);
      expect(Math.hypot(q1.x - q0.x, q1.y - q0.y)).toBeCloseTo(compHook, 9);
      const v1 = { x: p1.x - p0.x, y: p1.y - p0.y };
      const v2 = { x: q1.x - q0.x, y: q1.y - q0.y };
      expect(Math.abs(v1.x * v2.y - v1.y * v2.x)).toBeLessThan(1e-9);
      const separacaoPontas =
        Math.abs((q0.x - p1.x) * v1.y - (q0.y - p1.y) * v1.x) / Math.hypot(v1.x, v1.y);
      expect(separacaoPontas).toBeCloseTo(2 * raioDobra, 9);
      expect(separacaoPontas).toBeGreaterThan(4 * dEst);
      expect(Math.hypot(q1.x - p0.x, q1.y - p0.y)).toBeCloseTo(2 * raioDobra, 9);
      expect(segmentosCruzam2D(p0, p1, q0, q1)).toBe(false);
      const minRaio = Math.min(...raios);
      expect(minRaio).toBeLessThan(Rc - 2 * raioDobra);
      expect(est.comprimentoM).toBeGreaterThan(2 * Math.PI * Rc + 0.1);
      expect(est.comprimentoM).toBeLessThan(2 * Math.PI * Rc + 0.2);
      // Os dois ganchos ficam junto ao fechamento (ângulo ~0), com o U interno ao anel.
      const noSetorFechamento = est.pontos.filter((q) => {
        const rx = q[0] - 1;
        const ry = q[1] - 2;
        const ang = Math.atan2(ry, rx);
        return Math.abs(ang) < 0.25 && Math.hypot(rx, ry) < Rc - 1e-6;
      });
      expect(noSetorFechamento.length).toBeGreaterThan(2);
      // Envolve todos os longitudinais: o centro de cada barra fica dentro do raio do estribo.
      for (const q of posLong) {
        expect(Math.hypot(q.x, q.y)).toBeCloseTo(rLong, 6);
        expect(Math.hypot(q.x, q.y) + radLong).toBeLessThanOrEqual(Rc + 1e-6);
      }
    }
    // Contagens 1/2/3/4/6/8 e ganchos 90/135/180 no pilar circular continuam válidos e sem avisos.
    for (const n of [1, 2, 3, 4, 6, 8]) {
      for (const gancho of [90, 135, 180] as const) {
        const t = {
          ...tipo,
          armadura: [
            { papel: 'longitudinal', bitolaMm: 12.5, quantidade: n },
            { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20, gancho },
          ] as ArmaduraDef[],
        };
        p.columnTypes!['ct_round_30'] = t;
        const rt = gerarArmaduraEstrutural(p, col, t);
        expect(rt.avisos, `round n=${n} gancho=${gancho}`).toEqual([]);
        expect(rt.barras.filter((b) => b.papel === 'longitudinal')).toHaveLength(n);
        const est = rt.barras.filter((b) => b.papel === 'estribo');
        expect(est.length).toBeGreaterThan(0);
        for (const b of est) {
          conferirBarra(b);
          expect(b.ganchos).toHaveLength(2);
          expect(b.ganchos![0]!.anguloGraus).toBe(gancho);
          for (const pt of b.pontos) {
            expect(Math.hypot(pt[0] - 1, pt[1] - 2)).toBeLessThanOrEqual(Rc + 1e-9);
          }
        }
      }
    }
  });

  it('estribo circular mantém a mesma silhueta local de gancho em U do estribo retangular (90/135/180°)', () => {
    const gerar = (shape: 'rect' | 'round', gancho: 90 | 135 | 180): ArmaduraGerada => {
      const p = createEmptyProject();
      const typeId = shape === 'round' ? 'ct_round_30' : 'ct_conc_30x30';
      const base = p.columnTypes![typeId]!;
      const regras: ArmaduraDef[] = [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
        { papel: 'estribo', bitolaMm: 8, quantidade: 1, gancho },
      ];
      const tipo = { ...base, width: 0.3, depth: 0.3, armadura: regras };
      p.columnTypes![typeId] = tipo;
      const col = { ...makeColumn({ id: 'c_hook', typeId, levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
      p.elements.c_hook = col;
      const r = gerarArmaduraEstrutural(p, col, tipo);
      expect(r.avisos, `${shape} gancho=${gancho}`).toEqual([]);
      return r;
    };
    for (const gancho of [90, 135, 180] as const) {
      const segs = (ARMADURA_DOBRAS.segmentosArco as Record<number, number>)[gancho] ?? Math.max(4, Math.round(gancho / 22.5));
      const nHook = segs + 2;
      const pontosGancho = (b: ArmaduraBarra | undefined): Array<[number, number]> => {
        expect(b, `${gancho}`).toBeTruthy();
        return [...b!.pontos.slice(0, nHook), ...b!.pontos.slice(-nHook)].map((q) => [q[0], q[1]]);
      };
      const unicos = (pts: Array<[number, number]>): Array<[number, number]> => {
        const out: Array<[number, number]> = [];
        for (const p of pts) {
          if (!out.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6)) out.push(p);
        }
        return out;
      };
      const assinatura = (pts: Array<[number, number]>): number[] => {
        const d: number[] = [];
        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            d.push(Math.hypot(pts[i]![0] - pts[j]![0], pts[i]![1] - pts[j]![1]));
          }
        }
        return d.sort((a, b) => a - b);
      };
      const rect = gerar('rect', gancho).barras.find((b) => b.papel === 'estribo');
      const round = gerar('round', gancho).barras.find((b) => b.papel === 'estribo');
      const Rc = 0.15 - 0.025 - 0.004;
      // Silhueta do estribo retangular: união dos dois arcos + pontas (remove pontos repetidos da sobreposição).
      const silhuetaRect = unicos(pontosGancho(rect));
      // Silhueta do circular: pontos dos ganchos/pontas (fora do anel de raio Rc) + ponto de tangência T=(Rc,0),
      // remove a repetição de T em cada metade do U.
      const interior = round!.pontos
        .map((q) => [q[0], q[1]] as [number, number])
        .filter((q) => Math.hypot(q[0], q[1]) < Rc - 1e-7);
      const silhuetaCircular = unicos([...interior, [Rc, 0]]);
      expect(silhuetaCircular).toHaveLength(silhuetaRect.length);
      const sr = assinatura(silhuetaRect);
      const sc = assinatura(silhuetaCircular);
      expect(sc).toHaveLength(sr.length);
      const maiorDiferenca = Math.max(...sc.map((v, i) => Math.abs(v - sr[i]!)));
      expect(maiorDiferenca, `silhueta local do gancho ${gancho}°`).toBeLessThan(1e-6);
      // O anel circular em si é uma circunferência exata em todos os pontos de raio Rc (sem curva para dentro).
      const anel = round!.pontos.filter((q) => Math.abs(Math.hypot(q[0], q[1]) - Rc) <= 1e-9);
      expect(anel.length).toBeGreaterThan(50);
    }
  });

  it('matriz de disposições: faces combinadas, ambas/faces, camadas, bitolas mistas, viga e sapata', () => {
    // --- Pilares retangulares ---
    const casoPilar = (
      nome: string,
      regras: ArmaduraDef[],
      tipoBase: 'ct_conc_20x40' | 'ct_conc_30x30' = 'ct_conc_20x40',
    ): ArmaduraGerada => {
      const p = createEmptyProject();
      const base = p.columnTypes![tipoBase]!;
      const tipo = { ...base, armadura: regras };
      p.columnTypes![tipoBase] = tipo;
      const col = { ...makeColumn({ id: 'cm', typeId: tipoBase, levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
      const r = gerarArmaduraEstrutural(p, col, tipo);
      expect(r.avisos, nome).toEqual([]);
      for (const b of r.barras) conferirBarra(b);
      conferirCoberturaPontos(r.barras, base.width / 2, base.depth / 2, 0.025);
      return r;
    };
    const estribo5: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 };
    const estribo8: ArmaduraDef = { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 };
    // Faces A/B/C/D com bitolas mistas e quantidades 1/2/3.
    const rFaces = casoPilar('faces combinadas', [
      { papel: 'longitudinal', face: 'A', bitolaMm: 12.5, quantidade: 3 },
      { papel: 'longitudinal', face: 'B', bitolaMm: 16, quantidade: 2 },
      { papel: 'longitudinal', face: 'C', bitolaMm: 10, quantidade: 1 },
      { papel: 'longitudinal', face: 'D', bitolaMm: 20, quantidade: 1 },
      estribo5,
    ]);
    expect(rFaces.barras.filter((b) => b.papel === 'longitudinal')).toHaveLength(7);
    // `ambas`, `faces`, ausente e cantos.
    for (const [nome, face, qtd] of [
      ['ambas 6', 'ambas', 6],
      ['faces 8', 'faces', 8],
      ['ausente 4', undefined, 4],
      ['cantos 4', 'cantos', 4],
    ] as const) {
      const r = casoPilar(nome, [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: qtd, ...(face ? { face } : {}) },
        estribo8,
      ]);
      expect(r.barras.filter((b) => b.papel === 'longitudinal')).toHaveLength(qtd);
    }
    // Camadas explícitas 0/1/2 em face e em perímetro (ambas) com barras distintas.
    const rCamadasFace = casoPilar('camadas face', [
      { papel: 'longitudinal', face: 'A', bitolaMm: 10, quantidade: 2, camada: 0 },
      { papel: 'longitudinal', face: 'A', bitolaMm: 10, quantidade: 2, camada: 1 },
      { papel: 'longitudinal', face: 'A', bitolaMm: 10, quantidade: 2, camada: 2 },
      estribo8,
    ]);
    expect(new Set(rCamadasFace.barras.filter((b) => b.papel === 'longitudinal').map((b) => b.camada))).toEqual(
      new Set([0, 1, 2]),
    );
    const rCamadasPerim = casoPilar('camadas perímetro', [
      { papel: 'longitudinal', bitolaMm: 8, quantidade: 8, camada: 0 },
      { papel: 'longitudinal', bitolaMm: 8, quantidade: 4, camada: 1 },
      estribo8,
    ]);
    const longsPerim = rCamadasPerim.barras.filter((b) => b.papel === 'longitudinal');
    expect(longsPerim.filter((b) => b.camada === 0)).toHaveLength(8);
    expect(longsPerim.filter((b) => b.camada === 1)).toHaveLength(4);
    const posPerim = longsPerim.map((b) => cruzarPlano(b.pontos, 2, 1.5));
    for (let i = 0; i < posPerim.length; i++) {
      for (let j = i + 1; j < posPerim.length; j++) {
        expect(distanciaEntre(posPerim[i]!, posPerim[j]!)).toBeGreaterThan(
          longsPerim[i]!.raioM! + longsPerim[j]!.raioM! + 1e-4,
        );
      }
    }

    // --- Vigas ---
    const casoViga = (nome: string, regras: ArmaduraDef[]): ArmaduraGerada => {
      const p = createEmptyProject();
      const base = p.beamTypes!['bt_conc_15x40']!;
      const tipo = { ...base, armadura: regras };
      p.beamTypes!['bt_conc_15x40'] = tipo;
      const beam = { ...makeBeam({ id: 'bm', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
      const r = gerarArmaduraEstrutural(p, beam, tipo);
      expect(r.avisos, nome).toEqual([]);
      for (const b of r.barras) {
        conferirBarra(b);
        if (b.papel === 'estribo') continue;
        const q = cruzarPlano(b.pontos, 0, 2);
        expect(0.075 - Math.abs(q[1])).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-5);
        expect(q[2] + 0.4).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-5);
        expect(-q[2]).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-5);
      }
      return r;
    };
    const vigaEstribo: ArmaduraDef = { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 };
    const rVInf = casoViga('viga inferior', [
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
      vigaEstribo,
    ]);
    expect(rVInf.barras.filter((b) => b.papel === 'longitudinal' && b.face === 'inferior')).toHaveLength(2);
    const rVSup = casoViga('viga superior', [
      { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2 },
      vigaEstribo,
    ]);
    expect(rVSup.barras.filter((b) => b.papel === 'longitudinal' && b.face === 'superior')).toHaveLength(2);
    const rVAmbas = casoViga('viga ambas', [
      { papel: 'longitudinal', face: 'ambas', bitolaMm: 12.5, quantidade: 2 },
      vigaEstribo,
    ]);
    expect(rVAmbas.barras.filter((b) => b.papel === 'longitudinal' && b.face === 'inferior')).toHaveLength(2);
    expect(rVAmbas.barras.filter((b) => b.papel === 'longitudinal' && b.face === 'superior')).toHaveLength(2);
    const rVCamadas = casoViga('viga camadas', [
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2, camada: 0 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2, camada: 1 },
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2, camada: 2 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, camada: 0 },
      vigaEstribo,
    ]);
    const infVC = rVCamadas.barras.filter((b) => b.papel === 'longitudinal' && b.face === 'inferior');
    expect(infVC).toHaveLength(6);
    expect(new Set(infVC.map((b) => b.camada))).toEqual(new Set([0, 1, 2]));
    const rVPele = casoViga('viga pele laterais', [
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2 },
      vigaEstribo,
      { papel: 'pele', bitolaMm: 6, espacamentoCm: 15, face: 'laterais' },
    ]);
    expect(rVPele.barras.filter((b) => b.papel === 'pele' && b.face === 'lateralA').length).toBeGreaterThan(0);
    expect(rVPele.barras.filter((b) => b.papel === 'pele' && b.face === 'lateralB').length).toBeGreaterThan(0);
    const rVPeleA = casoViga('viga pele lateralA', [
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2 },
      vigaEstribo,
      { papel: 'pele', bitolaMm: 6, espacamentoCm: 15, face: 'lateralA' },
    ]);
    expect(rVPeleA.barras.filter((b) => b.papel === 'pele')).toHaveLength(3);
    expect(rVPeleA.barras.every((b) => b.papel !== 'pele' || b.face === 'lateralA')).toBe(true);

    // --- Sapata (malha inferior/superior + borda + arranque) ---
    const p = createEmptyProject();
    const ftBase = p.footingTypes!['ft_iso_100x100']!;
    const ft = {
      ...ftBase,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, espacamentoCm: 20 },
        { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 10, espacamentoCm: 20 },
        { papel: 'borda', face: 'ambas', bitolaMm: 8 },
        { papel: 'arranque', bitolaMm: 10, quantidade: 4 },
      ] as ArmaduraDef[],
    };
    p.footingTypes!['ft_iso_100x100'] = ft;
    const col = { ...makeColumn({ id: 'csf', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const foot = { ...makeFooting({ id: 'fsf', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'csf' }), order: 2 };
    p.elements.csf = col;
    p.elements.fsf = foot;
    const rSap = gerarArmaduraEstrutural(p, foot, ft);
    expect(rSap.avisos).toEqual([]);
    for (const b of rSap.barras) conferirBarra(b);
    expect(rSap.barras.filter((b) => b.papel === 'malha' && b.face === 'inferior')).toHaveLength(12);
    expect(rSap.barras.filter((b) => b.papel === 'malha' && b.face === 'superior')).toHaveLength(12);
    // Legado `borda` em sapata gera o estribo perimetral fechado: uma barra contínua por face.
    expect(rSap.barras.filter((b) => b.papel === 'borda' && b.face === 'inferior')).toHaveLength(1);
    expect(rSap.barras.filter((b) => b.papel === 'borda' && b.face === 'superior')).toHaveLength(1);
    expect(rSap.barras.filter((b) => b.papel === 'arranque')).toHaveLength(4);
  });

  it('sapata: malha superior (camada/cobrimento) + malha inferior + borda perimetral funcionam juntas', () => {
    const p = createEmptyProject();
    const cover = 0.025;
    const rad10 = 0.005;
    const rad8 = 0.004;
    const tipo = {
      ...p.footingTypes!['ft_iso_100x100']!,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 },
        // Face superior: camada explícita (y = 0 mais externa; x = 1 interna) com X/Y distintos.
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, espacamentoCm: 15, camada: 1 },
        { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 10, espacamentoCm: 15, camada: 0 },
        { papel: 'borda', face: 'ambas', bitolaMm: 8 },
        { papel: 'arranque', bitolaMm: 10, quantidade: 4 },
      ] as ArmaduraDef[],
    };
    p.footingTypes!['ft_iso_100x100'] = tipo;
    const col = { ...makeColumn({ id: 'cbs', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const foot = { ...makeFooting({ id: 'fbs', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'cbs' }), order: 2 };
    p.elements.cbs = col;
    p.elements.fbs = foot;
    const r = gerarArmaduraEstrutural(p, foot, tipo);
    expect(r.avisos).toEqual([]);
    for (const b of r.barras) conferirBarra(b);
    const malha = r.barras.filter((b) => b.papel === 'malha');
    const inf = malha.filter((b) => b.face === 'inferior');
    const sup = malha.filter((b) => b.face === 'superior');
    expect(inf).toHaveLength(16);
    expect(sup).toHaveLength(16);
    const isX = (b: ArmaduraBarra): boolean => Math.abs(b.pontos[0]![0] - b.pontos[1]![0]) > 0.5;
    for (const b of inf) {
      // Inferior: X externo em z0 + 0,025 + 0,005 = −0,37; Y interno em −0,36.
      const zEsperado = -0.4 + cover + (isX(b) ? rad10 : 0.01 + rad10);
      expect(b.pontos[0]![2]).toBeCloseTo(zEsperado, 9);
      expect(b.camada).toBe(isX(b) ? 0 : 1);
    }
    for (const b of sup) {
      // Superior: Y na camada 0 (z1 − 0,030 = −0,03); X na camada 1 (z1 − 0,040 = −0,04).
      const zEsperado = isX(b) ? -cover - 0.01 - rad10 : -cover - rad10;
      expect(b.pontos[0]![2]).toBeCloseTo(zEsperado, 9);
      expect(b.camada).toBe(isX(b) ? 1 : 0);
    }
    for (const b of r.barras.filter((x) => x.papel === 'malha' || x.papel === 'borda')) {
      for (const pt of b.pontos) {
        expect(pt[2] + 0.4).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
        expect(-pt[2]).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
      }
    }
    // Borda perimetral (legado) = estribo perimetral fechado: 1 barra contínua por face (inferior e superior),
    // laço arredondado recuado `cob + raio` do contorno e dois ganchos de 135° no fechamento.
    const borda = r.barras.filter((b) => b.papel === 'borda');
    expect(borda).toHaveLength(2);
    const inset = cover + rad8;
    for (const b of borda) {
      expect(b.pontos.length).toBeGreaterThan(12);
      expect(b.ganchos).toHaveLength(2);
      for (const g of b.ganchos!) {
        expect(g.anguloGraus).toBe(135);
        expect(g.comprimentoRetoM).toBeCloseTo(5 * 0.008, 9);
      }
      const zEsperado = b.face === 'superior' ? -inset : -0.4 + inset;
      for (const pt of b.pontos) {
        expect(pt[2]).toBeCloseTo(zEsperado, 9);
        expect(Math.abs(pt[0])).toBeLessThanOrEqual(0.5 - inset + 1e-6);
        expect(Math.abs(pt[1])).toBeLessThanOrEqual(0.5 - inset + 1e-6);
      }
      // O laço percorre o perímetro deslocado (alcança as quatro faces no meio dos lados).
      const maxX = Math.max(...b.pontos.map((q) => q[0]));
      const minX = Math.min(...b.pontos.map((q) => q[0]));
      const maxY = Math.max(...b.pontos.map((q) => q[1]));
      const minY = Math.min(...b.pontos.map((q) => q[1]));
      expect(maxX).toBeCloseTo(0.5 - inset, 6);
      expect(minX).toBeCloseTo(-(0.5 - inset), 6);
      expect(maxY).toBeCloseTo(0.5 - inset, 6);
      expect(minY).toBeCloseTo(-(0.5 - inset), 6);
      expect(b.comprimentoM).toBeGreaterThan(2 * (1 - 2 * inset + (1 - 2 * inset)));
    }
    // O arranque continua apoiado na malha INFERIOR (topo em z = −0,355), não na superior.
    const arranques = r.barras.filter((b) => b.papel === 'arranque');
    expect(arranques).toHaveLength(4);
    const topoMalhaInferior = -0.4 + cover + rad10 + rad10 + 0.01;
    for (const b of arranques) {
      expect(b.pontos[0]![2] - b.raioM!).toBeGreaterThanOrEqual(topoMalhaInferior - 1e-9);
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
    }
  });

  it('sapata: arranque por nível+deslocamento, altura fixa, legado, nível inexistente e altura insuficiente', () => {
    const baseArmadura = (extra: Partial<ArmaduraDef>): ArmaduraDef[] => [
      { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
      { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
      { papel: 'arranque', bitolaMm: 10, quantidade: 4, ...extra },
    ];
    const montar = (extra: Partial<ArmaduraDef>, colHeight = 2) => {
      const p = createEmptyProject();
      const tipo = { ...p.footingTypes!['ft_iso_100x100']!, armadura: baseArmadura(extra) };
      p.footingTypes!['ft_iso_100x100'] = tipo;
      const col = { ...makeColumn({ id: 'ca', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: colHeight }), order: 1 };
      const foot = { ...makeFooting({ id: 'fa', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'ca' }), order: 2 };
      p.elements.ca = col;
      p.elements.fa = foot;
      const r = gerarArmaduraEstrutural(p, foot, tipo);
      const arranques = r.barras.filter((b) => b.papel === 'arranque');
      const malha = r.barras.filter((b) => b.papel === 'malha');
      return { p, r, arranques, malha };
    };
    const cover = 0.025;
    const rad = 0.005;
    const topoMalha = -0.4 + cover + 0.005 + 0.005 + 0.01; // topo da camada Y inferior = −0,355

    // Legado: topo do pilar (altura 2 -> 2 − cob − raio).
    const legado = montar({});
    expect(legado.r.avisos).toEqual([]);
    expect(legado.arranques).toHaveLength(4);
    for (const b of legado.arranques) {
      expect(b.pontos[b.pontos.length - 1]![2]).toBeCloseTo(2 - cover - rad, 9);
      expect(b.pontos[0]![2] - b.raioM!).toBeGreaterThanOrEqual(topoMalha - 1e-9);
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.pontos.length).toBeGreaterThan(4);
    }

    // Nível lv_0 (elevação 0) + deslocamento 1,2 m -> topo do concreto em 1,2; extremidade em 1,2 − cob − raio.
    const nivel0 = montar({ arranqueNivelId: 'lv_0', arranqueDeslocamentoM: 1.2 });
    expect(nivel0.r.avisos).toEqual([]);
    expect(nivel0.arranques).toHaveLength(4);
    for (const b of nivel0.arranques) {
      expect(b.pontos[b.pontos.length - 1]![2]).toBeCloseTo(1.2 - cover - rad, 9);
      expect(b.pontos[0]![2] - b.raioM!).toBeGreaterThanOrEqual(topoMalha - 1e-9);
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
    }

    // Nível lv_1 (elevação 3) sem deslocamento -> 3 − cob − raio (independente da altura do pilar).
    const nivel1 = montar({ arranqueNivelId: 'lv_1' });
    expect(nivel1.r.avisos).toEqual([]);
    for (const b of nivel1.arranques) {
      expect(b.pontos[b.pontos.length - 1]![2]).toBeCloseTo(3 - cover - rad, 9);
    }

    // Altura fixa: 0,8 m acima do topo da sapata (span.z1 = 0) -> 0,8 − cob − raio.
    const altura = montar({ arranqueAlturaM: 0.8 });
    expect(altura.r.avisos).toEqual([]);
    expect(altura.arranques).toHaveLength(4);
    for (const b of altura.arranques) {
      expect(b.pontos[b.pontos.length - 1]![2]).toBeCloseTo(0.8 - cover - rad, 9);
      expect(b.pontos[0]![2] - b.raioM!).toBeGreaterThanOrEqual(topoMalha - 1e-9);
    }

    // Nível inexistente: avisa e cai no comportamento legado (topo do pilar).
    const inexistente = montar({ arranqueNivelId: 'lv_nao_existe' });
    expect(inexistente.r.avisos.join(' ')).toMatch(/nível "lv_nao_existe".*não encontrado/);
    expect(inexistente.arranques).toHaveLength(4);
    for (const b of inexistente.arranques) {
      expect(b.pontos[b.pontos.length - 1]![2]).toBeCloseTo(2 - cover - rad, 9);
    }

    // Destino abaixo/base da malha (zEnd <= zFoot): avisa e ignora a regra de arranque.
    const insuficiente = montar({ arranqueNivelId: 'lv_0', arranqueDeslocamentoM: -0.4 });
    expect(insuficiente.r.avisos.join(' ')).toMatch(/altura insuficiente para o arranque/);
    expect(insuficiente.arranques).toEqual([]);
    // As malhas continuam geradas (inferior X/Y: 6 × 2 = 12 barras).
    expect(insuficiente.malha).toHaveLength(12);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Ganchos por extremidade, malhas superficiais com ganchos, estribo perimetral de sapata e offsets externos
// ---------------------------------------------------------------------------------------------------------------------

const pontoEmPoligonoLocal = (p: { x: number; y: number }, poly: ReadonlyArray<{ x: number; y: number }>): boolean => {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    const cruza = a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
    if (cruza) dentro = !dentro;
  }
  return dentro;
};

const distanciaBordaPoligonoLocal = (
  p: { x: number; y: number },
  poly: ReadonlyArray<{ x: number; y: number }>,
): number => {
  let min = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 1e-18 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    min = Math.min(min, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return min;
};

describe('armadura: ganchos por ponta, malhas com ganchos, estribo perimetral de sapata e offset externo', () => {
  it('valida e normaliza ganchoInicio/ganchoFim', () => {
    const base: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 };
    expect(validarArmadura([{ ...base, ganchoInicio: 90, ganchoFim: '135' }])).toEqual([]);
    expect(validarArmadura([{ ...base, ganchoInicio: 'reta', ganchoFim: 'nenhum' }])).toEqual([]);
    expect(validarArmadura([{ ...base, ganchoInicio: 45 }]).join(' ')).toContain('ganchoInicio');
    expect(validarArmadura([{ ...base, ganchoFim: 'x' }]).join(' ')).toContain('ganchoFim');
    const norm = normalizarArmadura([{ ...base, ganchoInicio: 135, ganchoFim: '0' }]);
    expect(norm[0]).toMatchObject({ ganchoInicio: 135, ganchoFim: '0' });
  });

  it('pilar: pé (início) e topo (fim) com ganchos independentes, uma ponta reta e legado igual', () => {
    const montar = (extra: Partial<ArmaduraDef>) => {
      const p = createEmptyProject();
      const tipo = {
        ...p.columnTypes!['ct_conc_30x30']!,
        armadura: [
          { papel: 'longitudinal', face: 'A', bitolaMm: 12.5, quantidade: 1, ...extra },
          { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
        ] as ArmaduraDef[],
      };
      p.columnTypes!['ct_conc_30x30'] = tipo;
      const col = { ...makeColumn({ id: 'cgh', typeId: 'ct_conc_30x30', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
      p.elements.cgh = col;
      const r = gerarArmaduraEstrutural(p, col, tipo);
      return { r, longs: r.barras.filter((b) => b.papel === 'longitudinal') };
    };
    const cover = 0.025;
    const R = raioDobraCentroM(12.5, 'CA-50');
    const st = 0.0125 / 2;

    // Pé 135°, topo 90°: metadados refletem a ordem início→fim e cada ângulo/trecho/raio.
    const a = montar({ ganchoInicio: 135, ganchoFim: 90 });
    expect(a.r.avisos).toEqual([]);
    expect(a.longs).toHaveLength(1);
    const b = a.longs[0]!;
    conferirBarra(b);
    expect(b.ganchos).toHaveLength(2);
    expect(b.ganchos![0]).toMatchObject({ anguloGraus: 135, comprimentoRetoM: 5 * 0.0125, raioDobraM: R });
    expect(b.ganchos![1]).toMatchObject({ anguloGraus: 90, comprimentoRetoM: 10 * 0.0125, raioDobraM: R });
    expect(distanciaEntre(b.pontos[0]!, b.pontos[1]!)).toBeCloseTo(5 * 0.0125, 9);
    const n = b.pontos.length;
    expect(distanciaEntre(b.pontos[n - 1]!, b.pontos[n - 2]!)).toBeCloseTo(10 * 0.0125, 9);
    for (const pt of b.pontos) {
      expect(0.15 - Math.abs(pt[0])).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
      expect(0.15 - Math.abs(pt[1])).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
      expect(pt[2]).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
      expect(pt[2]).toBeLessThanOrEqual(3 - cover - b.raioM! + 1e-6);
    }
    // O gancho vira para dentro da seção (face A em x negativo -> direção radial +x).
    const xFaceA = -(0.15 - cover - 0.008 - st);
    expect(b.pontos[0]![0]).toBeGreaterThan(xFaceA);
    expect(b.pontos[n - 1]![0]).toBeGreaterThan(xFaceA);

    // Pé reto (`reta`), topo 135°: só um gancho; início da barra fica na altura útil sem dobra.
    const c = montar({ ganchoInicio: 'reta', ganchoFim: 135 });
    expect(c.r.avisos).toEqual([]);
    const bc = c.longs[0]!;
    conferirBarra(bc);
    expect(bc.ganchos).toHaveLength(1);
    expect(bc.ganchos![0]).toMatchObject({ anguloGraus: 135, comprimentoRetoM: 5 * 0.0125 });
    expect(bc.pontos[0]![2]).toBeCloseTo(cover + st, 9);
    expect(distanciaEntre(bc.pontos[bc.pontos.length - 1]!, bc.pontos[bc.pontos.length - 2]!)).toBeCloseTo(5 * 0.0125, 9);

    // Pé 90°, topo reto (`0`): só o gancho do pé.
    const d = montar({ ganchoInicio: 90, ganchoFim: 0 });
    expect(d.r.avisos).toEqual([]);
    const bd = d.longs[0]!;
    conferirBarra(bd);
    expect(bd.ganchos).toHaveLength(1);
    expect(bd.ganchos![0]).toMatchObject({ anguloGraus: 90, comprimentoRetoM: 10 * 0.0125 });
    expect(distanciaEntre(bd.pontos[0]!, bd.pontos[1]!)).toBeCloseTo(10 * 0.0125, 9);
    expect(bd.pontos[bd.pontos.length - 1]![2]).toBeCloseTo(3 - cover - st, 9);

    // Legado `gancho` continua igual às duas pontas; `ganchoInicio` sobrescreve só o pé.
    const legado = montar({ gancho: 90 });
    const explicito = montar({ ganchoInicio: 90, ganchoFim: 90 });
    expect(legado.r.avisos).toEqual([]);
    expect(explicito.r.avisos).toEqual([]);
    const bl = legado.longs[0]!;
    const be = explicito.longs[0]!;
    expect(bl.ganchos!.map((g) => g.anguloGraus)).toEqual([90, 90]);
    expect(bl.comprimentoM).toBeCloseTo(be.comprimentoM, 9);
    expect(bl.pontos.length).toBe(be.pontos.length);
    for (let i = 0; i < bl.pontos.length; i++) {
      expect(distanciaEntre(bl.pontos[i]!, be.pontos[i]!)).toBeLessThan(1e-9);
    }
    const override = montar({ gancho: 90, ganchoInicio: 135 });
    expect(override.r.avisos).toEqual([]);
    expect(override.longs[0]!.ganchos!.map((g) => g.anguloGraus)).toEqual([135, 90]);

    // Pilar circular: mesmos campos por ponta e ganchos dentro do círculo.
    const pr = createEmptyProject();
    const tr = {
      ...pr.columnTypes!['ct_round_30']!,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6, ganchoInicio: 90, ganchoFim: 135 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ] as ArmaduraDef[],
    };
    pr.columnTypes!['ct_round_30'] = tr;
    const cr = { ...makeColumn({ id: 'cgr', typeId: 'ct_round_30', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    const rr = gerarArmaduraEstrutural(pr, cr, tr);
    expect(rr.avisos).toEqual([]);
    const roundLongs = rr.barras.filter((x) => x.papel === 'longitudinal');
    expect(roundLongs).toHaveLength(6);
    for (const bl2 of roundLongs) {
      conferirBarra(bl2);
      expect(bl2.ganchos!.map((g) => g.anguloGraus)).toEqual([90, 135]);
      for (const pt of bl2.pontos) {
        expect(Math.hypot(pt[0], pt[1]) + bl2.raioM!).toBeLessThanOrEqual(0.15 - cover + 1e-6);
      }
    }
  });

  it('viga: extremidade A (início) e B (fim) com ganchos independentes no plano vertical, retos e legado', () => {
    const montar = (regras: ArmaduraDef[]) => {
      const p = createEmptyProject();
      const tipo = { ...p.beamTypes!['bt_conc_15x40']!, armadura: regras };
      p.beamTypes!['bt_conc_15x40'] = tipo;
      const beam = { ...makeBeam({ id: 'bgh', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
      p.elements.bgh = beam;
      const r = gerarArmaduraEstrutural(p, beam, tipo);
      return { r, longs: r.barras.filter((b) => b.papel === 'longitudinal') };
    };
    const cover = 0.025;
    const R = raioDobraCentroM(16, 'CA-50');
    const est: ArmaduraDef = { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 };

    const a = montar([{ papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2, ganchoInicio: 135, ganchoFim: 90 }, est]);
    expect(a.r.avisos).toEqual([]);
    expect(a.longs).toHaveLength(2);
    for (const b of a.longs) {
      conferirBarra(b);
      expect(b.ganchos).toHaveLength(2);
      expect(b.ganchos![0]).toMatchObject({ anguloGraus: 135, comprimentoRetoM: 5 * 0.016, raioDobraM: R });
      expect(b.ganchos![1]).toMatchObject({ anguloGraus: 90, comprimentoRetoM: 10 * 0.016, raioDobraM: R });
      expect(distanciaEntre(b.pontos[0]!, b.pontos[1]!)).toBeCloseTo(5 * 0.016, 9);
      const n = b.pontos.length;
      expect(distanciaEntre(b.pontos[n - 1]!, b.pontos[n - 2]!)).toBeCloseTo(10 * 0.016, 9);
      const zShaft = cruzarPlano(b.pontos, 0, 2)[2]!;
      for (const pt of b.pontos) {
        expect(pt[0]).toBeGreaterThanOrEqual(cover + b.raioM! - 1e-6);
        expect(pt[0]).toBeLessThanOrEqual(4 - cover - b.raioM! + 1e-6);
        expect(pt[2]).toBeGreaterThanOrEqual(-0.4 + cover + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(cover + b.raioM! + 1e-6);
      }
      // Face inferior: ganchos dobram para cima (+Z), para dentro da seção.
      expect(b.pontos[0]![2]).toBeGreaterThan(zShaft);
      expect(b.pontos[n - 1]![2]).toBeGreaterThan(zShaft);
    }

    // Uma ponta reta e outra com gancho (A reto, B 135°).
    const c = montar([{ papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 1, ganchoInicio: 0, ganchoFim: 135 }, est]);
    expect(c.r.avisos).toEqual([]);
    const bc = c.longs[0]!;
    conferirBarra(bc);
    expect(bc.ganchos).toHaveLength(1);
    expect(bc.ganchos![0]).toMatchObject({ anguloGraus: 135, comprimentoRetoM: 5 * 0.016 });
    expect(bc.pontos[0]![0]).toBeCloseTo(cover + 0.016 / 2, 9);
    expect(distanciaEntre(bc.pontos[bc.pontos.length - 1]!, bc.pontos[bc.pontos.length - 2]!)).toBeCloseTo(5 * 0.016, 9);

    // Face superior: gancho final 90° dobra para baixo (−Z).
    const d = montar([{ papel: 'longitudinal', face: 'superior', bitolaMm: 16, quantidade: 1, ganchoInicio: 'reta', ganchoFim: 90 }, est]);
    expect(d.r.avisos).toEqual([]);
    const bd = d.longs[0]!;
    conferirBarra(bd);
    expect(bd.ganchos).toHaveLength(1);
    const zd = cruzarPlano(bd.pontos, 0, 2)[2]!;
    expect(bd.pontos[bd.pontos.length - 1]![2]).toBeLessThan(zd);

    // Legado `gancho: 90` igual às duas pontas.
    const legado = montar([{ papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 1, gancho: 90 }, est]);
    const explicito = montar([{ papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 1, ganchoInicio: 90, ganchoFim: 90 }, est]);
    expect(legado.r.avisos).toEqual([]);
    expect(legado.longs[0]!.ganchos!.map((g) => g.anguloGraus)).toEqual([90, 90]);
    expect(legado.longs[0]!.comprimentoM).toBeCloseTo(explicito.longs[0]!.comprimentoM, 9);
  });

  it('malha de sapata e laje: ganchos para cima/baixo dentro da espessura, por ponta, reta em 0 e recorte em furos', () => {
    const cover = 0.025;
    // --- Sapata retangular: inferior sobe (+Z), superior desce (−Z), X/Y e 0 = reta. ---
    const p = createEmptyProject();
    const ft = {
      ...p.footingTypes!['ft_iso_100x100']!,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, quantidade: 1, ganchoInicio: 90, ganchoFim: 135 },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, quantidade: 1, ganchoInicio: 'reta', ganchoFim: 90 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, quantidade: 1, gancho: 0 },
      ] as ArmaduraDef[],
    };
    p.footingTypes!['ft_iso_100x100'] = ft;
    const foot = { ...makeFooting({ id: 'fmh', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p.elements.fmh = foot;
    const rf = gerarArmaduraEstrutural(p, foot, ft);
    expect(rf.avisos).toEqual([]);
    expect(rf.barras).toHaveLength(3);
    const R10 = raioDobraCentroM(10, 'CA-50');
    for (const b of rf.barras) {
      conferirBarra(b);
      expect(b.face === 'inferior' || b.face === 'superior').toBe(true);
      for (const pt of b.pontos) {
        expect(Math.abs(pt[0])).toBeLessThanOrEqual(0.5 - cover - b.raioM! + 1e-6);
        expect(Math.abs(pt[1])).toBeLessThanOrEqual(0.5 - cover - b.raioM! + 1e-6);
        expect(pt[2]).toBeGreaterThanOrEqual(-0.4 + cover + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(0 - cover - b.raioM! + 1e-6);
      }
    }
    const infX = rf.barras.find((b) => b.face === 'inferior' && b.ganchos!.length === 2)!;
    expect(infX).toBeDefined();
    expect(infX.ganchos![0]).toMatchObject({ anguloGraus: 90, comprimentoRetoM: 10 * 0.01, raioDobraM: R10 });
    expect(infX.ganchos![1]).toMatchObject({ anguloGraus: 135, comprimentoRetoM: 5 * 0.01, raioDobraM: R10 });
    const zInfX = -0.4 + cover + 0.005;
    expect(Math.min(...infX.pontos.map((q) => q[2]))).toBeCloseTo(zInfX, 9);
    expect(Math.max(...infX.pontos.map((q) => q[2]))).toBeGreaterThan(zInfX + 0.05);
    expect(distanciaEntre(infX.pontos[0]!, infX.pontos[1]!)).toBeCloseTo(10 * 0.01, 9);
    expect(
      distanciaEntre(infX.pontos[infX.pontos.length - 1]!, infX.pontos[infX.pontos.length - 2]!),
    ).toBeCloseTo(5 * 0.01, 9);

    const supX = rf.barras.find((b) => b.face === 'superior')!;
    expect(supX).toBeDefined();
    expect(supX.ganchos).toHaveLength(1);
    expect(supX.ganchos![0]).toMatchObject({ anguloGraus: 90, comprimentoRetoM: 10 * 0.01 });
    const zSupX = -(cover + 0.005);
    expect(supX.pontos[0]![2]).toBeCloseTo(zSupX, 9);
    expect(Math.max(...supX.pontos.map((q) => q[2]))).toBeCloseTo(zSupX, 9);
    expect(Math.min(...supX.pontos.map((q) => q[2]))).toBeLessThan(zSupX - 0.05);
    expect(supX.pontos[supX.pontos.length - 1]![2]).toBeLessThan(zSupX);

    const reta = rf.barras.find((b) => b.face === 'inferior' && b.ganchos!.length === 0)!;
    expect(reta).toBeDefined();
    expect(reta.pontos).toHaveLength(2);
    expect(reta.comprimentoM).toBeCloseTo(1 - 2 * (cover + 0.005), 9);

    // --- Sapata com outline livre: ganchos continuam dentro do polígono e sobem (+Z). ---
    const pOutline = createEmptyProject();
    const ftOutline = {
      ...pOutline.footingTypes!['ft_iso_100x100']!,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
      ] as ArmaduraDef[],
    };
    pOutline.footingTypes!['ft_iso_100x100'] = ftOutline;
    const outline = [{ x: -0.6, y: -0.4 }, { x: 0.6, y: -0.4 }, { x: 0.6, y: 0.4 }, { x: -0.6, y: 0.4 }];
    const footOutline = { ...makeFooting({ id: 'fooh', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, outline }), order: 1 };
    const ro = gerarArmaduraEstrutural(pOutline, footOutline, ftOutline);
    expect(ro.avisos).toEqual([]);
    expect(ro.barras).toHaveLength(3);
    for (const b of ro.barras) {
      conferirBarra(b);
      expect(b.ganchos).toHaveLength(2);
      for (const pt of b.pontos) {
        expect(Math.abs(pt[0])).toBeLessThanOrEqual(0.6 - cover - b.raioM! + 1e-6);
        expect(Math.abs(pt[1])).toBeLessThanOrEqual(0.4 - cover - b.raioM! + 1e-6);
        expect(pt[2]).toBeGreaterThanOrEqual(-0.4 + cover + b.raioM! - 1e-6);
      }
      const z = -0.4 + cover + b.raioM!;
      expect(Math.max(...b.pontos.map((q) => q[2]))).toBeGreaterThan(z + 0.05);
    }

    // --- Laje com furo: malhas inferior/superior com ganchos, sem atravessar o furo nem a espessura. ---
    const ps = createEmptyProject();
    const ts = {
      ...ps.slabTypes['ls_mac15']!,
      estrutural: true,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, ganchoInicio: 90, ganchoFim: 90 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, ganchoInicio: 90, ganchoFim: 135 },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 20, ganchoInicio: 90, ganchoFim: 90 },
        { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 8, espacamentoCm: 20, ganchoInicio: 90, ganchoFim: 90 },
      ] as ArmaduraDef[],
    };
    ps.slabTypes['ls_mac15'] = ts;
    const slab = {
      ...makeSlab({
        id: 'sh', typeId: 'ls_mac15', levelId: 'lv_0', heightOffset: 0.3,
        boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
        holes: [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }]],
      }),
      order: 1,
    };
    ps.elements.sh = slab;
    const rs = gerarArmaduraEstrutural(ps, slab, ts);
    expect(rs.avisos).toEqual([]);
    expect(rs.barras.length).toBeGreaterThan(20);
    const thickness = 0.17;
    for (const b of rs.barras) {
      conferirBarra(b);
      expect(b.ganchos!.length).toBe(2);
      for (const pt of b.pontos) {
        expect(pontoEmPoligonoLocal({ x: pt[0], y: pt[1] }, [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }])).toBe(true);
        const noFuro = pt[0] > 1 + 1e-7 && pt[0] < 2 - 1e-7 && pt[1] > 1 + 1e-7 && pt[1] < 2 - 1e-7;
        expect(noFuro).toBe(false);
        expect(pt[2]).toBeGreaterThanOrEqual(0.3 - thickness + cover + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(0.3 - cover - b.raioM! + 1e-6);
      }
    }
    // Na face inferior os ganchos sobem; na superior descem.
    for (const face of ['inferior', 'superior'] as const) {
      const subset = rs.barras.filter((b) => b.face === face);
      expect(subset.length).toBeGreaterThan(0);
      for (const b of subset) {
        const zShaft = face === 'inferior' ? 0.3 - thickness + (b.camada === 0 ? cover + 0.004 : cover + 0.008 + 0.004) : 0.3 - (b.camada === 0 ? cover + 0.004 : cover + 0.008 + 0.004);
        if (face === 'inferior') expect(Math.max(...b.pontos.map((q) => q[2]))).toBeGreaterThan(zShaft + 0.03);
        else expect(Math.min(...b.pontos.map((q) => q[2]))).toBeLessThan(zShaft - 0.03);
      }
    }

    // --- Espessura insuficiente: encurta o trecho reto com aviso e, se nem o arco couber, ignora com aviso. ---
    const criarLaje12 = (regra: ArmaduraDef) => {
      const px = createEmptyProject();
      const tx = { ...px.slabTypes['ls_mac12']!, estrutural: true, armadura: [regra] };
      px.slabTypes['ls_mac12'] = tx;
      const sl = { ...makeSlab({ id: 's12', typeId: 'ls_mac12', levelId: 'lv_0', heightOffset: 0.3, boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }), order: 1 };
      px.elements.s12 = sl;
      return gerarArmaduraEstrutural(px, sl, tx);
    };
    const encurtada = criarLaje12({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, quantidade: 3, ganchoInicio: 90, ganchoFim: 0 });
    expect(encurtada.avisos.join(' ')).toMatch(/gancho da malha.*encurtado/);
    expect(encurtada.barras).toHaveLength(3);
    for (const b of encurtada.barras) {
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.ganchos![0]!.comprimentoRetoM).toBeLessThan(10 * 0.01);
      for (const pt of b.pontos) {
        expect(pt[2]).toBeGreaterThanOrEqual(0.18 + cover + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(0.3 - cover - b.raioM! + 1e-6);
      }
    }
    const ignorada = criarLaje12({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 25, quantidade: 3, gancho: 90 });
    expect(ignorada.avisos.join(' ')).toMatch(/gancho da malha.*não cabe.*barra reta/);
    expect(ignorada.barras).toHaveLength(3);
    for (const b of ignorada.barras) {
      expect(b.ganchos).toEqual([]);
      expect(b.pontos).toHaveLength(2);
    }
  });

  it('parede: malha horizontal/vertical com ganchos por extremidade (legado e campos novos)', () => {
    const p = createEmptyProject();
    const base = p.wallTypes['wt_conc15']!;
    const tipo = {
      ...base,
      estrutural: true,
      armadura: [
        { papel: 'malha', direcao: 'horizontal', face: 'A', bitolaMm: 8, quantidade: 2, ganchoInicio: 90, ganchoFim: 0 },
        { papel: 'malha', direcao: 'vertical', face: 'A', bitolaMm: 8, quantidade: 2, ganchoInicio: 'reta', ganchoFim: 90 },
      ] as ArmaduraDef[],
    };
    p.wallTypes['wt_conc15'] = tipo;
    const w = { ...makeWall({ id: 'wgh', typeId: 'wt_conc15', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }), order: 1 };
    p.elements.wgh = w;
    const r = gerarArmaduraEstrutural(p, w, tipo);
    expect(r.avisos).toEqual([]);
    expect(r.barras).toHaveLength(4);
    for (const b of r.barras) {
      conferirBarra(b);
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.pontos.length).toBeGreaterThan(2);
      const xs = b.pontos.map((q) => q[0]);
      const horizontal = Math.max(...xs) - Math.min(...xs) > 1;
      // A vertical é a camada externa (face + cob + raio); a horizontal fica na camada interna (+Ø).
      const yFace = horizontal ? 0.184 / 2 - 0.025 - 0.008 - 0.004 : 0.184 / 2 - 0.025 - 0.004;
      for (const pt of b.pontos) {
        expect(pt[0]).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
        expect(pt[0]).toBeLessThanOrEqual(4 - 0.025 - b.raioM! + 1e-6);
        expect(pt[1]).toBeCloseTo(yFace, 9);
        expect(pt[2]).toBeGreaterThanOrEqual(0.025 + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(3 - 0.025 - b.raioM! + 1e-6);
      }
    }
  });

  it('sapata: estribo perimetral fechado (papel estribo e legado borda), retângulo e outline livre, faces e ganchos 135/90/180/0', () => {
    const R8 = raioDobraCentroM(8, 'CA-50');
    const cover = 0.025;
    const rad8 = 0.004;
    const inset = cover + rad8;
    const gerar = (opts: { face?: 'inferior' | 'superior' | 'ambas'; gancho?: 0 | 90 | 135 | 180; papel?: 'estribo' | 'borda'; outline?: Array<{ x: number; y: number }> } = {}) => {
      const p = createEmptyProject();
      const regra: ArmaduraDef = {
        papel: opts.papel ?? 'estribo',
        ...(opts.face ? { face: opts.face } : {}),
        bitolaMm: 8,
        ...(opts.gancho !== undefined ? { gancho: opts.gancho } : {}),
      };
      const tipo = { ...p.footingTypes!['ft_iso_100x100']!, armadura: [regra] };
      p.footingTypes!['ft_iso_100x100'] = tipo;
      const foot = {
        ...makeFooting({
          id: 'fest',
          typeId: 'ft_iso_100x100',
          levelId: 'lv_0',
          at: { x: 0, y: 0 },
          ...(opts.outline ? { outline: opts.outline } : {}),
        }),
        order: 1,
      };
      p.elements.fest = foot;
      const r = gerarArmaduraEstrutural(p, foot, tipo);
      return { r, regra };
    };
    const perimRounded = 4 * ((1 - 2 * inset) - 2 * R8) + 2 * Math.PI * R8;

    // Retângulo, face inferior (default), gancho padrão 135°.
    const base = gerar({ face: 'inferior' });
    expect(base.r.avisos).toEqual([]);
    expect(base.r.barras).toHaveLength(1);
    const b0 = base.r.barras[0]!;
    expect(b0.papel).toBe('estribo');
    expect(b0.face).toBe('inferior');
    conferirBarra(b0);
    expect(b0.ganchos).toHaveLength(2);
    for (const g of b0.ganchos!) {
      expect(g.anguloGraus).toBe(135);
      expect(g.comprimentoRetoM).toBeCloseTo(5 * 0.008, 9);
      expect(g.raioDobraM).toBeCloseTo(R8, 9);
    }
    expect(b0.pontos.length).toBeGreaterThan(12);
    expect(b0.comprimentoM).toBeGreaterThan(perimRounded);
    const maxX0 = Math.max(...b0.pontos.map((q) => q[0]));
    const minX0 = Math.min(...b0.pontos.map((q) => q[0]));
    const maxY0 = Math.max(...b0.pontos.map((q) => q[1]));
    const minY0 = Math.min(...b0.pontos.map((q) => q[1]));
    expect(maxX0).toBeCloseTo(0.5 - inset, 6);
    expect(minX0).toBeCloseTo(-(0.5 - inset), 6);
    expect(maxY0).toBeCloseTo(0.5 - inset, 6);
    expect(minY0).toBeCloseTo(-(0.5 - inset), 6);
    for (const pt of b0.pontos) {
      expect(pt[2]).toBeCloseTo(-0.4 + inset, 9);
      expect(Math.abs(pt[0])).toBeLessThanOrEqual(0.5 - inset + 1e-6);
      expect(Math.abs(pt[1])).toBeLessThanOrEqual(0.5 - inset + 1e-6);
    }
    // O laço dá uma volta completa ao redor do centro (soma dos ângulos ≈ 2π).
    let giro = 0;
    for (let i = 0; i < b0.pontos.length; i++) {
      const p = b0.pontos[i]!;
      const q = b0.pontos[(i + 1) % b0.pontos.length]!;
      giro += Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]);
    }
    expect(Math.abs(giro)).toBeGreaterThan(2 * Math.PI * 0.95);
    expect(Math.abs(giro)).toBeLessThan(2 * Math.PI * 1.5);

    // Faces superior e ambas (1 ou 2 estribos).
    const sup = gerar({ face: 'superior' });
    expect(sup.r.avisos).toEqual([]);
    expect(sup.r.barras).toHaveLength(1);
    expect(sup.r.barras[0]!.face).toBe('superior');
    for (const pt of sup.r.barras[0]!.pontos) expect(pt[2]).toBeCloseTo(-inset, 9);
    const ambas = gerar({ face: 'ambas' });
    expect(ambas.r.avisos).toEqual([]);
    expect(ambas.r.barras).toHaveLength(2);
    expect(ambas.r.barras.map((b) => b.face).sort()).toEqual(['inferior', 'superior']);
    expect(ambas.r.barras[0]!.pontos[0]![2]).not.toBeCloseTo(ambas.r.barras[1]!.pontos[0]![2], 6);

    // Ganchos 90/135/180/0 (0 = laço fechado sem gancho).
    for (const gancho of [90, 135, 180, 0] as const) {
      const rg = gerar({ face: 'inferior', gancho });
      expect(rg.r.avisos, `gancho=${gancho}`).toEqual([]);
      expect(rg.r.barras).toHaveLength(1);
      const bg = rg.r.barras[0]!;
      conferirBarra(bg);
      for (const pt of bg.pontos) {
        expect(pt[2]).toBeCloseTo(-0.4 + inset, 9);
        expect(Math.abs(pt[0])).toBeLessThanOrEqual(0.5 - inset + 1e-6);
        expect(Math.abs(pt[1])).toBeLessThanOrEqual(0.5 - inset + 1e-6);
      }
      if (gancho === 0) {
        expect(bg.ganchos).toEqual([]);
        expect(Math.abs(bg.comprimentoM - perimRounded)).toBeLessThan(1e-3);
        expect(distanciaEntre(bg.pontos[0]!, bg.pontos[bg.pontos.length - 1]!)).toBeLessThan(1e-9);
      } else {
        expect(bg.ganchos).toHaveLength(2);
        for (const g of bg.ganchos!) {
          expect(g.anguloGraus).toBe(gancho);
          expect(g.comprimentoRetoM).toBeCloseTo(comprimentoRetoGanchoM(8, gancho), 9);
          expect(g.raioDobraM).toBeCloseTo(R8, 9);
        }
        expect(bg.comprimentoM).toBeGreaterThan(perimRounded);
      }
    }

    // Outline livre (polígono côncavo em L): única barra contínua dentro do contorno com margem de cobrimento.
    const outlineL = [
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
      { x: 0.5, y: 0.0 },
      { x: 0.0, y: 0.0 },
      { x: 0.0, y: 0.5 },
      { x: -0.5, y: 0.5 },
    ];
    const rl = gerar({ face: 'inferior', outline: outlineL });
    expect(rl.r.avisos).toEqual([]);
    expect(rl.r.barras).toHaveLength(1);
    const bl = rl.r.barras[0]!;
    conferirBarra(bl);
    expect(bl.ganchos).toHaveLength(2);
    expect(bl.pontos.length).toBeGreaterThan(16);
    for (const pt of bl.pontos) {
      expect(pontoEmPoligonoLocal({ x: pt[0], y: pt[1] }, outlineL)).toBe(true);
      expect(distanciaBordaPoligonoLocal({ x: pt[0], y: pt[1] }, outlineL)).toBeGreaterThanOrEqual(inset - 1e-4);
    }
    expect(bl.comprimentoM).toBeGreaterThan(2.5);

    // Legado `borda` em sapata gera o mesmo estribo perimetral (geometria idêntica; papel preservado).
    const legado = gerar({ face: 'inferior', papel: 'borda' });
    const novo = gerar({ face: 'inferior', papel: 'estribo' });
    expect(legado.r.avisos).toEqual([]);
    expect(novo.r.avisos).toEqual([]);
    expect(legado.r.barras).toHaveLength(1);
    expect(legado.r.barras[0]!.papel).toBe('borda');
    expect(legado.r.barras[0]!.comprimentoM).toBeCloseTo(novo.r.barras[0]!.comprimentoM, 9);
    expect(legado.r.barras[0]!.pontos.length).toBe(novo.r.barras[0]!.pontos.length);
    for (let i = 0; i < legado.r.barras[0]!.pontos.length; i++) {
      expect(distanciaEntre(legado.r.barras[0]!.pontos[i]!, novo.r.barras[0]!.pontos[i]!)).toBeLessThan(1e-9);
    }
  });

  it('sapata: estribo perimetral distribui laços horizontais em Z por quantidade/espacamento e preserva o legado por face', () => {
    const cover = 0.025;
    const rad8 = 0.004;
    const inset = cover + rad8;
    const lo = -0.4 + inset;
    const hi = -inset;
    const meio = (lo + hi) / 2;
    const gerar = (armadura: ArmaduraDef[], outline?: Array<{ x: number; y: number }>) => {
      const p = createEmptyProject();
      const tipo = { ...p.footingTypes!['ft_iso_100x100']!, armadura };
      p.footingTypes!['ft_iso_100x100'] = tipo;
      const foot = {
        ...makeFooting({
          id: 'fdist',
          typeId: 'ft_iso_100x100',
          levelId: 'lv_0',
          at: { x: 0, y: 0 },
          ...(outline ? { outline } : {}),
        }),
        order: 1,
      };
      p.elements.fdist = foot;
      return gerarArmaduraEstrutural(p, foot, tipo);
    };
    const est = (extra: Partial<ArmaduraDef> = {}): ArmaduraDef => ({ papel: 'estribo', bitolaMm: 8, ...extra });
    const zsDasBarras = (r: ArmaduraGerada): number[] =>
      r.barras.map((b) => b.pontos[0]![2]).sort((a, b) => a - b);
    const conferirHorizontais = (r: ArmaduraGerada, zEsperados: number[]): void => {
      expect(r.avisos).toEqual([]);
      expect(r.barras).toHaveLength(zEsperados.length);
      const ordenadas = [...r.barras].sort((a, b) => a.pontos[0]![2] - b.pontos[0]![2]);
      ordenadas.forEach((b, i) => {
        conferirBarra(b);
        expect(b.papel).toBe('estribo');
        const z = zEsperados[i]!;
        for (const pt of b.pontos) {
          expect(pt[2]).toBeCloseTo(z, 9);
          expect(Math.abs(pt[0])).toBeLessThanOrEqual(0.5 - inset + 1e-6);
          expect(Math.abs(pt[1])).toBeLessThanOrEqual(0.5 - inset + 1e-6);
        }
        // Laço no offset do estribo (faces externas do contorno deslocado).
        expect(Math.max(...b.pontos.map((pt) => pt[0]))).toBeCloseTo(0.5 - inset, 6);
        expect(Math.min(...b.pontos.map((pt) => pt[0]))).toBeCloseTo(-(0.5 - inset), 6);
        expect(Math.max(...b.pontos.map((pt) => pt[1]))).toBeCloseTo(0.5 - inset, 6);
        expect(Math.min(...b.pontos.map((pt) => pt[1]))).toBeCloseTo(-(0.5 - inset), 6);
      });
    };

    // quantidade: 3 laços horizontais em lo, meio e hi (face metadado 'ambas' quando ausente).
    const q3 = gerar([est({ quantidade: 3 })]);
    conferirHorizontais(q3, [lo, meio, hi]);
    expect(q3.barras.every((b) => b.face === 'ambas' && b.ganchos!.length === 2)).toBe(true);
    expect(q3.barras.every((b) => b.ganchos!.every((g) => g.anguloGraus === 135))).toBe(true);

    // quantidade: 1 laço no meio da espessura.
    const q1 = gerar([est({ quantidade: 1, face: 'inferior' })]);
    conferirHorizontais(q1, [meio]);
    expect(q1.barras[0]!.face).toBe('inferior');

    // quantidade/espacamento ignoram `face` para escolher Z; o metadado preserva a face informada (ou 'ambas').
    const q2Sup = gerar([est({ quantidade: 2, face: 'superior' })]);
    conferirHorizontais(q2Sup, [lo, hi]);
    expect(q2Sup.barras.every((b) => b.face === 'superior')).toBe(true);
    const q3Inf = gerar([est({ quantidade: 3, face: 'inferior' })]);
    conferirHorizontais(q3Inf, [lo, meio, hi]);
    expect(q3Inf.barras.every((b) => b.face === 'inferior')).toBe(true);

    // espacamentoCm: 20 cm em espessura 0,4 m (faixa útil lo..hi = 0,342 m) -> 2 vãos uniformizados -> 3 laços.
    const sp20 = gerar([est({ espacamentoCm: 20 })]);
    conferirHorizontais(sp20, [lo, meio, hi]);
    // espacamentoCm: 10 cm -> 4 vãos uniformizados -> 5 laços (inclui as pontas).
    const sp10 = gerar([est({ espacamentoCm: 10 })]);
    const passo10 = (hi - lo) / 4;
    conferirHorizontais(sp10, [0, 1, 2, 3, 4].map((i) => lo + passo10 * i));

    // Legado sem quantidade/espacamento: face inferior/superior/ambas/ausente preservado.
    const legInf = gerar([est({ face: 'inferior' })]);
    conferirHorizontais(legInf, [lo]);
    expect(legInf.barras[0]!.face).toBe('inferior');
    const legSup = gerar([est({ face: 'superior' })]);
    conferirHorizontais(legSup, [hi]);
    expect(legSup.barras[0]!.face).toBe('superior');
    const legAmbas = gerar([est({ face: 'ambas' })]);
    conferirHorizontais(legAmbas, [lo, hi]);
    expect(legAmbas.barras.map((b) => b.face).sort()).toEqual(['inferior', 'superior']);
    const legAusente = gerar([est()]);
    conferirHorizontais(legAusente, [lo, hi]);
    expect(legAusente.barras.map((b) => b.face).sort()).toEqual(['inferior', 'superior']);

    // Outline livre côncavo em L: distribuição idêntica em Z e todos os laços/ganchos dentro do contorno com cobrimento.
    const outlineL = [
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
      { x: 0.5, y: 0.0 },
      { x: 0.0, y: 0.0 },
      { x: 0.0, y: 0.5 },
      { x: -0.5, y: 0.5 },
    ];
    const rl = gerar([est({ quantidade: 3 })], outlineL);
    expect(rl.avisos).toEqual([]);
    expect(rl.barras).toHaveLength(3);
    const zsL = zsDasBarras(rl);
    expect(zsL[0]).toBeCloseTo(lo, 9);
    expect(zsL[1]).toBeCloseTo(meio, 9);
    expect(zsL[2]).toBeCloseTo(hi, 9);
    for (const b of rl.barras) {
      conferirBarra(b);
      expect(b.ganchos).toHaveLength(2);
      const z = b.pontos[0]![2];
      for (const pt of b.pontos) {
        expect(pt[2]).toBeCloseTo(z, 9);
        const p2 = { x: pt[0]!, y: pt[1]! };
        expect(pontoEmPoligonoLocal(p2, outlineL)).toBe(true);
        expect(distanciaBordaPoligonoLocal(p2, outlineL)).toBeGreaterThanOrEqual(inset - 1e-4);
      }
    }
  });

  it('sapata: estribo perimetral fecha com dois ganchos num canto convexo (estilo pilar/viga), 90/135/180/0, dentro do concreto', () => {
    const R8 = raioDobraCentroM(8, 'CA-50');
    const cover = 0.025;
    const rad8 = 0.004;
    const inset = cover + rad8;
    const W = 0.5 - inset;
    const perimRounded = 4 * ((1 - 2 * inset) - 2 * R8) + 2 * Math.PI * R8;
    const gerar = (gancho: 0 | 90 | 135 | 180) => {
      const p = createEmptyProject();
      const tipo = {
        ...p.footingTypes!['ft_iso_100x100']!,
        armadura: [{ papel: 'estribo', face: 'inferior', bitolaMm: 8, gancho } as ArmaduraDef],
      };
      p.footingTypes!['ft_iso_100x100'] = tipo;
      const foot = {
        ...makeFooting({ id: 'fcanto', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 } }),
        order: 1,
      };
      p.elements.fcanto = foot;
      return gerarArmaduraEstrutural(p, foot, tipo);
    };
    const cantosOffset = [
      { x: W, y: W },
      { x: W, y: -W },
      { x: -W, y: W },
      { x: -W, y: -W },
    ];
    const cantoMaisProximo = (p: { x: number; y: number }): number => {
      let melhor = 0;
      let dMin = Infinity;
      cantosOffset.forEach((c, i) => {
        const d = Math.hypot(p.x - c.x, p.y - c.y);
        if (d < dMin) {
          dMin = d;
          melhor = i;
        }
      });
      return melhor;
    };
    const pontosDoGancho = (b: ArmaduraBarra, indice: number): Array<{ x: number; y: number; z: number }> => {
      const g = b.ganchos![indice]!;
      return b.pontos.slice(g.inicioIndice!, g.fimIndice! + 1).map((pt) => ({ x: pt[0], y: pt[1], z: pt[2] }));
    };

    for (const gancho of [90, 135, 180, 0] as const) {
      const r = gerar(gancho);
      expect(r.avisos, `gancho=${gancho}`).toEqual([]);
      expect(r.barras).toHaveLength(1);
      const b = r.barras[0]!;
      conferirBarra(b);
      expect(b.pontos.length).toBeGreaterThan(12);
      for (const pt of b.pontos) {
        expect(pt[2]).toBeCloseTo(-0.4 + inset, 9);
        expect(Math.abs(pt[0])).toBeLessThanOrEqual(W + 1e-6);
        expect(Math.abs(pt[1])).toBeLessThanOrEqual(W + 1e-6);
        // Dentro do concreto com a margem do estribo (cobrimento + raio) em todas as faces.
        expect(0.5 - Math.abs(pt[0])).toBeGreaterThanOrEqual(inset - 1e-6);
        expect(0.5 - Math.abs(pt[1])).toBeGreaterThanOrEqual(inset - 1e-6);
      }
      if (gancho === 0) {
        expect(b.ganchos).toEqual([]);
        expect(Math.abs(b.comprimentoM - perimRounded)).toBeLessThan(1e-3);
        expect(distanciaEntre(b.pontos[0]!, b.pontos[b.pontos.length - 1]!)).toBeLessThan(1e-9);
        continue;
      }
      expect(b.ganchos).toHaveLength(2);
      for (const g of b.ganchos!) {
        expect(g.anguloGraus).toBe(gancho);
        expect(g.comprimentoRetoM).toBeCloseTo(comprimentoRetoGanchoM(8, gancho), 9);
        expect(g.raioDobraM).toBeCloseTo(R8, 9);
        expect(g.inicioIndice).toBeGreaterThanOrEqual(0);
        expect(g.fimIndice).toBeGreaterThan(g.inicioIndice!);
      }
      expect(b.comprimentoM).toBeGreaterThan(perimRounded);

      const h0 = pontosDoGancho(b, 0);
      const h1 = pontosDoGancho(b, 1);
      expect(h0.length).toBeGreaterThanOrEqual(4);
      expect(h1.length).toBeGreaterThanOrEqual(4);
      // Os dois ganchos ficam no mesmo canto convexo do contorno deslocado e abraçam esse canto.
      const cantoH0 = new Set(h0.map(cantoMaisProximo));
      const cantoH1 = new Set(h1.map(cantoMaisProximo));
      expect(cantoH0.size).toBe(1);
      expect(cantoH1.size).toBe(1);
      const canto = [...cantoH0][0]!;
      expect([...cantoH1][0]).toBe(canto);
      const cantoPt = cantosOffset[canto]!;
      for (const pt of [...h0, ...h1]) {
        expect(Math.hypot(pt.x - cantoPt.x, pt.y - cantoPt.y)).toBeLessThan(0.16);
      }
      // As dobras de fechamento dos dois ganchos compartilham/sobrepõem o arco do canto.
      let sobrepoem = false;
      for (const a of h0) {
        for (const c of h1) {
          if (Math.hypot(a.x - c.x, a.y - c.y) < 1e-6) {
            sobrepoem = true;
            break;
          }
        }
        if (sobrepoem) break;
      }
      expect(sobrepoem).toBe(true);
    }
  });

  it('sapata: estribo perimetral é externo às malhas/ganchos/arranque (margem extra) e sem estribo mantém margens antigas', () => {
    const montar = (comEstribo: boolean) => {
      const p = createEmptyProject();
      const regras: ArmaduraDef[] = [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20, ganchoInicio: 90, ganchoFim: 90 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 20, ganchoInicio: 135, ganchoFim: 135 },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, espacamentoCm: 20, ganchoInicio: 90, ganchoFim: 90 },
        { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 10, espacamentoCm: 20, ganchoInicio: 90, ganchoFim: 90 },
        ...(comEstribo ? [{ papel: 'estribo', face: 'ambas', bitolaMm: 8 } as ArmaduraDef] : []),
        { papel: 'arranque', bitolaMm: 10, quantidade: 4 },
      ];
      const tipo = { ...p.footingTypes!['ft_iso_100x100']!, armadura: regras };
      p.footingTypes!['ft_iso_100x100'] = tipo;
      const col = { ...makeColumn({ id: 'cex', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 2 }), order: 1 };
      const foot = { ...makeFooting({ id: 'fex', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'cex' }), order: 2 };
      p.elements.cex = col;
      p.elements.fex = foot;
      const r = gerarArmaduraEstrutural(p, foot, tipo);
      return { r };
    };

    const com = montar(true);
    expect(com.r.avisos).toEqual([]);
    const est = com.r.barras.filter((b) => b.papel === 'estribo');
    const malha = com.r.barras.filter((b) => b.papel === 'malha');
    const arranques = com.r.barras.filter((b) => b.papel === 'arranque');
    expect(est).toHaveLength(2);
    expect(malha).toHaveLength(24);
    expect(arranques).toHaveLength(4);
    expect(malha.every((b) => b.ganchos!.length === 2)).toBe(true);

    const cover = 0.025;
    const estD = 0.008;
    const radEst = estD / 2;
    const rad10 = 0.005;
    const insetEst = cover + radEst; // centro do estribo = cob + Øest/2
    const margemMalha = Math.max(cover, cover) + estD + rad10; // 0.038
    const maxAbs = (barras: readonly ArmaduraBarra[]): number =>
      Math.max(...barras.flatMap((b) => b.pontos.flatMap((q) => [Math.abs(q[0]), Math.abs(q[1])])));
    const maxEst = maxAbs(est);
    const maxMalha = maxAbs(malha);
    const maxArranque = maxAbs(arranques);
    expect(maxEst).toBeCloseTo(0.5 - insetEst, 6);
    expect(maxMalha).toBeLessThanOrEqual(0.5 - margemMalha + 1e-6);
    // O estribo fica mais próximo da borda (maior coordenada) que qualquer malha/gancho/arranque.
    expect(maxEst).toBeGreaterThan(maxMalha + 0.005);
    expect(maxEst - maxMalha).toBeGreaterThanOrEqual(radEst + rad10 - 1e-6);
    expect(maxArranque).toBeLessThanOrEqual(0.5 - margemMalha + 1e-6);
    // Todos os ganchos das malhas também ficam dentro do esquadro interno do estribo.
    for (const b of malha) {
      for (const pt of b.pontos) {
        expect(Math.abs(pt[0])).toBeLessThanOrEqual(0.5 - margemMalha + 1e-6);
        expect(Math.abs(pt[1])).toBeLessThanOrEqual(0.5 - margemMalha + 1e-6);
      }
    }

    // Sem estribo perimetral: malhas voltam à margem antiga cob + Øbarra/2 (mais próximas da borda).
    const sem = montar(false);
    expect(sem.r.avisos).toEqual([]);
    const maxMalhaSem = maxAbs(sem.r.barras.filter((b) => b.papel === 'malha'));
    expect(maxMalhaSem).toBeCloseTo(0.5 - (cover + rad10), 6);
    expect(maxMalhaSem).toBeGreaterThan(maxMalha + 0.005);
  });

  it('sapata: arranque gancho 0 = barra reta, ganchoInicio sobrescreve o pé e mantém apoio na malha inferior', () => {
    const montar = (extra: Partial<ArmaduraDef>) => {
      const p = createEmptyProject();
      const tipo = {
        ...p.footingTypes!['ft_iso_100x100']!,
        armadura: [
          { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
          { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
          { papel: 'arranque', bitolaMm: 10, quantidade: 4, ...extra },
        ] as ArmaduraDef[],
      };
      p.footingTypes!['ft_iso_100x100'] = tipo;
      const col = { ...makeColumn({ id: 'cag', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 2 }), order: 1 };
      const foot = { ...makeFooting({ id: 'fag', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'cag' }), order: 2 };
      p.elements.cag = col;
      p.elements.fag = foot;
      const r = gerarArmaduraEstrutural(p, foot, tipo);
      return { r, arranques: r.barras.filter((b) => b.papel === 'arranque') };
    };
    const zFoot = -0.35;
    const reto = montar({ gancho: 0 });
    expect(reto.r.avisos).toEqual([]);
    expect(reto.arranques).toHaveLength(4);
    for (const b of reto.arranques) {
      conferirBarra(b);
      expect(b.ganchos).toEqual([]);
      expect(b.pontos).toHaveLength(2);
      expect(b.pontos[0]![2]).toBeCloseTo(zFoot, 9);
      expect(b.pontos[1]![2]).toBeCloseTo(2 - 0.025 - 0.005, 9);
      expect(b.comprimentoM).toBeCloseTo(b.pontos[1]![2] - b.pontos[0]![2], 9);
    }
    // `gancho:0` + `ganchoInicio:90` faz o pé dobrado (override do pé).
    const override = montar({ gancho: 0, ganchoInicio: 90 });
    expect(override.r.avisos).toEqual([]);
    expect(override.arranques).toHaveLength(4);
    for (const b of override.arranques) {
      conferirBarra(b);
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.pontos.length).toBeGreaterThan(4);
      expect(b.pontos[0]![2]).toBeCloseTo(zFoot, 9);
    }
    // `gancho:90` + `ganchoInicio:0` gera pé reto (sem dobra).
    const retoOverride = montar({ gancho: 90, ganchoInicio: 0 });
    expect(retoOverride.r.avisos).toEqual([]);
    for (const b of retoOverride.arranques) {
      expect(b.ganchos).toEqual([]);
      expect(b.pontos).toHaveLength(2);
      expect(b.pontos[0]![2]).toBeCloseTo(zFoot, 9);
    }
    // Legado `gancho: 90` continua com pé dobrado 90°.
    const legado = montar({ gancho: 90 });
    expect(legado.r.avisos).toEqual([]);
    for (const b of legado.arranques) {
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.anguloGraus).toBe(90);
      expect(b.pontos.length).toBeGreaterThan(4);
    }
  });

  it.skipIf(!existsSync(join(homedir(), 'Documentos', 'Projetos', 'Projeto sem título (16)', 'projeto.hestia.json')))(
    'projeto real (read-only): 6 pilares retangulares com 29 barras, 6 vigas e 1 sapata sem avisos indevidos',
    () => {
      const caminho = join(homedir(), 'Documentos', 'Projetos', 'Projeto sem título (16)', 'projeto.hestia.json');
      const projeto = migrateProject(JSON.parse(readFileSync(caminho, 'utf8')));
      const elementos = Object.values(projeto.elements);
      const typeIdDe = (e: (typeof elementos)[number]): string | undefined => {
        const t = (e as { typeId?: unknown }).typeId;
        return typeof t === 'string' ? t : undefined;
      };
      const pilaresRet = elementos.filter((e) => {
        if (e.kind !== 'column') return false;
        const tipo = projeto.columnTypes?.[typeIdDe(e) ?? ''];
        return tipo?.shape !== 'round' && (tipo?.armadura?.length ?? 0) > 0;
      });
      expect(pilaresRet).toHaveLength(6);
      for (const e of pilaresRet) {
        const tipo = projeto.columnTypes?.[typeIdDe(e) ?? ''];
        expect(tipo).toBeDefined();
        const r = gerarArmaduraEstrutural(projeto, e, tipo);
        expect(r.avisos).toEqual([]);
        expect(r.barras).toHaveLength(29);
        for (const b of r.barras) conferirBarra(b);
      }
      const vigas = elementos.filter((e) => {
        if (e.kind !== 'beam') return false;
        return (projeto.beamTypes?.[typeIdDe(e) ?? '']?.armadura?.length ?? 0) > 0;
      });
      expect(vigas).toHaveLength(6);
      for (const e of vigas) {
        const tipo = projeto.beamTypes?.[typeIdDe(e) ?? ''];
        expect(tipo).toBeDefined();
        const r = gerarArmaduraEstrutural(projeto, e, tipo);
        expect(r.avisos).toEqual([]);
        expect(r.barras.length).toBeGreaterThan(0);
        for (const b of r.barras) conferirBarra(b);
      }
      const sapatas = elementos.filter((e) => {
        if (e.kind !== 'footing') return false;
        return (projeto.footingTypes?.[typeIdDe(e) ?? '']?.armadura?.length ?? 0) > 0;
      });
      expect(sapatas).toHaveLength(1);
      for (const e of sapatas) {
        const tipo = projeto.footingTypes?.[typeIdDe(e) ?? ''];
        expect(tipo).toBeDefined();
        const r = gerarArmaduraEstrutural(projeto, e, tipo);
        expect(r.avisos).toEqual([]);
        expect(r.barras.length).toBeGreaterThan(0);
        for (const b of r.barras) conferirBarra(b);
      }
      // Pilar circular do projeto: se tiver regras, gera armadura válida; se não tiver, aviso legítimo sem barras.
      const circular = elementos.find((e) => e.kind === 'column' && typeIdDe(e) === 'ct_round_30');
      expect(circular).toBeDefined();
      const tipoCirc = projeto.columnTypes?.['ct_round_30'];
      const rCircular = gerarArmaduraEstrutural(projeto, circular!, tipoCirc);
      if (Array.isArray(tipoCirc?.armadura) && tipoCirc.armadura.length > 0) {
        expect(rCircular.avisos).toEqual([]);
        expect(rCircular.barras.length).toBeGreaterThan(0);
        for (const b of rCircular.barras) conferirBarra(b);
      } else {
        expect(rCircular.barras).toEqual([]);
        expect(rCircular.avisos.join(' ')).toMatch(/não possui regras de armadura/);
      }
    },
  );
});

describe('armadura: malha inclinada e piso com ganchos', () => {
  it('laje inclinada (slope): malha com ganchos mantém o z acompanhando a espessura e a inclinação', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.slabTypes['ls_mac12']!,
      estrutural: true,
      layers: [{ function: 'structure' as const, materialId: 'mat_concreto', thickness: 0.25, wraps: false }],
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
        { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 8, quantidade: 2, ganchoInicio: 135, ganchoFim: 180 },
      ] as ArmaduraDef[],
    };
    p.slabTypes['ls_mac12'] = tipo;
    const slab = {
      ...makeSlab({
        id: 's_slope',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        heightOffset: 0.3,
        boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
        slope: { percent: 5, origin: { x: 0, y: 0 }, dir: { x: 1, y: 0 } },
      }),
      order: 1,
    };
    p.elements.s_slope = slab;
    const r = gerarArmaduraEstrutural(p, slab, tipo);
    expect(r.avisos).toEqual([]);
    expect(r.barras.length).toBeGreaterThan(0);
    const cover = 0.025;
    const topoEm = (x: number): number => 0.3 + 0.05 * x;
    for (const b of r.barras) {
      conferirBarra(b);
      expect(b.ganchos!.length).toBeGreaterThan(0);
      for (const pt of b.pontos) {
        const topo = topoEm(pt[0]!);
        expect(pt[2]).toBeGreaterThanOrEqual(topo - 0.25 + cover + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(topo - cover - b.raioM! + 1e-6);
      }
    }
    // O eixo da barra X inferior (camada 0) acompanha linearmente a inclinação (sem degrau de z).
    const xInf = r.barras.find((b) => b.face === 'inferior')!;
    const meio = cruzarPlano(xInf.pontos, 0, 2);
    expect(meio[2]).toBeCloseTo(topoEm(2) - 0.25 + cover + 0.004, 6);
    const xSup = r.barras.find((b) => b.face === 'superior')!;
    expect(xSup.ganchos!.map((g) => g.anguloGraus)).toEqual([135, 180]);
  });

  it('piso estrutural: malha com ganchos por extremidade e dentro da espessura', () => {
    const p = createEmptyProject();
    const tipo = {
      ...p.floorTypes['ft_laje12']!,
      estrutural: true,
      layers: [{ function: 'structure' as const, materialId: 'mat_concreto', thickness: 0.25, wraps: false }],
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, quantidade: 2, ganchoInicio: 90, ganchoFim: 180 },
      ] as ArmaduraDef[],
    };
    p.floorTypes['ft_laje12'] = tipo;
    const floor = {
      ...makeFloor({ id: 'fl_hook', typeId: 'ft_laje12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }] }),
      order: 1,
    };
    p.elements.fl_hook = floor;
    const r = gerarArmaduraEstrutural(p, floor, tipo);
    expect(r.avisos).toEqual([]);
    expect(r.barras).toHaveLength(2);
    for (const b of r.barras) {
      conferirBarra(b);
      expect(b.ganchos!.map((g) => g.anguloGraus)).toEqual([90, 180]);
      for (const pt of b.pontos) {
        expect(pt[2]).toBeGreaterThanOrEqual(-0.25 + 0.025 + b.raioM! - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(-0.025 - b.raioM! + 1e-6);
      }
    }
  });

});

describe('armadura: dobras configuráveis, sapata piramidal, bloco/gaiola e estacas', () => {
  it('validarArmadura: modos auto/ateFaceOposta/fixo e comprimentos', () => {
    const base: ArmaduraDef = { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, gancho: 90 };
    expect(validarArmadura([{ ...base, dobraInicioModo: 'auto' }])).toEqual([]);
    expect(validarArmadura([{ ...base, dobraInicioModo: 'ateFaceOposta' }])).toEqual([]);
    expect(validarArmadura([{ ...base, dobraInicioModo: 'fixo', dobraInicioMm: 120 }])).toEqual([]);
    expect(validarArmadura([{ ...base, dobraInicioModo: 'fixo', dobraInicioDiametros: 12 }])).toEqual([]);
    expect(validarArmadura([{ ...base, dobraInicioModo: 'x' as never }]).join(' ')).toContain('dobraInicioModo');
    expect(validarArmadura([{ ...base, dobraInicioModo: 'fixo' }]).join(' ')).toMatch(/exige informar/);
    expect(validarArmadura([{ ...base, dobraInicioModo: 'fixo', dobraInicioMm: 100, dobraInicioDiametros: 10 }]).join(' ')).toMatch(/apenas um/);
    expect(validarArmadura([{ ...base, dobraInicioMm: 100 }]).join(' ')).toContain('dobraInicioMm');
    expect(validarArmadura([{ ...base, gancho: 0, dobraInicioModo: 'ateFaceOposta' }]).join(' ')).toMatch(/ângulo maior que 0/);
    expect(validarArmadura([{ ...base, gancho: 0, dobraInicioModo: 'fixo', dobraInicioMm: 50 }]).join(' ')).toMatch(/ângulo maior que 0/);
  });

  it('sapata retangular: malha com dobra fixa (mm) e até a malha oposta (para junto dela)', () => {
    const p = createEmptyProject();
    const base = p.footingTypes!['ft_iso_100x100']!;
    const tipo: typeof base = {
      ...base,
      width: 2,
      length: 2,
      thickness: 0.5,
      armadura: [
        {
          papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, quantidade: 1,
          ganchoInicio: 90, dobraInicioModo: 'fixo', dobraInicioMm: 100,
        },
      ],
    };
    p.footingTypes!['ft_iso_100x100'] = tipo;
    const ft = { ...makeFooting({ id: 'f_fix', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p.elements.f_fix = ft;
    const r = gerarArmaduraEstrutural(p, ft, tipo);
    expect(r.avisos).toEqual([]);
    const b = r.barras[0]!;
    conferirBarra(b);
    expect(b.ganchos).toHaveLength(1);
    expect(b.ganchos![0]!.anguloGraus).toBe(90);
    const R = raioDobraCentroM(10, 'CA-50');
    const zEixo = -0.5 + 0.025 + 0.005;
    expect(Math.max(...b.pontos.map((q) => q[2]))).toBeCloseTo(zEixo + R + 0.1, 6);
    // ×Ø: 10Ø = 100 mm produz o mesmo comprimento de trecho reto.
    const tipoDiam: typeof base = {
      ...tipo,
      armadura: [{ ...tipo.armadura![0]!, dobraInicioMm: undefined, dobraInicioDiametros: 10 }],
    };
    const rDiam = gerarArmaduraEstrutural(p, ft, tipoDiam);
    expect(rDiam.avisos).toEqual([]);
    expect(Math.max(...rDiam.barras[0]!.pontos.map((q) => q[2]))).toBeCloseTo(zEixo + R + 0.1, 6);

    // Até a malha oposta: a ponta para junto da malha superior (superfície da barra de cima).
    const tipoOposta: typeof base = {
      ...base,
      width: 2,
      length: 2,
      thickness: 0.5,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, quantidade: 1, ganchoInicio: 90, dobraInicioModo: 'ateFaceOposta' },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, quantidade: 1 },
      ],
    };
    const rOp = gerarArmaduraEstrutural(p, ft, tipoOposta);
    expect(rOp.avisos).toEqual([]);
    const inf = rOp.barras.find((x) => x.face === 'inferior')!;
    const sup = rOp.barras.find((x) => x.face === 'superior')!;
    expect(sup.pontos[0]![2]).toBeCloseTo(-0.025 - 0.004, 9);
    // Centro da ponta encosta na superfície inferior da barra superior: z_sup − (r_sup + r_inf).
    expect(Math.max(...inf.pontos.map((q) => q[2]))).toBeCloseTo(sup.pontos[0]![2]! - (0.004 + 0.005), 6);
    // Múltiplas camadas: para junto da camada oposta mais próxima do interior.
    const tipoCamadas: typeof base = {
      ...tipoOposta,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, quantidade: 1, ganchoInicio: 90, dobraInicioModo: 'ateFaceOposta' },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, quantidade: 1, camada: 0 },
        { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 12.5, quantidade: 1, camada: 1 },
      ],
    };
    const rCam = gerarArmaduraEstrutural(p, ft, tipoCamadas);
    expect(rCam.avisos).toEqual([]);
    const infC = rCam.barras.find((x) => x.face === 'inferior')!;
    // camada 1 superior (Ø12,5) fica mais interna: eixo = topo − (cob + Ø8 + Ø12,5/2) = 0 − 0.025 − 0.008 − 0.00625.
    const eixoCamada1 = -(0.025 + 0.008 + 0.00625);
    expect(Math.max(...infC.pontos.map((q) => q[2]))).toBeCloseTo(eixoCamada1 - (0.00625 + 0.005), 6);
  });

  it('pilar: longitudinal com dobra fixa e até a face oposta; viga: dobra até a face oposta', () => {
    const p = createEmptyProject();
    const baseCol = p.columnTypes!['ct_conc_20x40']!;
    const regrasCol: ArmaduraDef[] = [
      { papel: 'longitudinal', bitolaMm: 10, quantidade: 1, face: 'A', ganchoFim: 90, ganchoInicio: 0 },
    ];
    const tipoFixed = { ...baseCol, armadura: [{ ...regrasCol[0]!, dobraFimModo: 'fixo' as const, dobraFimMm: 50 }] };
    const col = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, rotation: 0 }), order: 1 };
    p.elements.c1 = col;
    const hxCol = baseCol.width / 2 - 0.025 - 0.005;
    const rF = gerarArmaduraEstrutural(p, col, tipoFixed);
    expect(rF.avisos).toEqual([]);
    const bF = rF.barras[0]!; conferirBarra(bF);
    expect(Math.max(...bF.pontos.map((q) => q[0]))).toBeCloseTo(-hxCol + raioDobraCentroM(10) + 0.05, 6);

    const tipoOp = { ...baseCol, armadura: [{ ...regrasCol[0]!, dobraFimModo: 'ateFaceOposta' as const }] };
    const rO = gerarArmaduraEstrutural(p, col, tipoOp);
    expect(rO.avisos).toEqual([]);
    const bO = rO.barras[0]!; conferirBarra(bO);
    // A barra da face A (−X) dobra para dentro e o trecho reto chega até a face oposta (+X), descontando cobrimento/raio.
    expect(Math.max(...bO.pontos.map((q) => q[0]))).toBeGreaterThan(hxCol - 0.001);
    expect(Math.max(...bO.pontos.map((q) => q[0]))).toBeLessThanOrEqual(hxCol + 1e-5);

    const baseBeam = p.beamTypes!['bt_conc_15x40']!;
    const tipoB: typeof baseBeam = {
      ...baseBeam,
      armadura: [
        { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 1, ganchoFim: 90, dobraFimModo: 'ateFaceOposta' },
      ],
    };
    const viga = { ...makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }), order: 2 };
    p.elements.v1 = viga;
    const rV = gerarArmaduraEstrutural(p, viga, tipoB);
    expect(rV.avisos).toEqual([]);
    const bV = rV.barras[0]!; conferirBarra(bV);
    // Viga no nível 0: altura 0,4 m (faixa z=-0,4..0). O gancho desce até z0 + cob + raio.
    const zFundo = -0.4 + 0.025 + 0.005;
    expect(Math.min(...bV.pontos.map((q) => q[2]))).toBeCloseTo(zFundo, 5);
    expect(Math.max(...bV.pontos.map((q) => q[2]))).toBeCloseTo(-0.025 - 0.005, 5);
    // Viga com dobra fixa: 50 mm após a dobra, bem acima do fundo.
    const tipoBF = { ...baseBeam, armadura: [{ ...tipoB.armadura![0]!, dobraFimModo: 'fixo' as const, dobraFimMm: 50 }] };
    const rVF = gerarArmaduraEstrutural(p, viga, tipoBF);
    expect(rVF.avisos).toEqual([]);
    const bVF = rVF.barras[0]!; conferirBarra(bVF);
    expect(Math.min(...bVF.pontos.map((q) => q[2]))).toBeGreaterThan(zFundo + 0.1);
  });

  it('sapata piramidal: malha superior no retângulo do topo, inferior na base e estribo variando com a seção', () => {
    const p = createEmptyProject();
    const base = p.footingTypes!['ft_iso_100x100']!;
    const tipo: typeof base = {
      ...base,
      shape: 'piramidal',
      width: 2, length: 2, thickness: 0.6,
      topWidth: 1, topLength: 1, baseHeight: 0.2,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, espacamentoCm: 20 },
        { papel: 'estribo', bitolaMm: 8, quantidade: 3, gancho: 135 },
      ],
    };
    p.footingTypes!['ft_iso_100x100'] = tipo;
    const ft = { ...makeFooting({ id: 'f_pir', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p.elements.f_pir = ft;
    const r = gerarArmaduraEstrutural(p, ft, tipo);
    expect(r.avisos).toEqual([]);
    for (const b of r.barras) conferirBarra(b);
    const inf = r.barras.filter((b) => b.face === 'inferior');
    const sup = r.barras.filter((b) => b.face === 'superior');
    expect(inf.length).toBeGreaterThan(0);
    expect(sup.length).toBeGreaterThan(0);
    const maxXInf = Math.max(...inf.flatMap((b) => b.pontos.map((q) => Math.abs(q[0]))));
    const maxYSup = Math.max(...sup.flatMap((b) => b.pontos.map((q) => Math.abs(q[1]))));
    expect(maxXInf).toBeGreaterThan(0.8);
    // Malha superior limitada ao retângulo do topo (1×1) menos margem/cobrimento: nunca chega à metade da base (±1).
    expect(maxYSup).toBeLessThan(0.5);
    const est = r.barras.filter((b) => b.papel === 'estribo');
    expect(est).toHaveLength(3);
    const larguras = est.map((b) => {
      const xs = b.pontos.map((q) => q[0]);
      return Math.max(...xs) - Math.min(...xs);
    }).sort((a, b) => a - b);
    expect(larguras[0]).toBeLessThan(larguras[1]!);
    expect(larguras[1]).toBeLessThan(larguras[2]!);
    expect(larguras[2]).toBeCloseTo(2 - 2 * (0.025 + 0.004), 4);
    expect(larguras[0]).toBeLessThan(1.2);
  });

  it('bloco sob estaca: gaiola de estribos horizontais/verticais XZ+YZ, estribo vertical diagonal pelo eixo e estacas reutilizáveis', () => {
    const p = createEmptyProject();
    const base = p.footingTypes!['ft_bloco_80x80']!;
    p.pileTypes = {
      pt_redondo: {
        id: 'pt_redondo', name: 'Estaca redonda', code: 'E1', description: '', radiusM: 0.15, materialId: 'mat_concreto',
        secaoArmadura: 'circular',
        armadura: [
          { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6 },
          { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20 },
        ],
      },
      pt_quadrado: {
        id: 'pt_quadrado', name: 'Estaca quadrada', code: 'E2', description: '', radiusM: 0.15, materialId: 'mat_concreto',
        secaoArmadura: 'quadrada',
        armadura: [
          { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
          { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20 },
        ],
      },
    };
    const tipo: typeof base = {
      ...base,
      shape: 'blocoEstaca',
      width: 1.2, length: 1.2, thickness: 0.6,
      piles: [
        { pileTypeId: 'pt_redondo', x: -0.3, y: -0.3, penetracaoM: 0.08, trechoAbaixoM: 4 },
        { pileTypeId: 'pt_quadrado', x: 0.3, y: 0.3, penetracaoM: 0.1, trechoAbaixoM: 5 },
      ],
      armadura: [
        { papel: 'estribo', bitolaMm: 8, quantidade: 2, gancho: 135 },
        { papel: 'estriboVertical', direcao: 'x', bitolaMm: 8, quantidade: 2, gancho: 135 },
        { papel: 'estriboVertical', direcao: 'y', bitolaMm: 8, quantidade: 3, gancho: 135 },
        { papel: 'diagonalX', bitolaMm: 8, quantidade: 1, gancho: 135 },
      ],
    };
    p.footingTypes!['ft_bloco_80x80'] = tipo;
    const ft = { ...makeFooting({ id: 'f_bl', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p.elements.f_bl = ft;
    const r = gerarArmaduraEstrutural(p, ft, tipo);
    expect(r.avisos).toEqual([]);
    for (const b of r.barras) conferirBarra(b);
    expect(r.barras.filter((b) => b.papel === 'estriboVertical' && b.pontos[0]![0] !== undefined)).toHaveLength(2 + 3);

    const estVert = r.barras.filter((b) => b.papel === 'estriboVertical');
    expect(estVert).toHaveLength(5);
    // 2 laços XZ (estações em Y) + 3 laços YZ (estações em X); alturas percorrem o bloco dentro do cobrimento.
    const xz = estVert.slice(0, 2);
    const yz = estVert.slice(2);
    const extX = (b: ArmaduraBarra) => Math.max(...b.pontos.map((q) => q[0])) - Math.min(...b.pontos.map((q) => q[0]));
    const extY = (b: ArmaduraBarra) => Math.max(...b.pontos.map((q) => q[1])) - Math.min(...b.pontos.map((q) => q[1]));
    expect(xz.every((b) => extX(b) > 1.0)).toBe(true);
    expect(yz.every((b) => extY(b) > 1.0)).toBe(true);
    // Camadas diferentes: o 2º laço XZ fica ligeiramente mais interno que o 1º (sem coincidir no cruzamento).
    expect(extY(xz[1]!)).toBeLessThan(extY(xz[0]!) + 1e-9);
    for (const b of estVert) {
      const zs = b.pontos.map((q) => q[2]!);
      expect(Math.min(...zs)).toBeGreaterThanOrEqual(-0.6 + 0.025 + 0.004 - 1e-5);
      expect(Math.max(...zs)).toBeLessThanOrEqual(0 + 0.025 - 0.004 + 1e-5);
      expect(b.ganchos!.length).toBe(2);
    }

    const diag = r.barras.filter((b) => b.papel === 'diagonalX');
    // Por padrão (ambas as direções): dois estribos verticais fechados, um em cada plano diagonal (y=x e y=-x no
    // bloco quadrado), cada um com 2 ganchos no canto.
    expect(diag).toHaveLength(2);
    const inner = 1.2 / 2 - 0.025 - 0.004;
    const planos = new Set<string>();
    for (const dLoop of diag) {
      expect(dLoop.pontos.length).toBeGreaterThan(20);
      expect(dLoop.ganchos).toHaveLength(2);
      expect(dLoop.ganchos!.every((g) => g.anguloGraus === 135)).toBe(true);
      const emYIgualX = dLoop.pontos.every((q) => Math.abs(q[0] - q[1]) < 1e-5);
      const emYIgualMenosX = dLoop.pontos.every((q) => Math.abs(q[0] + q[1]) < 1e-5);
      expect(emYIgualX || emYIgualMenosX).toBe(true);
      planos.add(emYIgualX ? 'A' : 'B');
      for (const q of dLoop.pontos) {
        expect(Math.abs(q[0])).toBeLessThanOrEqual(inner + 1e-5);
        expect(Math.abs(q[1])).toBeLessThanOrEqual(inner + 1e-5);
        expect(q[2]).toBeGreaterThanOrEqual(-0.6 + 0.025 + 0.004 - 1e-5);
        expect(q[2]).toBeLessThanOrEqual(-0.025 - 0.004 + 1e-5);
      }
      expect(Math.min(...dLoop.pontos.map((q) => q[0]))).toBeCloseTo(-inner, 4);
      expect(Math.max(...dLoop.pontos.map((q) => q[0]))).toBeCloseTo(inner, 4);
      expect(Math.min(...dLoop.pontos.map((q) => q[2]))).toBeCloseTo(-0.6 + 0.025 + 0.004, 4);
      expect(Math.max(...dLoop.pontos.map((q) => q[2]))).toBeCloseTo(-0.025 - 0.004, 4);
    }
    expect(planos).toEqual(new Set(['A', 'B']));

    // Estacas: redonda tem 6 long + estribos circulares; quadrada tem 4 long + estribos quadrados.
    const long = r.barras.filter((b) => b.papel === 'longitudinal');
    expect(long).toHaveLength(6 + 4);
    const longQuad = long.filter((b) => Math.hypot(b.pontos[0]![0] - 0.3, b.pontos[0]![1] - 0.3) < 0.15);
    expect(longQuad).toHaveLength(4);
    // 4 cantos formam quadrado em planta (mesmo |x| e |y| nos 4 pontos).
    const cantos = longQuad.map((b) => ({ x: b.pontos[0]![0]!, y: b.pontos[0]![1]! }));
    expect(new Set(cantos.map((c) => Math.abs(c.x - 0.3).toFixed(4))).size).toBe(1);
    expect(new Set(cantos.map((c) => Math.abs(c.y - 0.3).toFixed(4))).size).toBe(1);
    // Longitudinais chegam ao topo do bloco (ancoragem) e à ponta da estaca com cobrimento.
    const longRedondo = long.slice(0, 6);
    for (const b of longRedondo) {
      expect(Math.min(...b.pontos.map((q) => q[2]))).toBeCloseTo(-0.6 - 4 + 0.025 + 0.00625, 4);
      expect(Math.max(...b.pontos.map((q) => q[2]))).toBeCloseTo(0 - 0.025 - 0.00625, 4);
    }
    const estacasEstribo = r.barras.filter((b) => b.papel === 'estribo');
    expect(estacasEstribo.length).toBeGreaterThan(2); // 2 horizontais do bloco + estribos das estacas
    // Estribo quadrado da estaca 2: projeção em planta quadrada (mesma largura e altura).
    const estPile = r.barras.filter((b) => b.papel === 'estribo' && b.pontos[0]![2]! < -0.6);
    expect(estPile.length).toBeGreaterThan(0);
    const extQuadX = Math.max(...estPile[estPile.length - 1]!.pontos.map((q) => q[0])) - Math.min(...estPile[estPile.length - 1]!.pontos.map((q) => q[0]));
    const extQuadY = Math.max(...estPile[estPile.length - 1]!.pontos.map((q) => q[1])) - Math.min(...estPile[estPile.length - 1]!.pontos.map((q) => q[1]));
    expect(extQuadX).toBeGreaterThan(0);
    expect(extQuadY).toBeCloseTo(extQuadX, 5);
  });

  it('bloco sob estaca sem regras próprias ainda gera armadura das estacas (resumo do projeto)', () => {
    const p = createEmptyProject();
    const base = p.footingTypes!['ft_bloco_80x80']!;
    p.pileTypes = {
      pt_x: {
        id: 'pt_x', name: 'Estaca', code: 'E', description: '', radiusM: 0.15, materialId: 'mat_concreto',
        armadura: [
          { papel: 'longitudinal', bitolaMm: 10, quantidade: 4, gancho: 90 },
          { papel: 'estribo', bitolaMm: 5, quantidade: 3 },
        ],
      },
    };
    const tipo: typeof base = {
      ...base, shape: 'blocoEstaca', width: 1, length: 1, thickness: 0.5,
      piles: [{ pileTypeId: 'pt_x', x: 0, y: 0, penetracaoM: 0.08, trechoAbaixoM: 3 }],
      armadura: [],
    };
    p.footingTypes!['ft_bloco_80x80'] = tipo;
    const ft = { ...makeFooting({ id: 'f_so_est', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p.elements.f_so_est = ft;
    const r = gerarArmaduraEstrutural(p, ft, tipo);
    expect(r.avisos).toEqual([]);
    expect(r.barras).toHaveLength(7);
    expect(resumoArmaduraProjeto(p).pesoTotalKg).toBeGreaterThan(0);
  });

  it('tipos padrão de sapata já vêm pré-configurados e geram armadura sem avisos', () => {
    const p = createEmptyProject();
    const casos: Array<[string, string]> = [
      ['ft_iso_100x100', 'retangular'],
      ['ft_iso_150x150', 'retangular'],
      ['ft_pir_150x150', 'piramidal'],
      ['ft_bloco_80x80', 'blocoEstaca'],
    ];
    for (const [typeId, shape] of casos) {
      const tipo = p.footingTypes![typeId]!;
      expect(tipo.shape, typeId).toBe(shape);
      expect(tipo.armadura?.length ?? 0, typeId).toBeGreaterThan(0);
      const ft = { ...makeFooting({ id: `f_${typeId}`, typeId, levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
      p.elements[ft.id] = ft;
      const r = gerarArmaduraEstrutural(p, ft, tipo);
      expect(r.avisos, typeId).toEqual([]);
      expect(r.barras.length, typeId).toBeGreaterThan(0);
      for (const b of r.barras) conferirBarra(b);
    }
    const bloco = p.footingTypes!['ft_bloco_80x80']!;
    expect(bloco.piles).toHaveLength(1);
    expect(bloco.piles![0]).toMatchObject({ pileTypeId: 'pt_conc_30', x: 0, y: 0 });
    expect(bloco.piles![0]!.penetracaoM).toBeGreaterThan(0);
    expect(p.footingTypes!['ft_pir_150x150']!.baseHeight).toBe(0);
    expect(DEFAULT_PILE_TYPES.find((x) => x.id === 'pt_conc_30')!.armadura?.length ?? 0).toBeGreaterThan(0);
  });

  it('sapata piramidal com altura reta zero: todas as armaduras respeitam o cobrimento mínimo (inclusive em faces inclinadas)', () => {
    const p = createEmptyProject();
    const base = p.footingTypes!['ft_pir_150x150']!;
    const col = { ...makeColumn({ id: 'c_pir', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    p.elements.c_pir = col;
    const regras: ArmaduraDef[] = [
      { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 },
      { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 },
      { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 15 },
      { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 8, espacamentoCm: 15 },
      { papel: 'estribo', bitolaMm: 8, quantidade: 3, gancho: 135 },
      { papel: 'arranque', bitolaMm: 12.5, quantidade: 4 },
    ];
    const tipo: typeof base = { ...base, baseHeight: 0, armadura: regras };
    p.footingTypes!['ft_pir_150x150'] = tipo;
    const ft = { ...makeFooting({ id: 'f_pir_all', typeId: 'ft_pir_150x150', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c_pir' }), order: 2 };
    p.elements.f_pir_all = ft;
    const r = gerarArmaduraEstrutural(p, ft, tipo);
    expect(r.barras.length).toBeGreaterThan(0);
    const dims = footingShapeDims(tipo);
    const z0 = -dims.thickness;
    const z1 = 0;
    const kx = (dims.width - dims.topWidth) / (2 * dims.slopedHeight);
    const ky = (dims.length - dims.topLength) / (2 * dims.slopedHeight);
    const Fx = Math.hypot(1, kx);
    const Fy = Math.hypot(1, ky);
    const cover = 0.025;
    let pior: { papel: string; dist: number; pt: number[] } | null = null;
    for (const b of r.barras) {
      if (b.papel === 'arranque') continue; // o arranque entra no pilar acima do topo
      const rad = b.bitolaMm / 2000;
      for (const pt of b.pontos) {
        const [x, y, z] = pt;
        const distTop = z1 - z - rad;
        const distBottom = z - z0 - rad;
        const sl = (dims.width / 2 - kx * (z - z0) - x) / Fx - rad;
        const sr = (dims.width / 2 - kx * (z - z0) + x) / Fx - rad;
        const sf = (dims.length / 2 - ky * (z - z0) - y) / Fy - rad;
        const sb = (dims.length / 2 - ky * (z - z0) + y) / Fy - rad;
        const d = Math.min(distTop, distBottom, sl, sr, sf, sb);
        if (!pior || d < pior.dist) pior = { papel: b.papel, dist: d, pt: [x, y, z] };
        expect(d, `${b.papel} ponto ${pt.map((v) => v.toFixed(4)).join(',')}`).toBeGreaterThanOrEqual(cover - 1e-5);
      }
    }
    expect(pior).not.toBeNull();
    // Malha superior fica dentro do retângulo do topo (75×75 cm) menos cobrimento.
    const sup = r.barras.filter((b) => b.face === 'superior');
    expect(sup.length).toBeGreaterThan(0);
    for (const b of sup) {
      for (const q of b.pontos) {
        expect(Math.abs(q[0]!)).toBeLessThanOrEqual(dims.topWidth / 2 - cover + 1e-5);
        expect(Math.abs(q[1]!)).toBeLessThanOrEqual(dims.topLength / 2 - cover + 1e-5);
      }
    }
  });

  it('longitudinal da estaca: termina no topo do bloco menos recobrimento ou em altura personalizada limitada ao máximo', () => {
    const p = createEmptyProject();
    const base = p.footingTypes!['ft_bloco_80x80']!;
    const regrasEstaca = (extra: Partial<ArmaduraDef> = {}): ArmaduraDef[] => [
      { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, ...extra },
      { papel: 'estribo', bitolaMm: 5, quantidade: 2 },
    ];
    const tipo: typeof base = {
      ...base,
      shape: 'blocoEstaca', width: 0.8, length: 0.8, thickness: 0.6,
      piles: [{ pileTypeId: 'pt_altura', x: 0, y: 0, penetracaoM: 0.1, trechoAbaixoM: 4 }],
      armadura: [],
    };
    p.footingTypes!['ft_bloco_80x80'] = tipo;
    const ft = { ...makeFooting({ id: 'f_alt', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p.elements.f_alt = ft;
    const gerar = (extra: Partial<ArmaduraDef>) => {
      p.pileTypes = {
        pt_altura: {
          id: 'pt_altura', name: 'Estaca', code: 'E', description: '', radiusM: 0.15, materialId: 'mat_concreto',
          armadura: regrasEstaca(extra),
        },
      };
      return gerarArmaduraEstrutural(p, ft, tipo);
    };
    const zTopoPadrao = 0 - 0.025 - 0.0125 / 2; // topo do bloco (0) − cobrimento − raio
    const padrao = gerar({});
    expect(padrao.avisos).toEqual([]);
    for (const b of padrao.barras.filter((x) => x.papel === 'longitudinal')) {
      expect(Math.max(...b.pontos.map((q) => q[2]))).toBeCloseTo(zTopoPadrao, 9);
    }
    // Altura personalizada = 0,25 m acima da base do bloco (z0=-0,6 → topo em z=-0,35).
    const custom = gerar({ estacaAlturaM: 0.25 });
    expect(custom.avisos).toEqual([]);
    for (const b of custom.barras.filter((x) => x.papel === 'longitudinal')) {
      expect(Math.max(...b.pontos.map((q) => q[2]))).toBeCloseTo(-0.6 + 0.25, 9);
    }
    // Valor acima do máximo (topo do bloco menos recobrimento) é limitado com aviso.
    const excedido = gerar({ estacaAlturaM: 2 });
    expect(excedido.avisos.join(' ')).toMatch(/limitada ao topo do bloco descontado o recobrimento/);
    for (const b of excedido.barras.filter((x) => x.papel === 'longitudinal')) {
      expect(Math.max(...b.pontos.map((q) => q[2]))).toBeCloseTo(zTopoPadrao, 9);
    }
    // Validação aceita o campo opcional e rejeita valor inválido.
    expect(validarArmadura([{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, estacaAlturaM: 0.2 }])).toEqual([]);
    expect(validarArmadura([{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, estacaAlturaM: -1 }]).join(' ')).toContain('estacaAlturaM');
  });


  it('malha de sapata piramidal: quantidade e espaçamento sempre incluem barras nas duas extremidades', () => {
    const p = createEmptyProject();
    const base = p.footingTypes!['ft_pir_150x150']!;
    const ft = { ...makeFooting({ id: 'f_dist', typeId: 'ft_pir_150x150', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p.elements.f_dist = ft;
    const gerar = (regra: ArmaduraDef) => {
      const tipo: FootingType = { ...base, baseHeight: 0, armadura: [regra] };
      p.footingTypes!['ft_pir_150x150'] = tipo;
      return gerarArmaduraEstrutural(p, ft, tipo);
    };
    const linhasX = (r: ArmaduraGerada): Array<{ y: number; span: number }> =>
      r.barras.map((b) => {
        const ys = b.pontos.map((q) => q[1]!);
        const xs = b.pontos.map((q) => q[0]!);
        return { y: ys[0]!, span: Math.max(...xs) - Math.min(...xs) };
      });

    const q4 = gerar({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, quantidade: 4 });
    expect(q4.avisos).toEqual([]);
    const l4 = linhasX(q4).sort((a, b) => a.y - b.y);
    expect(l4).toHaveLength(4);
    expect(l4[0]!.y).toBeLessThan(0);
    expect(l4[3]!.y).toBeGreaterThan(0);
    expect(l4[0]!.y).toBeCloseTo(-l4[3]!.y, 6);
    expect(l4.every((l) => l.span > 1.0)).toBe(true);

    const esp = gerar({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 30 });
    expect(esp.avisos).toEqual([]);
    const lEsp = linhasX(esp).sort((a, b) => a.y - b.y);
    expect(lEsp.length).toBeGreaterThanOrEqual(5);
    expect(lEsp[0]!.y).toBeCloseTo(l4[0]!.y, 6);
    expect(lEsp[lEsp.length - 1]!.y).toBeCloseTo(l4[3]!.y, 6);

    const topY3 = gerar({ papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 8, quantidade: 3 });
    expect(topY3.avisos).toEqual([]);
    const xs = topY3.barras.map((b) => b.pontos[0]![0]!).sort((a, b) => a - b);
    expect(xs).toHaveLength(3);
    expect(xs[0]).toBeLessThan(0);
    expect(xs[2]).toBeGreaterThan(0);
    expect(xs[0]).toBeCloseTo(-xs[2]!, 6);
  });


  it('estribo diagonal: duas direções configuráveis, quantidade/espaçamento e gancho 0', () => {
    const p = createEmptyProject();
    const base = p.footingTypes!['ft_bloco_80x80']!;
    const tipo = (extra: Partial<ArmaduraDef>): FootingType => ({
      ...base,
      shape: 'blocoEstaca', width: 1.2, length: 0.8, thickness: 0.6,
      piles: [],
      armadura: [{ papel: 'diagonalX', bitolaMm: 8, ...extra }],
    });
    const ft = { ...makeFooting({ id: 'f_diag', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p.elements.f_diag = ft;
    const gerar = (extra: Partial<ArmaduraDef>) => {
      const t = tipo(extra);
      p.footingTypes!['ft_bloco_80x80'] = t;
      return gerarArmaduraEstrutural(p, ft, t);
    };
    const D = Math.hypot(1.2, 0.8);
    const nA = { x: -0.8 / D, y: 1.2 / D };
    const nB = { x: 0.8 / D, y: 1.2 / D };
    const deslocamentos = (b: ArmaduraBarra, n: { x: number; y: number }): number[] =>
      b.pontos.map((q) => q[0]! * n.x + q[1]! * n.y);
    const constante = (b: ArmaduraBarra, n: { x: number; y: number }): boolean => {
      const vals = deslocamentos(b, n);
      return Math.max(...vals) - Math.min(...vals) < 1e-5;
    };
    const duas = gerar({ quantidade: 1, gancho: 135 });
    expect(duas.avisos).toEqual([]);
    expect(duas.barras).toHaveLength(2);
    // Um laço em cada direção, ambos atravessando o eixo (deslocamento 0 na perpendicular).
    for (const b of duas.barras) {
      const emA = constante(b, nA);
      const emB = constante(b, nB);
      expect(emA !== emB).toBe(true);
      const n = emA ? nA : nB;
      expect(Math.abs(deslocamentos(b, n)[0]!)).toBeLessThan(1e-5);
      expect(b.ganchos).toHaveLength(2);
    }
    expect(constante(duas.barras[0]!, nA)).toBe(true);
    expect(constante(duas.barras[1]!, nB)).toBe(true);

    const a3 = gerar({ direcao: 'diagonalA', quantidade: 3, gancho: 135 });
    expect(a3.avisos).toEqual([]);
    expect(a3.barras).toHaveLength(3);
    for (const b of a3.barras) expect(constante(b, nA)).toBe(true);
    const offA = a3.barras.map((b) => deslocamentos(b, nA)[0]!).sort((a, b) => a - b);
    expect(offA[0]).toBeLessThan(-0.05);
    expect(offA[1]).toBeCloseTo(0, 1);
    expect(offA[2]).toBeGreaterThan(0.05);
    for (const b of a3.barras) expect(b.ganchos).toHaveLength(2);

    const b1 = gerar({ direcao: 'diagonalB', quantidade: 1, gancho: 0 });
    expect(b1.avisos).toEqual([]);
    expect(b1.barras).toHaveLength(1);
    expect(b1.barras[0]!.ganchos).toEqual([]);
    expect(constante(b1.barras[0]!, nB)).toBe(true);
    expect(Math.abs(deslocamentos(b1.barras[0]!, nB)[0]!)).toBeLessThan(1e-5);

    // Validação aceita as novas direções.
    expect(validarArmadura([{ papel: 'diagonalX', direcao: 'diagonalA', bitolaMm: 8 }])).toEqual([]);
    expect(validarArmadura([{ papel: 'diagonalX', direcao: 'diagonalB', bitolaMm: 8 }])).toEqual([]);
    expect(validarArmadura([{ papel: 'diagonalX', direcao: 'diagonalAmbas', bitolaMm: 8 }])).toEqual([]);
  });
});

describe('armadura: arranque igual ao pilar', () => {
  it('gera uma barra de arranque por longitudinal do pilar com mesma bitola, aço, cobrimento e posição', () => {
    const p = createEmptyProject();
    const colType = {
      ...p.columnTypes!['ct_conc_20x40']!,
      width: 0.4,
      depth: 0.4,
      armadura: [
        { papel: 'longitudinal', face: 'cantos', bitolaMm: 16, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'longitudinal', face: 'A', bitolaMm: 10, quantidade: 2, recobrimentoMm: 35, material: 'CA-60' },
        { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_igual'] = colType;
    const col = { ...makeColumn({ id: 'c_igual', typeId: 'ct_igual', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3, rotation: 0 }), order: 1 };
    p.elements.c_igual = col;
    const ftBase = p.footingTypes!['ft_iso_100x100']!;
    const ftType: FootingType = {
      ...ftBase,
      width: 2, length: 2, thickness: 0.5,
      armadura: [
        { papel: 'arranque', bitolaMm: 10, quantidade: 4, arranqueIgualPilar: true, gancho: 0, recobrimentoMm: 25, material: 'CA-50' },
      ],
    };
    p.footingTypes!['ft_iso_100x100'] = ftType;
    const ft = { ...makeFooting({ id: 'f_igual', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 1, y: 2 }, columnId: 'c_igual' }), order: 2 };
    p.elements.f_igual = ft;

    const rc = gerarArmaduraEstrutural(p, col, colType);
    const longs = rc.barras.filter((b) => b.papel === 'longitudinal');
    expect(longs).toHaveLength(6);
    const rf = gerarArmaduraEstrutural(p, ft, ftType);
    expect(rf.avisos).toEqual([]);
    const arqs = rf.barras.filter((b) => b.papel === 'arranque');
    expect(arqs).toHaveLength(longs.length);
    // O arranque nasce na posição de cada barra do pilar (no nível da junta, topo da sapata) e sobe só o transpasse
    // (40 diâmetros), com a rampa para dentro: nunca cobre a mesma altura nem o mesmo ponto da barra do pilar.
    const noNivelDaJunta = (b: ArmaduraBarra): [number, number, number] => b.pontos.find((q) => Math.abs(q[2] - 0) < 1e-6)!;
    const meio = (b: ArmaduraBarra): [number, number, number] => {
      let melhor = b.pontos[0]!;
      for (const q of b.pontos) if (Math.abs(q[2] - 1.5) < Math.abs(melhor[2] - 1.5)) melhor = q;
      return melhor;
    };
    const assinaturaPilar = (b: ArmaduraBarra): string => `${b.bitolaMm}/${b.material}/${meio(b).slice(0, 2).map((v) => v.toFixed(4)).join(',')}`;
    const assinaturaArranque = (b: ArmaduraBarra): string => `${b.bitolaMm}/${b.material}/${noNivelDaJunta(b).slice(0, 2).map((v) => v.toFixed(4)).join(',')}`;
    expect(arqs.map(assinaturaArranque).sort()).toEqual(longs.map(assinaturaPilar).sort());
    for (const b of arqs) expect(Math.max(...b.pontos.map((q) => q[2]))).toBeCloseTo((40 * b.bitolaMm) / 1000, 4);
    expect(new Set(arqs.map((b) => b.bitolaMm))).toEqual(new Set([10, 16]));
    expect(new Set(arqs.map((b) => b.material))).toEqual(new Set(['CA-50', 'CA-60']));
    expect(arqs.every((b) => b.ganchos!.length === 0)).toBe(true);

    // Opções de término continuam valendo; gancho de pé usa bitola/raio de cada barra do pilar.
    const ftHook: FootingType = {
      ...ftType,
      armadura: [{ papel: 'arranque', bitolaMm: 8, quantidade: 1, arranqueIgualPilar: true, arranqueAlturaM: 0.5, material: 'CA-50', recobrimentoMm: 25 }],
    };
    p.footingTypes!['ft_iso_100x100'] = ftHook;
    const rHook = gerarArmaduraEstrutural(p, ft, ftHook);
    expect(rHook.avisos).toEqual([]);
    const arqsHook = rHook.barras.filter((b) => b.papel === 'arranque');
    expect(arqsHook).toHaveLength(6);
    for (const b of arqsHook) {
      expect(b.ganchos).toHaveLength(1);
      expect(b.ganchos![0]!.raioDobraM).toBeCloseTo(raioDobraCentroM(b.bitolaMm, b.material), 9);
      const coverBarra = (b.bitolaMm === 10 ? 35 : 25) / 1000;
      const radBarra = b.bitolaMm / 2000;
      expect(Math.max(...b.pontos.map((q) => q[2]))).toBeCloseTo(0.5 - coverBarra - radBarra, 4);
    }

    // Personalizado continua usando a própria bitola/quantidade da regra (não as do pilar).
    const ftManual: FootingType = {
      ...ftType,
      armadura: [{ papel: 'arranque', bitolaMm: 12.5, quantidade: 3, gancho: 0, recobrimentoMm: 25, material: 'CA-50' }],
    };
    p.footingTypes!['ft_iso_100x100'] = ftManual;
    const rManual = gerarArmaduraEstrutural(p, ft, ftManual);
    expect(rManual.avisos).toEqual([]);
    const arqsManual = rManual.barras.filter((b) => b.papel === 'arranque');
    expect(arqsManual).toHaveLength(3);
    expect(arqsManual.every((b) => b.bitolaMm === 12.5)).toBe(true);

    // Validação do campo booleano.
    expect(validarArmadura([{ papel: 'arranque', bitolaMm: 10, quantidade: 4, arranqueIgualPilar: true }])).toEqual([]);
    expect(validarArmadura([{ papel: 'arranque', bitolaMm: 10, quantidade: 4, arranqueIgualPilar: 'sim' as never }]).join(' ')).toContain('arranqueIgualPilar');
  });

  it('arranque igual ao pilar funciona em pilar circular e com pilar sem longitudinal (aviso)', () => {
    const p = createEmptyProject();
    const colType = {
      ...p.columnTypes!['ct_round_30']!,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6, material: 'CA-50', recobrimentoMm: 25 },
        { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
      ] as ArmaduraDef[],
    };
    p.columnTypes!['ct_round_30'] = colType;
    const col = { ...makeColumn({ id: 'c_red', typeId: 'ct_round_30', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    p.elements.c_red = col;
    const ftType: FootingType = {
      ...p.footingTypes!['ft_iso_100x100']!,
      width: 2, length: 2, thickness: 0.5,
      armadura: [{ papel: 'arranque', bitolaMm: 10, quantidade: 4, arranqueIgualPilar: true, gancho: 0 }],
    };
    p.footingTypes!['ft_iso_100x100'] = ftType;
    const ft = { ...makeFooting({ id: 'f_red', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c_red' }), order: 2 };
    p.elements.f_red = ft;
    const r = gerarArmaduraEstrutural(p, ft, ftType);
    expect(r.avisos).toEqual([]);
    const arqs = r.barras.filter((b) => b.papel === 'arranque');
    expect(arqs).toHaveLength(6);
    const raios = arqs.map((b) => Math.hypot(b.pontos[0]![0], b.pontos[0]![1]));
    for (const raio of raios) expect(raio).toBeCloseTo(raios[0]!, 9);
    expect(raios[0]).toBeGreaterThan(0.08);

    // Pilar sem regras de armadura: aviso e nenhum arranque.
    p.columnTypes!['ct_sem'] = { ...p.columnTypes!['ct_conc_20x40']!, id: 'ct_sem', armadura: undefined };
    const colSem = { ...makeColumn({ id: 'c_sem', typeId: 'ct_sem', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 3 };
    p.elements.c_sem = colSem;
    const ftSem = { ...ft, id: 'f_sem', columnId: 'c_sem' };
    p.elements.f_sem = ftSem;
    const rSem = gerarArmaduraEstrutural(p, ftSem, ftType);
    expect(rSem.barras).toEqual([]);
    expect(rSem.avisos.join(' ')).toMatch(/não possui longitudinal para o arranque igual ao pilar/);
  });
});
