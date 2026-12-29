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
  COR_LONGITUDINAL_PILAR,
  CORES_PAPEL_ARMADURA,
  categoriaCorArmadura,
  corDaCategoriaArmadura,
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
  it('seção horizontal: 4 longitudinais viram dots nas posições reais; estribo no plano vira linhas do anel arredondado com gancho', () => {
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
    // Pilar 20×40, cobrimento 25 mm, estribo Ø8 e longitudinal Ø12,5 (CA-50, dobra 4Ø → eixo 2,5Ø).
    // O canto do longitudinal fica na diagonal interna do arco do estribo: hx/hy − rho + rho/√2.
    const cover = 0.025;
    const estD = 0.008;
    const radLong = 0.0125 / 2;
    const radEst = estD / 2;
    const rho = 2.5 * estD - radEst - radLong;
    const hx = 0.2 / 2 - cover - estD - radLong;
    const hy = 0.4 / 2 - cover - estD - radLong;
    const cx = hx - rho + rho / Math.SQRT2;
    const cy = hy - rho + rho / Math.SQRT2;
    expect(cx).toBeCloseTo(0.057894291, 9);
    expect(cy).toBeCloseTo(0.157894291, 9);
    for (const d of r.dots) {
      expect(d).toMatchObject({ tipo: 'dot', papel: 'longitudinal', bitolaMm: 12.5, estado: 'visivel', tracejada: false, motivo: 'corte', elementoId: 'c1' });
      expect(d.elementoKind).toBe('column');
      expect(corDaPrimitivaArmadura(d)).toBe(COR_LONGITUDINAL_PILAR);
      expect(d.diametroM).toBeCloseTo(0.0125, 12);
      expect(d.profundidadeM).toBeCloseTo(0, 12);
      expect(Math.abs(d.u)).toBeCloseTo(cx, 9);
      expect(Math.abs(d.v)).toBeCloseTo(cy, 9);
    }
    const cantos = new Set(r.dots.map((d) => `${Math.sign(d.u)},${Math.sign(d.v)}`));
    expect(cantos).toEqual(new Set(['-1,-1', '-1,1', '1,-1', '1,1']));
    // O estribo no plano é um anel fechado com 4 cantos arredondados e dois ganchos de 135°:
    // a polilinha real tem 31 pontos → 30 segmentos, todos em linha (nenhum dot do anel).
    expect(r.linhas).toHaveLength(30);
    expect(r.primitivas).toHaveLength(34);
    const W = 0.2 / 2 - cover - radEst;
    const H = 0.4 / 2 - cover - radEst;
    let temDiagonal = false;
    let temEixo = false;
    for (const l of r.linhas) {
      expect(l).toMatchObject({ tipo: 'line', papel: 'estribo', bitolaMm: 8, estado: 'visivel', motivo: 'corte' });
      expect(l.espessuraM).toBeCloseTo(0.008, 12);
      expect(l.profundidadeM).toBeCloseTo(0, 12);
      expect(l.a).not.toEqual(l.b);
      for (const q of [l.a, l.b]) {
        expect(Math.abs(q.u)).toBeLessThanOrEqual(W + 1e-9);
        expect(Math.abs(q.v)).toBeLessThanOrEqual(H + 1e-9);
      }
      if (Math.abs(l.a.u - l.b.u) < 1e-9 || Math.abs(l.a.v - l.b.v) < 1e-9) temEixo = true;
      else temDiagonal = true;
    }
    expect(temEixo).toBe(true);
    expect(temDiagonal).toBe(true); // arcos dos cantos/ganchos
    const vertices = new Set(r.linhas.flatMap((l) => [l.a, l.b]).map((q) => `${q.u.toFixed(6)},${q.v.toFixed(6)}`));
    expect(vertices.size).toBe(26);
    // Resumo: 4 longitudinais + 1 estribo visíveis; peso soma o das 5 barras.
    expect(r.resumo.barrasProcessadas).toBe(gerado.barras.length);
    expect(r.resumo.barrasVisiveis).toBe(5);
    expect(r.resumo.barrasOcultas).toBe(0);
    expect(r.resumo.dots).toBe(4);
    expect(r.resumo.linhas).toBe(30);
    expect(r.resumo.primitivasVisiveis).toBe(34);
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
    // Estribos acima do corte ficam além (+z): 8 estribos restantes (16 no total; índice 7 é o do plano),
    // cada um com 30 segmentos do anel arredondado/gancho.
    const acima = estribos.slice(8);
    expect(acima).toHaveLength(8);
    expect(ocultas).toHaveLength(acima.length * 30);
    for (const o of ocultas) {
      expect(o).toMatchObject({ tipo: 'line', papel: 'estribo', estado: 'oculta', tracejada: true, motivo: 'projecao' });
      expect(o.profundidadeM).toBeGreaterThan(0);
    }
    expect(r.dots).toHaveLength(4);
    expect(r.linhas.filter((l) => l.estado === 'visivel')).toHaveLength(30);
    expect(r.resumo.barrasOcultas).toBe(acima.length);
    expect(r.resumo.barrasVisiveis).toBe(5);
    expect(r.resumo.pesoTotalKg).toBeCloseTo(r.resumo.pesoVisivelKg + r.resumo.pesoOcultoKg, 9);
  });

  it('elevação: longitudinais viram linhas verticais e estribos geram linhas horizontais + dots de ponta', () => {
    const { p, gerado } = projetoPilar();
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
    const cover = 0.025;
    const estD = 0.008;
    const radLong = 0.0125 / 2;
    const radEst = estD / 2;
    const rho = 2.5 * estD - radEst - radLong;
    const hy = 0.4 / 2 - cover - estD - radLong;
    const cy = hy - rho + rho / Math.SQRT2;
    const verticais = r.linhas.filter((l) => l.papel === 'longitudinal');
    expect(verticais).toHaveLength(4);
    for (const l of verticais) {
      expect(l.estado).toBe('visivel');
      expect(l.motivo).toBe('projecao');
      expect(l.a.u).toBeCloseTo(l.b.u, 9);
      expect(Math.abs(l.a.u - 2)).toBeCloseTo(cy, 9);
      expect(Math.abs(l.a.v - l.b.v)).toBeCloseTo(2.9375, 9);
      expect(Math.min(l.a.v, l.b.v)).toBeCloseTo(0.03125, 9);
    }
    expect(new Set(verticais.map((l) => l.a.u.toFixed(6)))).toEqual(new Set([(2 - cy).toFixed(6), (2 + cy).toFixed(6)]));
    const ests = gerado.barras.filter((b) => b.papel === 'estribo');
    const horizontais = r.linhas.filter((l) => l.papel === 'estribo' && Math.abs(l.a.v - l.b.v) < 1e-9);
    // Cada estribo (16) tem 30 segmentos; 2 lados paralelos à direção de visão colapsam em dot e 28 viram linhas horizontais.
    expect(horizontais).toHaveLength(ests.length * 28);
    expect(horizontais.every((l) => l.estado === 'visivel' && l.motivo === 'projecao')).toBe(true);
    const zEst = [...new Set(horizontais.map((l) => Number(l.a.v.toFixed(6))))].sort((a, b) => a - b);
    expect(zEst).toHaveLength(16);
    expect(zEst[0]).toBeCloseTo(0.029, 6);
    expect(zEst[15]).toBeCloseTo(2.971, 6);
    const Hest = 0.4 / 2 - cover - radEst;
    expect(r.dots).toHaveLength(ests.length * 2);
    expect(r.dots.every((d) => d.papel === 'estribo' && d.estado === 'visivel' && d.motivo === 'projecao')).toBe(true);
    const usDots = [...new Set(r.dots.map((d) => Number(d.u.toFixed(6))))].sort((a, b) => a - b);
    expect(usDots[0]).toBeCloseTo(2 - Hest, 6);
    expect(usDots[1]).toBeCloseTo(2 + Hest, 6);
    expect(new Set(r.dots.map((d) => Number(d.v.toFixed(6)))).size).toBe(16);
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
  it('seção transversal em x=2: 4 longitudinais viram dots nas posições reais e o estribo no plano vira anel arredondado com gancho', () => {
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
    // Viga 15×40, topo em z=0, cobrimento 25 mm e estribo Ø8. Na camada externa, as pontas recuam até o ponto
    // tangente do canto arredondado do estribo (R = 2,5Øest; ver `meiaLarguraUtilComCanto`): s = largura/2 − cob −
    // Øest/2 − R = 0,075 − 0,025 − 0,004 − 0,020 = 0,026 para as duas bitolas.
    const cover = 0.025;
    const estD = 0.008;
    const sInf = 0.15 / 2 - cover - estD / 2 - 2.5 * estD;
    const sSup = 0.15 / 2 - cover - estD / 2 - 2.5 * estD;
    const zInf = -0.4 + cover + estD + 0.016 / 2;
    const zSup = 0 - cover - estD - 0.0125 / 2;
    const inf = r.dots.filter((d) => d.face === 'inferior' && d.bitolaMm === 16);
    const sup = r.dots.filter((d) => d.face === 'superior' && d.bitolaMm === 12.5);
    expect(inf).toHaveLength(2);
    expect(sup).toHaveLength(2);
    for (const d of inf) {
      expect(d).toMatchObject({ papel: 'longitudinal', estado: 'visivel', motivo: 'corte' });
      expect(d.elementoKind).toBe('beam');
      expect(corDaPrimitivaArmadura(d)).toBe('#e11d48');
      expect(d.v).toBeCloseTo(zInf, 9);
      expect(Math.abs(d.u)).toBeCloseTo(sInf, 8);
      expect(d.v).toBeCloseTo(-0.359, 9);
    }
    for (const d of sup) {
      expect(d).toMatchObject({ papel: 'longitudinal', estado: 'visivel', motivo: 'corte' });
      expect(d.v).toBeCloseTo(zSup, 9);
      expect(Math.abs(d.u)).toBeCloseTo(sSup, 8);
      expect(d.v).toBeCloseTo(-0.03925, 9);
    }
    expect(new Set(inf.map((d) => d.u.toFixed(6)))).toEqual(new Set([(-sInf).toFixed(6), sInf.toFixed(6)]));
    expect(new Set(sup.map((d) => d.u.toFixed(6)))).toEqual(new Set([(-sSup).toFixed(6), sSup.toFixed(6)]));
    // Estribo no plano: polilinha real de 30 segmentos (retângulo arredondado + ganchos 135°), sem dots.
    expect(r.linhas).toHaveLength(30);
    expect(r.linhas.every((l) => l.papel === 'estribo' && l.estado === 'visivel' && l.motivo === 'corte')).toBe(true);
    const W = 0.15 / 2 - cover - estD / 2;
    const H = 0.4 / 2 - cover - estD / 2;
    for (const l of r.linhas) {
      for (const q of [l.a, l.b]) {
        expect(Math.abs(q.u)).toBeLessThanOrEqual(W + 1e-9);
        expect(Math.abs(q.v + 0.2)).toBeLessThanOrEqual(H + 1e-9);
      }
    }
    expect(new Set(r.linhas.flatMap((l) => [l.a, l.b]).map((q) => `${q.u.toFixed(6)},${q.v.toFixed(6)}`)).size).toBe(26);
    expect(r.linhas.some((l) => Math.abs(l.a.u - l.b.u) > 1e-9 && Math.abs(l.a.v - l.b.v) > 1e-9)).toBe(true);
    // mostrarOcultas: os 10 estribos em x<2 (além do plano) viram 300 linhas tracejadas; x>2 é aquém e some.
    const oculto = projetarArmaduras(p, plano, { mostrarOcultas: true });
    const ocultas = oculto.primitivas.filter((x) => x.estado === 'oculta');
    expect(ocultas).toHaveLength(10 * 30);
    expect(ocultas.every((x) => x.tipo === 'line' && x.papel === 'estribo' && x.tracejada && x.motivo === 'projecao')).toBe(true);
    expect(oculto.dots).toHaveLength(4);
  });

  it('elevação: longitudinais saem como linhas nas cotas reais e estribos como linhas verticais + dots das pontas', () => {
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
      expect(l.a.v).toBeCloseTo(l.b.v, 9);
      const u0 = Math.min(l.a.u, l.b.u);
      const u1 = Math.max(l.a.u, l.b.u);
      if (l.face === 'inferior' && l.bitolaMm === 16) {
        // Cobrimento 25 mm + raio 8 mm nas duas pontas: 4 − 2×0,033 = 3,934 m.
        expect(u0).toBeCloseTo(0.033, 9);
        expect(u1).toBeCloseTo(3.967, 9);
        expect(u1 - u0).toBeCloseTo(3.934, 9);
        expect(l.a.v).toBeCloseTo(-0.359, 9);
      } else {
        // Superior Ø12,5: cobrimento 25 mm + raio 6,25 mm → 4 − 2×0,03125 = 3,9375 m.
        expect(l.face).toBe('superior');
        expect(l.bitolaMm).toBe(12.5);
        expect(u0).toBeCloseTo(0.03125, 9);
        expect(u1).toBeCloseTo(3.96875, 9);
        expect(u1 - u0).toBeCloseTo(3.9375, 9);
        expect(l.a.v).toBeCloseTo(-0.03925, 9);
      }
    }
    const estLines = r.linhas.filter((l) => l.papel === 'estribo');
    // 21 estribos; cada um projeta 28 segmentos verticais (os 2 lados ao longo da largura viram dots).
    expect(estLines).toHaveLength(21 * 28);
    const verticais = estLines.filter((l) => Math.abs(l.a.u - l.b.u) < 1e-9);
    expect(verticais).toHaveLength(21 * 28);
    for (const l of estLines) {
      expect(l.estado).toBe('visivel');
      expect(l.motivo).toBe('projecao');
      expect(Math.min(l.a.v, l.b.v)).toBeGreaterThanOrEqual(-0.371 - 1e-9);
      expect(Math.max(l.a.v, l.b.v)).toBeLessThanOrEqual(-0.029 + 1e-9);
    }
    const xs = [...new Set(estLines.map((l) => Number(l.a.u.toFixed(6))))].sort((a, b) => a - b);
    expect(xs).toHaveLength(21);
    expect(xs[0]).toBeCloseTo(0.029, 6);
    expect(xs[20]).toBeCloseTo(3.971, 6);
    expect(xs).toContain(2);
    // Dots: topo/fundo do estribo vistos de ponta (2 por estribo) em z = −0,371 e −0,029.
    expect(r.dots).toHaveLength(21 * 2);
    expect(r.dots.every((d) => d.papel === 'estribo' && d.estado === 'visivel' && d.motivo === 'projecao')).toBe(true);
    const vsDots = [...new Set(r.dots.map((d) => Number(d.v.toFixed(6))))].sort((a, b) => a - b);
    expect(vsDots).toEqual([-0.371, -0.029]);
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
  const halfT = 0.184 / 2;
  const cover = 0.025;
  const radMalha = 0.008 / 2;
  const radConector = 0.006 / 2;
  // Camadas por face: malha vertical na camada 0 (centro = cobrimento + raio) e horizontal empilhada
  // por uma bitola (centro = cobrimento + 3×raio da malha Ø8), e conector na face com Ø6.
  const faceVertical = halfT - cover - radMalha;
  const faceHorizontal = halfT - (cover + 3 * radMalha);
  const faceConector = halfT - cover - radConector;
  return { p, w, tipo, faceVertical, faceHorizontal, faceConector };
};

describe('parede estrutural na projeção 2D', () => {
  it('corte horizontal em z=1,5: malhas verticais cortadas viram dots em camadas; malha horizontal e conector em U no plano viram linhas', () => {
    const { p, tipo, faceVertical, faceHorizontal, faceConector } = projetoParede();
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
    for (const d of r.dots) {
      expect(Math.abs(d.v)).toBeCloseTo(faceVertical, 9);
      expect(Math.sign(d.v)).toBe(d.face === 'A' ? -1 : 1);
    }
    const uDots = [...new Set(r.dots.map((d) => Number(d.u.toFixed(6))))].sort((a, b) => a - b);
    expect(uDots).toHaveLength(21);
    expect(uDots[0]).toBeCloseTo(0.029, 6);
    expect(uDots[20]).toBeCloseTo(3.971, 6);
    const linhasMalha = r.linhas.filter((l) => l.papel === 'malha');
    expect(linhasMalha).toHaveLength(2);
    for (const l of linhasMalha) {
      expect(l.motivo).toBe('corte');
      // Malha horizontal empilhada uma bitola (8 mm) atrás da malha vertical na mesma face.
      expect(Math.abs(l.a.v)).toBeCloseTo(faceHorizontal, 9);
      expect(faceVertical - faceHorizontal).toBeCloseTo(0.008, 9);
      expect(Math.sign(l.a.v)).toBe(l.face === 'A' ? -1 : 1);
      expect(l.b.u - l.a.u).toBeCloseTo(3.942, 9);
      expect(l.a.v).toBeCloseTo(l.b.v, 9);
    }
    expect(new Set(linhasMalha.map((l) => l.face))).toEqual(new Set(['A', 'B']));
    // Conector em U (2 pernas + 2 arcos de 90° + travessa): 12 pontos → 11 segmentos no plano z=1,5.
    const conector = r.linhas.filter((l) => l.papel === 'conector');
    expect(conector).toHaveLength(11);
    expect(conector.every((l) => l.bitolaMm === 6 && l.motivo === 'corte' && l.estado === 'visivel')).toBe(true);
    const conU = conector.flatMap((l) => [l.a.u, l.b.u]);
    const conV = conector.flatMap((l) => [l.a.v, l.b.v]);
    expect(Math.min(...conU)).toBeCloseTo(1.925, 9);
    expect(Math.max(...conU)).toBeCloseTo(2.075, 9);
    expect(Math.min(...conV)).toBeCloseTo(-faceConector, 9);
    expect(Math.max(...conV)).toBeCloseTo(faceConector, 9);
    // Travessa central em u=2 entre as duas pernas (2×(latMax−Rb) = 0,098 m).
    const travessa = conector.find((l) => Math.abs(l.a.u - 2) < 1e-9 && Math.abs(l.b.u - 2) < 1e-9);
    expect(travessa).toBeDefined();
    expect(Math.abs(travessa!.a.v - travessa!.b.v)).toBeCloseTo(0.098, 9);
    // Pernas ao longo da parede em v=±latMax com trecho reto do gancho (10Ø = 0,06 m).
    const pernas = conector.filter((l) => Math.abs(l.a.v - l.b.v) < 1e-9 && Math.abs(Math.abs(l.a.v) - faceConector) < 1e-9);
    expect(pernas).toHaveLength(2);
    expect(pernas.every((l) => Math.abs(Math.abs(l.b.u - l.a.u) - 0.06) < 1e-9)).toBe(true);
    // Gerado tem exatamente as barras esperadas; o resumo vê apenas as que aparecem no corte.
    const gerado = gerarArmaduraEstrutural(p, p.elements.w1!, tipo).barras;
    expect(r.resumo.barrasProcessadas).toBe(gerado.length);
    expect(r.resumo.barrasVisiveis).toBe(42 + 2 + 1);
  });

  it('corte vertical no plano da camada vertical da face A: malhas viram linhas e conectores cortados viram dots', () => {
    const { p, faceVertical } = projetoParede();
    const plano = planoDaLinhaDeCorte({ x: 0, y: faceVertical }, { x: 4, y: faceVertical }, 4, {
      janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 },
    });
    const r = projetarArmaduras(p, plano);
    expect(r.dots).toHaveLength(1);
    expect(r.dots[0]).toMatchObject({ papel: 'conector', bitolaMm: 6, motivo: 'corte', estado: 'visivel' });
    // O plano corta o arco de 90° do U perto de x=2,01 (não a travessa, que vai só até ±0,049).
    expect(r.dots[0]!.u).toBeGreaterThan(2);
    expect(r.dots[0]!.u).toBeLessThan(2.015);
    expect(r.dots[0]!.u).toBeCloseTo(2.009973, 4);
    expect(r.dots[0]!.v).toBeCloseTo(1.5, 9);
    const linhasMalha = r.linhas.filter((l) => l.papel === 'malha' && l.estado === 'visivel');
    expect(linhasMalha).toHaveLength(21);
    expect(linhasMalha.every((l) => l.face === 'A' && Math.abs(l.a.u - l.b.u) < 1e-9)).toBe(true);
    expect(linhasMalha.every((l) => Math.abs(Math.min(l.a.v, l.b.v) - 0.029) < 1e-9 && Math.abs(Math.max(l.a.v, l.b.v) - 2.971) < 1e-9)).toBe(true);
    const uLinhas = [...new Set(linhasMalha.map((l) => Number(l.a.u.toFixed(6))))].sort((a, b) => a - b);
    expect(uLinhas).toHaveLength(21);
    expect(uLinhas[0]).toBeCloseTo(0.029, 6);
    expect(uLinhas[20]).toBeCloseTo(3.971, 6);
    // A malha horizontal (outra camada, atrás do plano no corte) não aparece visível.
    expect(linhasMalha.filter((l) => Math.abs(l.a.v - l.b.v) < 1e-9)).toHaveLength(0);
    // Face B (atrás do observador no corte) não aparece nem com mostrarOcultas.
    const comOcultas = projetarArmaduras(p, plano, { mostrarOcultas: true });
    expect(comOcultas.dots).toHaveLength(1);
    expect(comOcultas.primitivas.some((x) => x.estado === 'oculta' && x.papel === 'malha')).toBe(false);
    expect(comOcultas.primitivas.filter((x) => x.estado === 'oculta').every((x) => x.papel === 'conector')).toBe(true);
  });

  it('corte vertical na camada horizontal da face A: malha horizontal vira linha e a vertical fica atrás', () => {
    const { p, faceHorizontal } = projetoParede();
    const plano = planoDaLinhaDeCorte({ x: 0, y: faceHorizontal }, { x: 4, y: faceHorizontal }, 4, {
      janela: { uMin: 0, uMax: 4, vMin: 0, vMax: 3 },
    });
    const r = projetarArmaduras(p, plano);
    expect(r.dots).toHaveLength(1);
    expect(r.dots[0]).toMatchObject({ papel: 'conector', bitolaMm: 6, motivo: 'corte', estado: 'visivel' });
    expect(r.dots[0]!.u).toBeCloseTo(2.001315, 4);
    expect(r.dots[0]!.v).toBeCloseTo(1.5, 9);
    const malha = r.linhas.filter((l) => l.papel === 'malha');
    expect(malha).toHaveLength(1);
    expect(malha[0]).toMatchObject({ face: 'A', motivo: 'corte', estado: 'visivel' });
    expect(malha[0]!.a.v).toBeCloseTo(1.5, 9);
    expect(malha[0]!.b.v).toBeCloseTo(1.5, 9);
    expect(Math.abs(malha[0]!.b.u - malha[0]!.a.u)).toBeCloseTo(3.942, 9);
    const comOcultas = projetarArmaduras(p, plano, { mostrarOcultas: true });
    // A malha vertical da face A (camada 0, além do plano) aparece oculta; a face B segue descartada.
    const ocultasMalha = comOcultas.primitivas.filter((x) => x.estado === 'oculta' && x.papel === 'malha');
    expect(ocultasMalha).toHaveLength(21);
    expect(ocultasMalha.every((x) => x.face === 'A' && x.tipo === 'line')).toBe(true);
  });

  it('abertura: barras de contorno com ganchos de 90° viram polilinhas na elevação', () => {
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
    expect(r.dots).toHaveLength(0);
    const especiais = r.linhas.filter((l) => l.papel === 'abertura');
    // 2 faces × (2 verticais + 1 horizontal; a barra abaixo do vão fica fora do intervalo zMin/zMax).
    // Cada barra tem 2 ganchos de 90°: 12 pontos → 11 segmentos; 6 barras → 66 segmentos.
    const porBarra = new Map<string, number>();
    for (const l of especiais) porBarra.set(l.barraId, (porBarra.get(l.barraId) ?? 0) + 1);
    expect(porBarra.size).toBe(6);
    expect([...porBarra.values()]).toEqual([11, 11, 11, 11, 11, 11]);
    expect(especiais).toHaveLength(66);
    expect(especiais.every((l) => l.bitolaMm === 10 && l.estado === 'visivel' && l.motivo === 'projecao')).toBe(true);
    expect(new Set(especiais.map((l) => l.face))).toEqual(new Set(['A', 'B']));
    // Trechos retos principais das barras verticais: 2 por face em u = 2 ± 0,43 (vão 0,80/2 + 0,03 de cobrimento+raio).
    const verticais = especiais.filter((l) => Math.abs(l.a.u - l.b.u) < 1e-9);
    expect(new Set(verticais.map((l) => l.a.u.toFixed(6)))).toEqual(new Set(['1.570000', '2.430000']));
    const verticaisLongas = verticais.filter((l) => Math.abs(l.a.v - l.b.v) > 1);
    expect(verticaisLongas).toHaveLength(4);
    for (const l of verticaisLongas) {
      expect(Math.min(l.a.v, l.b.v)).toBeCloseTo(0.055, 9);
      expect(Math.max(l.a.v, l.b.v)).toBeCloseTo(2.105, 9);
    }
    // Trecho reto principal da barra horizontal acima do vão (encurtado por Rb=0,025 nas pontas): u 1,595..2,405 em v=2,13.
    const horizontais = especiais.filter((l) => Math.abs(l.a.v - l.b.v) < 1e-9);
    const horizontaisLongas = horizontais.filter((l) => Math.abs(l.a.u - l.b.u) > 0.5);
    expect(horizontaisLongas).toHaveLength(2);
    for (const l of horizontaisLongas) {
      expect(l.a.v).toBeCloseTo(2.13, 9);
      expect(Math.min(l.a.u, l.b.u)).toBeCloseTo(1.595, 9);
      expect(Math.max(l.a.u, l.b.u)).toBeCloseTo(2.405, 9);
    }
    // Ganchos de 90°: pontas em u=1,445/2,555 (z=0,03..2,13) e topo em z=2,255.
    const us = especiais.flatMap((l) => [l.a.u, l.b.u]);
    const vs = especiais.flatMap((l) => [l.a.v, l.b.v]);
    expect(Math.min(...us)).toBeCloseTo(1.445, 9);
    expect(Math.max(...us)).toBeCloseTo(2.555, 9);
    expect(Math.min(...vs)).toBeCloseTo(0.03, 9);
    expect(Math.max(...vs)).toBeCloseTo(2.255, 9);
    // Todas as primitivas ficam dentro da janela da elevação.
    expect(us.every((u) => u >= 0 && u <= 4)).toBe(true);
    expect(vs.every((v) => v >= 0 && v <= 3)).toBe(true);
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
  it('corte vertical em x=2: malha x vira dots na camada inferior e malha y no plano vira linha empilhada por uma bitola; recorte pela janela', () => {
    const p = projetoLaje();
    const plano = planoDaLinhaDeCorte({ x: 2, y: 0 }, { x: 2, y: 3 }, 4, {
      janela: { uMin: 0, uMax: 3, vMin: 0, vMax: 1 },
    });
    const r = projetarArmaduras(p, plano);
    expect(r.avisos).toEqual([]);
    // Laje de 0,12 m com topo em z=0,30; face inferior: x na camada 0 (0,025+0,004) e y empilhada +Ø8.
    const zX = 0.3 - 0.12 + 0.025 + 0.004;
    const zY = zX + 0.008;
    expect(zX).toBeCloseTo(0.209, 9);
    expect(zY).toBeCloseTo(0.217, 9);
    expect(r.dots).toHaveLength(16);
    expect(r.dots.every((d) => Math.abs(d.v - zX) < 1e-9 && d.motivo === 'corte' && d.estado === 'visivel')).toBe(true);
    const uDots = [...new Set(r.dots.map((d) => Number(d.u.toFixed(6))))].sort((a, b) => a - b);
    expect(uDots).toHaveLength(16);
    expect(uDots[0]).toBeCloseTo(0.029, 6);
    expect(uDots[15]).toBeCloseTo(2.971, 6);
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0]).toMatchObject({ papel: 'malha', bitolaMm: 8, motivo: 'corte', estado: 'visivel' });
    expect(r.linhas[0]!.a.v).toBeCloseTo(zY, 9);
    expect(r.linhas[0]!.b.v).toBeCloseTo(zY, 9);
    expect(Math.abs(Math.abs(r.linhas[0]!.b.u - r.linhas[0]!.a.u) - 2.942)).toBeLessThan(1e-9);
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
    // ft_laje12 tem 0,15 m totais (0,03 de substrato + 0,12 de concreto); face inferior em −0,15 + 0,025 + 0,004.
    const zInferior = -0.15 + 0.025 + 0.004;
    expect(zInferior).toBeCloseTo(-0.121, 9);
    expect(r.dots.every((d) => d.papel === 'malha' && Math.abs(d.v - zInferior) < 1e-9)).toBe(true);
    expect([...new Set(r.dots.map((d) => Number(d.u.toFixed(6))))].sort((a, b) => a - b)).toEqual([0.029, 0.5, 0.971]);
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
  it('corte vertical x=-0,07: malha x cortada vira dots, malhas x/y em camadas, arranques com pé 90° viram linhas/dots; malha y além é oculta', () => {
    const { p, foot, tipoSapata } = projetoSapata();
    // Plano pela face esquerda dos arranques: x = −(0,20/2 − 0,025 de cobrimento − 0,005 de raio do Ø10) = −0,07.
    const xCorte = -(0.2 / 2 - 0.025 - 0.01 / 2);
    expect(xCorte).toBeCloseTo(-0.07, 9);
    const plano = planoDaLinhaDeCorte({ x: xCorte, y: 0 }, { x: xCorte, y: 1 }, 3, {
      janela: { uMin: -0.7, uMax: 0.7, vMin: -0.5, vMax: 3.2 },
    });
    const r = projetarArmadurasDeElementos(p, ['f1'], plano);
    expect(r.avisos).toEqual([]);
    // Malha x (6 barras, camada 0) atravessa o plano em x=−0,07 → 6 dots na face inferior (z = −0,4 + 0,025 + 0,005 = −0,37).
    // Os 2 arranques da face esquerda (x=−0,07) tocam o plano no fim do arco do pé de 90° → +2 dots em z = −0,325.
    const zMalhaX = -0.4 + 0.025 + 0.01 / 2;
    expect(zMalhaX).toBeCloseTo(-0.37, 9);
    const malhaDots = r.dots.filter((d) => d.papel === 'malha');
    const arranqueDots = r.dots.filter((d) => d.papel === 'arranque');
    expect(r.dots).toHaveLength(8);
    expect(malhaDots).toHaveLength(6);
    expect(malhaDots.every((d) => Math.abs(d.v - zMalhaX) < 1e-9 && d.motivo === 'corte' && d.estado === 'visivel')).toBe(true);
    const uMalha = [...new Set(malhaDots.map((d) => Number(d.u.toFixed(6))))].sort((a, b) => a - b);
    expect(uMalha).toHaveLength(6);
    expect(uMalha[0]).toBeCloseTo(-0.47, 6);
    expect(uMalha[5]).toBeCloseTo(0.47, 6);
    expect(arranqueDots).toHaveLength(2);
    for (const d of arranqueDots) {
      expect(d).toMatchObject({ papel: 'arranque', bitolaMm: 10, motivo: 'corte', estado: 'visivel' });
      expect(Math.abs(d.u)).toBeCloseTo(0.17, 9); // y = ±(0,20/2 − 0,025 − 0,005)
      expect(d.v).toBeCloseTo(-0.325, 9); // −0,35 (base da malha y) + 0,025 (raio da dobra do pé)
    }
    // Arranques: 2 barras no plano x=−0,07 viram linhas verticais visíveis a partir do fim do arco do pé (−0,325) até 2,97.
    const arranques = r.linhas.filter((l) => l.papel === 'arranque' && l.estado === 'visivel');
    expect(arranques).toHaveLength(2);
    for (const l of arranques) {
      expect(Math.abs(l.a.u - l.b.u)).toBeLessThan(1e-9);
      expect(Math.abs(l.a.u)).toBeCloseTo(0.17, 9);
      expect(l.a.v).toBeCloseTo(-0.325, 9);
      expect(l.b.v).toBeCloseTo(2.97, 9);
    }
    expect(r.linhas.filter((l) => l.papel === 'malha')).toHaveLength(0);
    // mostrarOcultas: a malha y em x < −0,07 (3 barras, camada 1 em z=−0,36) aparece tracejada,
    // junto com os trechos dos pés de 90° dos arranques que saem para além do plano (2×5 segmentos).
    const com = projetarArmadurasDeElementos(p, ['f1'], plano, { mostrarOcultas: true });
    const ocultas = com.primitivas.filter((x) => x.estado === 'oculta');
    const ocultasMalha = ocultas.filter((x) => x.papel === 'malha');
    expect(ocultasMalha).toHaveLength(3);
    expect(ocultasMalha.every((x) => x.tipo === 'line' && x.tracejada && Math.abs((x as { a: { v: number } }).a.v - (-0.36)) < 1e-9)).toBe(true);
    expect(ocultas.filter((x) => x.papel === 'arranque')).toHaveLength(2 * 5);
    expect(ocultas).toHaveLength(3 + 2 * 5);
    // Footing outline livre e sem pilar: gera malha e avisa arranque sem pilar.
    const p2 = createEmptyProject('Sapata sem pilar');
    p2.footingTypes!['ft_iso_100x100'] = tipoSapata;
    const f2 = { ...makeFooting({ id: 'f2', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 } }), order: 1 };
    p2.elements.f2 = f2;
    const r2 = projetarArmaduras(p2, plano);
    expect(r2.dots).toHaveLength(6);
    expect(r2.dots.every((d) => d.papel === 'malha' && Math.abs(d.v - zMalhaX) < 1e-9)).toBe(true);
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
    const tudo = projetarArmaduras(p, plano);
    expect(new Set(tudo.linhas.map((d) => d.barraId)).size).toBe(8);
    // As 4 barras do pilar de baixo seguem no de cima (3 trechos: fuste, dobra e espera de 0,50 m); as de cima são retas.
    expect(tudo.linhas.filter((d) => d.elementoId === 'c1')).toHaveLength(12);
    expect(tudo.linhas.filter((d) => d.elementoId === 'c2')).toHaveLength(4);
    expect(Math.max(...tudo.linhas.filter((d) => d.elementoId === 'c1').map((d) => Math.max(d.a.v, d.b.v)))).toBeCloseTo(3.5, 6);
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

  it('cores por papel têm paleta e override seguro; longitudinal de pilar é azul e de viga vermelho', () => {
    expect(CORES_PAPEL_ARMADURA.longitudinal).toBe('#e11d48');
    expect(COR_LONGITUDINAL_PILAR).toBe('#2563eb');
    expect(corDoPapelArmadura('estribo')).toBe('#f59e0b');
    expect(corDoPapelArmadura('malha', { malha: 'tomate' })).toBe('tomate');
    expect(corDaPrimitivaArmadura({ papel: 'conector' })).toBe('#8b5cf6');
    expect(corDoPapelArmadura('desconhecido' as never)).toBe('#94a3b8');
    // Pilar azul vs viga vermelha; sem `elementoKind` mantém o vermelho padrão (compatibilidade).
    expect(corDoPapelArmadura('longitudinal', undefined, 'column')).toBe('#2563eb');
    expect(corDoPapelArmadura('longitudinal', 'column')).toBe('#2563eb');
    expect(corDoPapelArmadura('longitudinal', undefined, 'beam')).toBe('#e11d48');
    expect(corDoPapelArmadura('longitudinal')).toBe('#e11d48');
    expect(corDaPrimitivaArmadura({ papel: 'longitudinal', elementoKind: 'column' })).toBe('#2563eb');
    expect(corDaPrimitivaArmadura({ papel: 'longitudinal', elementoKind: 'beam' })).toBe('#e11d48');
    expect(corDaPrimitivaArmadura({ papel: 'longitudinal' })).toBe('#e11d48');
    // Override explícito do chamador continua vencendo a distinção de elemento.
    expect(corDaPrimitivaArmadura({ papel: 'longitudinal', elementoKind: 'column' }, { longitudinal: 'tomate' })).toBe('tomate');
    expect(categoriaCorArmadura('longitudinal', 'column')).toBe('longitudinal:column');
    expect(categoriaCorArmadura('longitudinal', 'beam')).toBe('longitudinal:beam');
    expect(categoriaCorArmadura('longitudinal')).toBe('longitudinal');
    expect(categoriaCorArmadura('estribo', 'beam')).toBe('estribo');
    expect(corDaCategoriaArmadura('longitudinal:column')).toBe('#2563eb');
    expect(corDaCategoriaArmadura('longitudinal:beam')).toBe('#e11d48');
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
