import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  gerarArmaduraEstrutural,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makeSlab,
  makeWall,
  type ArmaduraBarra,
  type ArmaduraDef,
  type Project,
  type SectionView,
} from '@hestia/model';
import {
  CORES_PAPEL_ARMADURA,
  corDaPrimitivaArmadura,
  corDoPapelArmadura,
  planoDaLinhaDeCorte,
  planoDaSecaoView,
  planosDaSecaoView,
  primitivaNoPonto,
  projetarArmaduras,
  projetarArmadurasDaVista,
  projetarArmadurasDeElementos,
  projetarBarrasArmadura,
  recortarPrimitivas,
  validarPlanoDeVista,
  type PlanoDeVista,
  type PontoVista,
} from './index.ts';

const projetoPilar = () => {
  const p = createEmptyProject('Pilar');
  const armadura: ArmaduraDef[] = [
    { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
    { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
  ];
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura };
  const col = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3 }), order: 1 };
  p.elements.c1 = col;
  const gerado = gerarArmaduraEstrutural(p, col, p.columnTypes!['ct_conc_20x40']!);
  return { p, col, gerado };
};

describe('pilar na projeção 2D', () => {
  it('seção horizontal: longitudinais cortadas viram dots; estribo no plano vira linhas', () => {
    const { p, gerado } = projetoPilar();
    const estribos = gerado.barras.filter((b) => b.papel === 'estribo');
    const zCorte = estribos[7]!.pontos[0]![2];
    const plano: PlanoDeVista = {
      origem: [1, 2, zCorte],
      direcao: [1, 0, 0],
      normal: [0, 0, 1],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.5 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    expect(r.avisos).toEqual([]);
    expect(r.modo).toBe('corte');
    expect(r.caixa).toEqual(plano.janela);
    expect(r.dots).toHaveLength(4);
    expect(r.linhas).toHaveLength(4);
    expect(r.primitivas).toHaveLength(8);
    for (const d of r.dots) {
      expect(d).toMatchObject({ tipo: 'dot', papel: 'longitudinal', bitolaMm: 12.5, estado: 'visivel', tracejada: false, motivo: 'corte', elementoId: 'c1' });
      expect(d.diametroM).toBeCloseTo(0.0125, 12);
      expect(d.profundidadeM).toBeCloseTo(0, 12);
    }
    for (const l of r.linhas) {
      expect(l).toMatchObject({ tipo: 'line', papel: 'estribo', bitolaMm: 8, estado: 'visivel', motivo: 'corte' });
      expect(l.espessuraM).toBeCloseTo(0.008, 12);
      expect(l.a).not.toEqual(l.b);
    }
    // O estribo no plano é um retângulo fechado: 4 segmentos, 4 vertices 2D distintos.
    const vertices = new Set(r.linhas.flatMap((l) => [l.a, l.b]).map((q) => `${q.u.toFixed(6)},${q.v.toFixed(6)}`));
    expect(vertices.size).toBe(4);
    // Resumo: 4 longitudinais + 1 estribo visíveis; peso soma o das 5 barras.
    expect(r.resumo.barrasProcessadas).toBe(gerado.barras.length);
    expect(r.resumo.barrasVisiveis).toBe(5);
    expect(r.resumo.barrasOcultas).toBe(0);
    expect(r.resumo.dots).toBe(4);
    expect(r.resumo.linhas).toBe(4);
    expect(r.resumo.primitivasVisiveis).toBe(8);
    expect(r.resumo.primitivasOcultas).toBe(0);
    const pesoEsperado = gerado.barras
      .filter((b) => b.papel === 'longitudinal' || b.id === estribos[7]!.id)
      .reduce((s, b) => s + b.pesoKg, 0);
    expect(r.resumo.pesoVisivelKg).toBeCloseTo(pesoEsperado, 9);
    expect(r.resumo.pesoTotalKg).toBeCloseTo(pesoEsperado, 9);
  });

  it('seção horizontal com mostrarOcultas: estribos além do plano saem como linhas tracejadas ocultas', () => {
    const { p, gerado } = projetoPilar();
    const estribos = gerado.barras.filter((b) => b.papel === 'estribo').sort((a, b) => a.pontos[0]![2] - b.pontos[0]![2]);
    const zCorte = estribos[7]!.pontos[0]![2];
    const plano: PlanoDeVista = {
      origem: [1, 2, zCorte],
      direcao: [1, 0, 0],
      normal: [0, 0, 1],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.5 },
    };
    const r = projetarArmaduras(p, plano, { mostrarOcultas: true });
    const ocultas = r.primitivas.filter((x) => x.estado === 'oculta');
    // Estribos acima do corte ficam além (+z): 8 estribos restantes (16 no total; índice 7 é o do plano).
    const acima = estribos.slice(8);
    expect(acima).toHaveLength(8);
    expect(ocultas).toHaveLength(acima.length * 4);
    for (const o of ocultas) {
      expect(o).toMatchObject({ papel: 'estribo', estado: 'oculta', tracejada: true, motivo: 'projecao' });
      expect(o.profundidadeM).toBeGreaterThan(0);
    }
    expect(r.dots).toHaveLength(4);
    expect(r.linhas.filter((l) => l.estado === 'visivel')).toHaveLength(4);
    expect(r.resumo.barrasOcultas).toBe(acima.length);
    expect(r.resumo.barrasVisiveis).toBe(5);
    expect(r.resumo.pesoTotalKg).toBeCloseTo(r.resumo.pesoVisivelKg + r.resumo.pesoOcultoKg, 9);
  });

  it('elevação: longitudinais viram linhas verticais e estribos geram linhas horizontais + dots de ponta', () => {
    const { p } = projetoPilar();
    const plano: PlanoDeVista = {
      origem: [3, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: 1.5, uMax: 2.5, vMin: -0.5, vMax: 3.5 },
      modo: 'elevacao',
    };
    const r = projetarArmaduras(p, plano);
    expect(r.avisos).toEqual([]);
    expect(r.modo).toBe('elevacao');
    const verticais = r.linhas.filter((l) => l.papel === 'longitudinal');
    expect(verticais).toHaveLength(4);
    for (const l of verticais) {
      expect(l.estado).toBe('visivel');
      expect(l.motivo).toBe('projecao');
      expect(l.a.u).toBeCloseTo(l.b.u, 9);
      expect(Math.abs(l.a.v - l.b.v)).toBeCloseTo(2.95, 9);
    }
    const horizontais = r.linhas.filter((l) => l.papel === 'estribo' && Math.abs(l.a.v - l.b.v) < 1e-9);
    expect(horizontais.length).toBeGreaterThan(0);
    expect(r.dots.length).toBeGreaterThan(0);
    expect(r.dots.every((d) => d.papel === 'estribo' && d.estado === 'visivel' && d.motivo === 'projecao')).toBe(true);
    expect(r.primitivas.some((x) => x.estado === 'oculta')).toBe(false);
  });
});

