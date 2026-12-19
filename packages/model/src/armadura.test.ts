import { describe, expect, it } from 'vitest';
import {
  ARMADURA_DOBRAS,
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
  raioDobraCentroM,
  comprimentoRetoGanchoM,
  resumoArmaduraProjeto,
  somarMetrosAco,
  somarPesoAco,
  transformFooting,
  validarArmadura,
  type ArmaduraBarra,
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