const projetoViga = () => {
  const p = createEmptyProject('Viga');
  const armadura: ArmaduraDef[] = [
    { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
    { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2 },
    { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
  ];
  p.beamTypes!['bt_conc_15x40'] = { ...p.beamTypes!['bt_conc_15x40']!, armadura };
  const beam = { ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
  p.elements.b1 = beam;
  return p;
};

describe('viga na projeção 2D', () => {
  it('seção transversal em x=2: 4 longitudinais viram dots e o estribo no plano vira retângulo de linhas', () => {
    const p = projetoViga();
    const plano: PlanoDeVista = {
      origem: [2, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.1 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    expect(r.avisos).toEqual([]);
    expect(r.dots).toHaveLength(4);
    expect(r.dots.filter((d) => d.face === 'inferior' && d.bitolaMm === 16)).toHaveLength(2);
    expect(r.dots.filter((d) => d.face === 'superior' && d.bitolaMm === 12.5)).toHaveLength(2);
    expect(r.linhas).toHaveLength(4);
    expect(r.linhas.every((l) => l.papel === 'estribo' && l.estado === 'visivel' && l.motivo === 'corte')).toBe(true);
    // retângulo do estribo: 4 vertices 2D
    expect(new Set(r.linhas.flatMap((l) => [l.a, l.b]).map((q) => `${q.u.toFixed(6)},${q.v.toFixed(6)}`)).size).toBe(4);
    const oculto = projetarArmaduras(p, plano, { mostrarOcultas: true });
    expect(oculto.primitivas.some((x) => x.estado === 'oculta' && x.papel === 'estribo')).toBe(true);
    expect(oculto.dots).toHaveLength(4);
  });

  it('elevação: longitudinais saem como linhas e estribos como linhas verticais + dots das pontas', () => {
    const p = projetoViga();
    const plano: PlanoDeVista = {
      origem: [0, -2, 0],
      direcao: [1, 0, 0],
      normal: [0, 1, 0],
      janela: { uMin: -0.1, uMax: 4.1, vMin: -0.5, vMax: 0.1 },
      modo: 'elevacao',
    };
    const r = projetarArmaduras(p, plano);
    expect(r.avisos).toEqual([]);
    const longs = r.linhas.filter((l) => l.papel === 'longitudinal');
    expect(longs).toHaveLength(4);
    for (const l of longs) {
      expect(l.estado).toBe('visivel');
      expect(l.motivo).toBe('projecao');
      expect(Math.abs(l.b.u - l.a.u)).toBeCloseTo(3.95, 9);
      expect(l.a.v).toBeCloseTo(l.b.v, 9);
    }
    expect(longs.some((l) => Math.abs(l.a.v + 0.375) < 1e-9 && l.bitolaMm === 16)).toBe(true);
    expect(longs.some((l) => Math.abs(l.a.v + 0.025) < 1e-9 && l.bitolaMm === 12.5)).toBe(true);
    expect(r.linhas.some((l) => l.papel === 'estribo')).toBe(true);
    expect(r.dots.length).toBeGreaterThan(0);
    expect(r.primitivas.every((x) => x.estado === 'visivel')).toBe(true);
  });
});

const projetoParede = () => {
  const p = createEmptyProject('Parede');
  const armadura: ArmaduraDef[] = [
    { papel: 'malha', direcao: 'vertical', face: 'A', bitolaMm: 8, espacamentoCm: 20 },
    { papel: 'malha', direcao: 'vertical', face: 'B', bitolaMm: 8, espacamentoCm: 20 },
    { papel: 'malha', direcao: 'horizontal', face: 'ambas', bitolaMm: 8, quantidade: 1 },
    { papel: 'conector', direcao: 'normal', bitolaMm: 6, quantidade: 1 },
  ];
  p.wallTypes['wt_conc15'] = { ...p.wallTypes['wt_conc15']!, estrutural: true, armadura };
  const w = { ...makeWall({ id: 'w1', typeId: 'wt_conc15', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }), order: 1 };
  p.elements.w1 = w;
  const tipo = p.wallTypes['wt_conc15']!;
  const face = 0.184 / 2 - 0.025;
  return { p, w, tipo, face };
};

describe('parede estrutural na projeção 2D', () => {
  it('corte horizontal em z=1,5: malhas verticais cortadas viram dots, malha horizontal e conector no plano viram linhas', () => {
    const { p, tipo, face } = projetoParede();
    const plano: PlanoDeVista = {
      origem: [0, 0, 1.5],
      direcao: [1, 0, 0],
      normal: [0, 0, 1],
      janela: { uMin: -0.5, uMax: 4.5, vMin: -0.5, vMax: 0.5 },
      modo: 'corte',
    };
    const r = projetarArmadurasDeElementos(p, ['w1'], plano);
    expect(r.avisos).toEqual([]);
    // 21 estações verticais × 2 faces = 42 dots; estes são os únicos dots.
    expect(r.dots).toHaveLength(42);
    expect(r.dots.every((d) => d.papel === 'malha' && d.bitolaMm === 8 && d.motivo === 'corte' && d.estado === 'visivel')).toBe(true);
    const linhasMalha = r.linhas.filter((l) => l.papel === 'malha');
    expect(linhasMalha).toHaveLength(2);
    for (const l of linhasMalha) {
      expect(l.motivo).toBe('corte');
      expect(Math.abs(Math.abs(l.a.v) - face)).toBeLessThan(1e-9);
      expect(Math.abs(l.b.u - l.a.u)).toBeCloseTo(3.95, 9);
    }
    const conector = r.linhas.filter((l) => l.papel === 'conector');
    expect(conector).toHaveLength(1);
    expect(conector[0]!.bitolaMm).toBe(6);
    expect(Math.abs(conector[0]!.a.u - 2)).toBeLessThan(1e-9);
    expect(Math.abs(conector[0]!.b.u - 2)).toBeLessThan(1e-9);
    expect(Math.abs(conector[0]!.a.v - conector[0]!.b.v)).toBeCloseTo(2 * face, 9);
    // Gerado tem exatamente as barras esperadas; o resumo vê apenas as que aparecem no corte.
    const gerado = gerarArmaduraEstrutural(p, p.elements.w1!, tipo).barras;
    expect(r.resumo.barrasProcessadas).toBe(gerado.length);
    expect(r.resumo.barrasVisiveis).toBe(42 + 2 + 1);
  });

  it('corte vertical no plano da face A: malhas na face viram linhas e conectores cortados viram dots', () => {
    const { p, face } = projetoParede();
    const plano = planoDaLinhaDeCorte({ x: 0, y: face }, { x: 4, y: face }, 4, {
      janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 },
    });
    const r = projetarArmaduras(p, plano);
    expect(r.dots).toHaveLength(1);
    expect(r.dots[0]).toMatchObject({ papel: 'conector', bitolaMm: 6, motivo: 'corte', estado: 'visivel' });
    expect(r.dots[0]!.u).toBeCloseTo(2, 9);
    expect(r.dots[0]!.v).toBeCloseTo(1.5, 9);
    const linhasMalha = r.linhas.filter((l) => l.papel === 'malha' && l.estado === 'visivel');
    expect(linhasMalha.filter((l) => Math.abs(l.a.u - l.b.u) < 1e-9)).toHaveLength(21);
    expect(linhasMalha.filter((l) => Math.abs(l.a.v - l.b.v) < 1e-9)).toHaveLength(1);
    // Face B (atrás do observador no corte) não aparece nem com mostrarOcultas.
    const comOcultas = projetarArmaduras(p, plano, { mostrarOcultas: true });
    expect(comOcultas.dots).toHaveLength(1);
    expect(comOcultas.primitivas.some((x) => x.estado === 'oculta')).toBe(false);
  });

  it('abertura: regra de abertura gera barras de contorno visíveis na elevação', () => {
    const base = createEmptyProject('Parede com vão');
    base.wallTypes['wt_conc15'] = {
      ...base.wallTypes['wt_conc15']!,
      estrutural: true,
      armadura: [{ papel: 'abertura', face: 'ambas', bitolaMm: 10, quantidade: 1 }],
    };
    const s = new ProjectStore(base);
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_conc15', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
    s.exec({
      type: 'addOpening',
      opening: { id: 'o1', kind: 'door', typeId: 'ot_p80', hostId: 'w1', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' },
    });
    const plano = planoDaLinhaDeCorte({ x: 0, y: -1 }, { x: 4, y: -1 }, 4, {
      janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 },
      modo: 'elevacao',
    });
    const r = projetarArmaduras(s.project, plano);
    expect(r.avisos).toEqual([]);
    const especiais = r.linhas.filter((l) => l.papel === 'abertura');
    expect(especiais).toHaveLength(8);
    expect(especiais.every((l) => l.bitolaMm === 10 && l.estado === 'visivel' && l.motivo === 'projecao')).toBe(true);
    const verticais = especiais.filter((l) => Math.abs(l.a.u - l.b.u) < 1e-9);
    expect(verticais).toHaveLength(4);
    expect(verticais.every((l) => Math.abs(Math.abs(l.a.u - 2) - 0.4) < 1e-9)).toBe(true);
    expect(verticais.every((l) => Math.abs(l.a.v - 0.025) < 1e-9 && Math.abs(l.b.v - 2.1) < 1e-9)).toBe(true);
    const horizontais = especiais.filter((l) => Math.abs(l.a.v - l.b.v) < 1e-9);
    expect(horizontais).toHaveLength(4);
  });

  it('elevação: malhas viram linhas nas duas faces e conectores (vistos de ponta) viram dots', () => {
    const { p } = projetoParede();
    const plano = planoDaLinhaDeCorte({ x: 0, y: -1 }, { x: 4, y: -1 }, 4, {
      janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 },
      modo: 'elevacao',
    });
    const r = projetarArmaduras(p, plano);
    const linhasMalha = r.linhas.filter((l) => l.papel === 'malha');
    expect(linhasMalha).toHaveLength(42 + 2);
    expect(linhasMalha.every((l) => l.estado === 'visivel')).toBe(true);
    expect(r.dots).toHaveLength(1);
    expect(r.dots[0]).toMatchObject({ papel: 'conector', motivo: 'projecao', estado: 'visivel', u: 2, v: 1.5 });
    expect(r.dots[0]!.diametroM).toBeCloseTo(0.006, 12);
  });
});

const projetoLaje = () => {
  const p = createEmptyProject('Laje');
  const armadura: ArmaduraDef[] = [
    { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 },
    { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 },
  ];
  p.slabTypes['ls_mac12'] = { ...p.slabTypes['ls_mac12']!, estrutural: true, armadura };
  const slab = {
    ...makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', heightOffset: 0.3, boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }),
    order: 1,
  };
  p.elements.s1 = slab;
  return p;
};

describe('laje na projeção 2D', () => {
  it('corte vertical em x=2: malha x vira dots, malha y no plano vira linha; recorte pela janela', () => {
    const p = projetoLaje();
    const plano = planoDaLinhaDeCorte({ x: 2, y: 0 }, { x: 2, y: 3 }, 4, {
      janela: { uMin: 0, uMax: 3, vMin: 0, vMax: 1 },
    });
    const r = projetarArmaduras(p, plano);
    expect(r.avisos).toEqual([]);
    expect(r.dots).toHaveLength(16);
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0]).toMatchObject({ papel: 'malha', bitolaMm: 8, motivo: 'corte', estado: 'visivel' });
    expect(r.linhas[0]!.a.v).toBeCloseTo(0.205, 9);
    expect(r.linhas[0]!.b.v).toBeCloseTo(0.205, 9);
    expect(Math.abs(Math.abs(r.linhas[0]!.b.u - r.linhas[0]!.a.u) - 2.95)).toBeLessThan(1e-9);
    expect(r.dots.every((d) => Math.abs(d.v - 0.205) < 1e-9)).toBe(true);
    // mostrarOcultas: 10 barras y além de x=2 viram linhas tracejadas; as 10 aquém são descartadas.
    const com = projetarArmaduras(p, plano, { mostrarOcultas: true });
    expect(com.primitivas.filter((x) => x.estado === 'oculta')).toHaveLength(10);
    expect(com.dots).toHaveLength(16);
    // Profundidade da vista (1 m): as barras além de 1 m do plano somem (só as 5 mais próximas aparecem ocultas).
    const raso = { ...plano, profundidadeMax: 1 };
    expect(projetarArmaduras(p, raso, { mostrarOcultas: true }).primitivas.filter((x) => x.estado === 'oculta')).toHaveLength(5);
    // Janela pequena: dots fora somem e a linha é recortada nos limites.
    const janelaPequena: PlanoDeVista = { ...plano, janela: { uMin: 0.5, uMax: 1.5, vMin: 0, vMax: 0.5 } };
    const rp = projetarArmaduras(p, janelaPequena);
    expect(rp.dots.length).toBeGreaterThan(0);
    expect(rp.dots.every((d) => d.u >= 0.5 - 1e-9 && d.u <= 1.5 + 1e-9 && d.v >= 0 && d.v <= 0.5)).toBe(true);
    expect(rp.dots.length).toBeLessThan(16);
    expect(rp.linhas).toHaveLength(1);
    const lc = rp.linhas[0]!;
    for (const q of [lc.a, lc.b]) {
      expect(q.u).toBeGreaterThanOrEqual(0.5 - 1e-9);
      expect(q.u).toBeLessThanOrEqual(1.5 + 1e-9);
    }
    expect(Math.abs(lc.a.u - 0.5)).toBeLessThan(1e-9);
    expect(Math.abs(lc.b.u - 1.5)).toBeLessThan(1e-9);
  });

  it('piso estrutural também projeta; piso não estrutural não gera barras', () => {
    const p = createEmptyProject('Piso');
    const armadura: ArmaduraDef[] = [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, quantidade: 3 }];
    p.floorTypes['ft_laje12'] = { ...p.floorTypes['ft_laje12']!, estrutural: true, armadura };
    const floor = { ...makeFloor({ id: 'f1', typeId: 'ft_laje12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }] }), order: 1 };
    p.elements.f1 = floor;
    const plano: PlanoDeVista = {
      origem: [1, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: -0.2, uMax: 1.2, vMin: -0.5, vMax: 0.1 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    expect(r.dots).toHaveLength(3);
    expect(r.dots.every((d) => d.papel === 'malha' && Math.abs(d.v - (-0.125)) < 1e-9)).toBe(true);
    // Sem `estrutural` o gerador não produz barras: projeção vazia e sem primitivas.
    const p2 = createEmptyProject('Piso não estrutural');
    p2.floorTypes['ft_laje12'] = { ...p2.floorTypes['ft_laje12']!, armadura };
    p2.elements.f1 = floor;
    expect(projetarArmaduras(p2, plano).primitivas).toHaveLength(0);
  });
});

const projetoSapata = () => {
  const p = createEmptyProject('Sapata');
  const tipoSapata = {
    ...p.footingTypes!['ft_iso_100x100']!,
    armadura: [
      { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
      { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
      { papel: 'arranque', bitolaMm: 10, quantidade: 4 },
    ] as ArmaduraDef[],
  };
  p.footingTypes!['ft_iso_100x100'] = tipoSapata;
  const col = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
  const foot = { ...makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c1' }), order: 2 };
  p.elements.c1 = col;
  p.elements.f1 = foot;
  return { p, foot, tipoSapata };
};

describe('sapata na projeção 2D', () => {
  it('corte vertical x=-0,075: malha x cortada vira dots, arranques no plano viram linhas; malha y além é oculta', () => {
    const { p, foot, tipoSapata } = projetoSapata();
    const plano = planoDaLinhaDeCorte({ x: -0.075, y: 0 }, { x: -0.075, y: 1 }, 3, {
      janela: { uMin: -0.7, uMax: 0.7, vMin: -0.5, vMax: 3.2 },
    });
    const r = projetarArmadurasDeElementos(p, ['f1'], plano);
    expect(r.avisos).toEqual([]);
    // Malha x (6 barras) atravessa o plano x=-0,075 -> 6 dots na face inferior (-0,375).
    expect(r.dots).toHaveLength(6);
    expect(r.dots.every((d) => d.papel === 'malha' && Math.abs(d.v + 0.375) < 1e-9 && d.motivo === 'corte')).toBe(true);
    // Arranques: 2 barras no plano x=-0,075 viram linhas verticais visíveis; 2 aquém somem.
    const arranques = r.linhas.filter((l) => l.papel === 'arranque' && l.estado === 'visivel');
    expect(arranques).toHaveLength(2);
    for (const l of arranques) {
      expect(Math.abs(l.a.u - l.b.u)).toBeLessThan(1e-9);
      expect(l.a.v).toBeCloseTo(-0.375, 9);
      expect(l.b.v).toBeCloseTo(3, 9);
    }
    // mostrarOcultas: a malha y em x < -0,075 (3 barras) aparece tracejada.
    const com = projetarArmadurasDeElementos(p, ['f1'], plano, { mostrarOcultas: true });
    const ocultas = com.primitivas.filter((x) => x.estado === 'oculta');
    expect(ocultas).toHaveLength(3);
    expect(ocultas.every((x) => x.papel === 'malha')).toBe(true);
    // Footing outline livre e sem pilar: gera malha e avisa arranque sem pilar.
    const p2 = createEmptyProject('Sapata sem pilar');
    p2.footingTypes!['ft_iso_100x100'] = tipoSapata;
    const f2 = { ...makeFooting({ id: 'f2', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p2.elements.f2 = f2;
    const r2 = projetarArmaduras(p2, plano);
    expect(r2.dots).toHaveLength(6);
    expect(r2.avisos.join(' ')).toContain('arranque');
    // A barra gerada (fonte da verdade) confere com o total processado.
    const gerado = gerarArmaduraEstrutural(p, foot, tipoSapata).barras;
    expect(r.resumo.barrasProcessadas).toBe(gerado.length);
  });
});

describe('segmentos múltiplos, plano inválido, filtros e determinismo', () => {
  it('uma barra com vários segmentos pode gerar dot + linha no mesmo feixe', () => {
    const pontos: [number, number, number][] = [
      [0, 0, -1],
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 1],
    ];
    const barra: ArmaduraBarra = {
      id: 'x:arm:b1',
      papel: 'longitudinal',
      bitolaMm: 10,
      material: 'CA-50',
      pontos,
      comprimentoM: 1 + 1 + Math.hypot(1, 1),
      pesoKg: 1.2,
    };
    const plano: PlanoDeVista = {
      origem: [0, 0, 0],
      direcao: [1, 0, 0],
      normal: [0, 0, 1],
      janela: { uMin: -1, uMax: 3, vMin: -1, vMax: 1 },
    };
    const barras = [{ elementoId: 'x', elementoKind: 'beam' as const, barra }];
    const r = projetarBarrasArmadura(barras, plano);
    // Segmento 0 (aquém -> plano): dot no plano; segmento 1 (no plano): linha; segmento 2 (plano -> além): dot.
    expect(r.dots).toHaveLength(2);
    expect(r.dots.map((d) => d.u)).toEqual([0, 1]);
    expect(r.dots.every((d) => d.motivo === 'corte' && d.estado === 'visivel')).toBe(true);
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0]).toMatchObject({ motivo: 'corte', estado: 'visivel' });
    expect(r.resumo.barrasVisiveis).toBe(1);
    const com = projetarBarrasArmadura(barras, plano, { mostrarOcultas: true });
    expect(com.linhas).toHaveLength(2);
    const oculta = com.linhas.find((l) => l.estado === 'oculta')!;
    expect(oculta.motivo).toBe('projecao');
    expect(oculta.a.u).toBeCloseTo(1, 9);
    expect(oculta.b.u).toBeCloseTo(2, 9);
  });

  it('plano inválido não lança: devolve resultado vazio com avisos', () => {
    const p = projetoPilar().p;
    const invalido = {
      origem: [0, 0, 0],
      direcao: [0, 0, 0],
      normal: [0, 0, 1],
      janela: { uMin: 1, uMax: 0, vMin: 0, vMax: 1 },
    } as PlanoDeVista;
    expect(validarPlanoDeVista(invalido).length).toBeGreaterThan(0);
    expect(validarPlanoDeVista({ ...invalido, direcao: [1, 0, 0], janela: { uMin: 0, uMax: 1, vMin: 0, vMax: 1 } })).toEqual([]);
    const r = projetarArmaduras(p, invalido);
    expect(r.primitivas).toEqual([]);
    expect(r.resumo.barrasProcessadas).toBe(0);
    expect(r.avisos.length).toBeGreaterThan(0);
    expect(() => projetarArmaduras(p, invalido)).not.toThrow();
  });

  it('filtra por nível, hidden e lista de elementos; não muta o projeto', () => {
    const p = createEmptyProject('Filtros');
    const armadura: ArmaduraDef[] = [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 }];
    p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura };
    const tipo = p.columnTypes!['ct_conc_20x40']!;
    const c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3 }), order: 1 };
    const c2 = { ...makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_1', at: { x: 1, y: 2 }, height: 3 }), order: 2 };
    p.elements.c1 = c1;
    p.elements.c2 = c2;
    // Elevação: os dois pilares (z 0..3 no lv_0 e z 3..6 no lv_1) aparecem como linhas verticais.
    const plano: PlanoDeVista = {
      origem: [3, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: 1.5, uMax: 2.5, vMin: -0.5, vMax: 6.5 },
      modo: 'elevacao',
    };
    expect(projetarArmaduras(p, plano).linhas).toHaveLength(8);
    const soNivel1 = projetarArmaduras(p, plano, { levelIds: ['lv_1'] });
    expect(soNivel1.linhas).toHaveLength(4);
    expect(soNivel1.linhas.every((d) => d.elementoId === 'c2')).toBe(true);
    const oculto = projetarArmaduras(p, plano, { hidden: new Set(['c1']) });
    expect(oculto.linhas).toHaveLength(4);
    expect(oculto.linhas.every((d) => d.elementoId === 'c2')).toBe(true);
    const soC2 = projetarArmadurasDeElementos(p, ['c2'], plano);
    expect(soC2.linhas).toHaveLength(4);
    expect(projetarArmadurasDeElementos(p, [], plano).primitivas).toHaveLength(0);
    // O projeto permanece intacto.
    expect(p.elements.c1).toBe(c1);
    expect(p.elements.c2).toBe(c2);
    expect(gerarArmaduraEstrutural(p, c1, tipo).barras).toHaveLength(4);
  });

  it('é determinístico inclusive com a ordem das chaves de elements invertida', () => {
    const { p } = projetoPilar();
    const plano: PlanoDeVista = {
      origem: [1, 2, 1.5],
      direcao: [1, 0, 0],
      normal: [0, 0, 1],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.5 },
    };
    const r1 = projetarArmaduras(p, plano, { mostrarOcultas: true });
    const r2 = projetarArmaduras(p, plano, { mostrarOcultas: true });
    expect(r2).toEqual(r1);
    expect(JSON.stringify(r2)).toBe(JSON.stringify(r1));
    const invertido: Project = { ...p, elements: Object.fromEntries(Object.entries(p.elements).reverse()) };
    expect(projetarArmaduras(invertido, plano, { mostrarOcultas: true })).toEqual(r1);
  });
});

describe('plano, SectionView, cores e picking', () => {
  it('planoDaLinhaDeCorte segue a convenção do motor (u=t, v=cota, n à esquerda) e planosDaSecaoView compõe segmentos', () => {
    const p = projetoPilar().p;
    const plano = planoDaLinhaDeCorte({ x: 0, y: 0 }, { x: 4, y: 0 }, 3, { janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 } });
    expect(plano.origem).toEqual([0, 0, 0]);
    expect(plano.direcao).toEqual([1, 0, 0]);
    expect(plano.normal).toEqual([0, 1, 0]);
    expect(plano.modo).toBe('corte');
    expect(plano.profundidadeMax).toBe(3);
    const view: SectionView = { id: 'v1', name: 'Corte A', kind: 'section', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, depth: 3 };
    expect(planoDaSecaoView(p, view, { janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 } })).toEqual(plano);
    const elev: SectionView = { ...view, kind: 'elevation' };
    expect(planoDaSecaoView(p, elev, { janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 } })!.modo).toBe('elevacao');
    const segmentada: SectionView = { ...view, a: { x: 0, y: 0 }, b: { x: 4, y: 2 }, vertices: [{ x: 4, y: 0 }] };
    expect(planoDaSecaoView(p, segmentada, { janela: { uMin: 0, uMax: 6, vMin: 0, vMax: 3 } })).toBeNull();
    const planos = planosDaSecaoView(p, segmentada, { janela: { uMin: 0, uMax: 6, vMin: 0, vMax: 3 } });
    expect(planos).toHaveLength(2);
    expect(planos[0]!.origem).toEqual([0, 0, 0]);
    // segundo trecho (4,0)->(4,2): offset=4 desloca a origem para (4,-4,0) para u global = offset + local.
    expect(planos[1]!.origem).toEqual([4, -4, 0]);
    const rVista = projetarArmadurasDaVista(p, view, { janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 } });
    expect(rVista.avisos).toEqual([]);
    const rSeg = projetarArmadurasDaVista(p, segmentada, { janela: { uMin: 0, uMax: 6, vMin: 0, vMax: 3 } });
    expect(rSeg.primitivas).toEqual([]);
    expect(rSeg.avisos.join(' ')).toContain('segmentada');
  });

  it('cores por papel têm paleta e override seguro', () => {
    expect(CORES_PAPEL_ARMADURA.longitudinal).toBe('#e11d48');
    expect(corDoPapelArmadura('estribo')).toBe('#f59e0b');
    expect(corDoPapelArmadura('malha', { malha: 'tomate' })).toBe('tomate');
    expect(corDaPrimitivaArmadura({ papel: 'conector' })).toBe('#8b5cf6');
    expect(corDoPapelArmadura('desconhecido' as never)).toBe('#94a3b8');
  });

  it('picking e recorte de detalhe usam metros e respeitam ocultas/tolerância', () => {
    const { p } = projetoPilar();
    const plano: PlanoDeVista = {
      origem: [1, 2, 1.5],
      direcao: [1, 0, 0],
      normal: [0, 0, 1],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.5 },
    };
    const r = projetarArmaduras(p, plano, { mostrarOcultas: true });
    const dot = r.dots[0]!;
    const ponto: PontoVista = { u: dot.u, v: dot.v };
    const achada = primitivaNoPonto(r.primitivas, ponto);
    expect(achada).not.toBeNull();
    expect(['dot', 'line']).toContain(achada!.tipo);
    expect(primitivaNoPonto(r.primitivas, ponto, { toleranciaM: 0, incluirOcultas: false })).not.toBeNull();
    const distante: PontoVista = { u: 10, v: 10 };
    expect(primitivaNoPonto(r.primitivas, distante)).toBeNull();
    const oculta = r.primitivas.find((x) => x.estado === 'oculta')!;
    if (oculta.tipo === 'dot') {
      expect(primitivaNoPonto(r.primitivas, { u: oculta.u, v: oculta.v }, { incluirOcultas: false })?.estado).not.toBe('oculta');
    }
    const pequeno = recortarPrimitivas(r.primitivas, { uMin: -0.1, uMax: 0.1, vMin: -0.1, vMax: 0.1 });
    expect(pequeno.length).toBeLessThan(r.primitivas.length);
    for (const prim of pequeno) {
      if (prim.tipo === 'dot') {
        expect(Math.abs(prim.u)).toBeLessThanOrEqual(0.1 + 1e-9);
        expect(Math.abs(prim.v)).toBeLessThanOrEqual(0.1 + 1e-9);
      } else {
        for (const q of [prim.a, prim.b]) {
          expect(Math.abs(q.u)).toBeLessThanOrEqual(0.1 + 1e-9);
          expect(Math.abs(q.v)).toBeLessThanOrEqual(0.1 + 1e-9);
        }
      }
    }
  });
});
