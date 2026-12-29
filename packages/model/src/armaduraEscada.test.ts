import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento,
  lancesDaEscada,
  linhaDosDegraus,
  createEmptyProject,
  defaultStairTypeId,
  makeBeam,
  makeLevel,
  makeStair,
  tabelaFerrosDoProjeto,
  type ArmaduraBarra,
  type Element,
  type Project,
  type Stair,
  type StairCurve,
  type StairLanding,
  type StairRun,
} from './index.ts';

const LV = [
  makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }),
  makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 }),
];

function linha(a: { x: number; y: number }, b: { x: number; y: number }): StairCurve {
  return { a, b, sag: 0 };
}

function runReto(
  id: string,
  start: { x: number; y: number },
  dir: { x: number; y: number },
  width: number,
  length: number,
  risers: number,
): StairRun {
  const len = Math.hypot(dir.x, dir.y);
  const ux = dir.x / len;
  const uy = dir.y / len;
  const nx = -uy;
  const ny = ux;
  const end = { x: start.x + ux * length, y: start.y + uy * length };
  const rA = { x: start.x + nx * width, y: start.y + ny * width };
  const rB = { x: end.x + nx * width, y: end.y + ny * width };
  return {
    id,
    kind: 'run',
    boundaryLeft: [linha(start, end)],
    boundaryRight: [linha(rA, rB)],
    risers: Array.from({ length: risers }, (_, i) => {
      const t = i / Math.max(1, risers - 1);
      return linha(
        { x: start.x + ux * length * t, y: start.y + uy * length * t },
        { x: rA.x + ux * length * t, y: rA.y + uy * length * t },
      );
    }),
    path: [],
  };
}

function patamarRet(id: string, x0: number, y0: number, x1: number, y1: number): StairLanding {
  return {
    id,
    kind: 'landing',
    boundary: [
      linha({ x: x0, y: y0 }, { x: x1, y: y0 }),
      linha({ x: x1, y: y0 }, { x: x1, y: y1 }),
      linha({ x: x1, y: y1 }, { x: x0, y: y1 }),
      linha({ x: x0, y: y1 }, { x: x0, y: y0 }),
    ],
  };
}

function projeto(
  components: Array<StairRun | StairLanding>,
  extras: { tipo?: Record<string, unknown>; stair?: Record<string, unknown>; beams?: Array<{ id: string; x: number; y0: number; y1: number; width: number; depth?: number; levelId?: string }> } = {},
): { p: Project; id: string } {
  const p = createEmptyProject('Escada armadura');
  p.levels = LV.map((l) => ({ ...l }));
  p.stairTypes[defaultStairTypeId] = {
    ...p.stairTypes[defaultStairTypeId]!,
    structuralDepth: 0.2,
    landingThickness: 0.2,
    ...extras.tipo,
  } as never;
  p.beamTypes = {
    ...p.beamTypes!,
    bt_esc: { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_esc', width: 0.5, depth: 0.6 },
    bt_rasa: { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_rasa', width: 0.5, depth: 0.4 },
    bt_esc20: { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_esc20', width: 0.2, depth: 0.4 },
  };
  const id = 'st';
  const st = makeStair({
    id,
    typeId: defaultStairTypeId,
    levelId: 'lv_0',
    topLevelId: 'lv_1',
    components,
    mark: 'ES1',
    ...extras.stair,
  });
  const els: Record<string, Element> = { [id]: { ...st, order: 1 } as Element };
  for (const [i, b] of (extras.beams ?? []).entries()) {
    const tipo = b.depth ? 'bt_rasa' : b.width >= 0.4 ? 'bt_esc' : 'bt_esc20';
    els[b.id] = {
      ...makeBeam({
        id: b.id,
        typeId: tipo,
        levelId: b.levelId ?? 'lv_1',
        a: { x: b.x, y: b.y0 },
        b: { x: b.x, y: b.y1 },
      }),
      order: i + 2,
    } as Element;
  }
  p.elements = els;
  return { p, id };
}

const barrasDa = (p: Project, id = 'st'): ArmaduraBarra[] => barrasDoElemento(p, id);

function distanciaALinha(pt: readonly number[], a: { x: number; y: number }, u: { x: number; y: number }): number {
  const nx = -u.y;
  const ny = u.x;
  return (pt[0]! - a.x) * nx + (pt[1]! - a.y) * ny;
}

describe('escada estrutural: barras, patamares, volume e apoio', () => {
  it('item 1: primeira e última longitudinais dentro do concreto com cobrimento, em qualquer direção', () => {
    for (const ang of [0, Math.PI / 2, (37 * Math.PI) / 180]) {
      const dir = { x: Math.cos(ang), y: Math.sin(ang) };
      const { p } = projeto([runReto('r1', { x: 2, y: -1 }, dir, 1.2, 4, 10)]);
      const barras = barrasDa(p);
      const long = barras.filter((b) => b.papel === 'malha' && b.bitolaMm === 8);
      expect(long.length).toBeGreaterThanOrEqual(8);
      const u = { x: dir.x / Math.hypot(dir.x, dir.y), y: dir.y / Math.hypot(dir.x, dir.y) };
      // Ponto de referência da borda esquerda: o início do lance em (2,-1).
      let minLat = Infinity;
      let maxLat = -Infinity;
      for (const b of long) {
        for (const pt of b.pontos) {
          const lat = distanciaALinha(pt, { x: 2, y: -1 }, u);
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
      // Cobrimento de 25 mm + raio de 4 mm = 29 mm; a barra da ponta ainda recua os 8 mm do gancho que a cruza.
      expect(minLat, `ang ${ang}`).toBeGreaterThanOrEqual(0.029 - 1e-6);
      expect(maxLat, `ang ${ang}`).toBeLessThanOrEqual(1.2 - 0.029 + 1e-6);
      // As barras extremas não coincidem com a borda (antes ficavam em 0 e 1,20).
      expect(minLat).toBeCloseTo(0.037, 3);
      expect(maxLat).toBeCloseTo(1.2 - 0.037, 3);
    }
  });

  it('item 1: prolongamento até o apoio real (viga sob a ponta), valor do usuário no patamar e nada no ar sem patamar', () => {
    // Viga de 0,50 m centrada na ponta x=4: face externa em x=4,25; cobrimento+raio 29 mm => 0,221 m.
    const comApoio = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10)], {
      beams: [{ id: 'v1', x: 4, y0: -0.4, y1: 1.6, width: 0.5 }],
    });
    const bs = barrasDa(comApoio.p);
    const maxX = Math.max(...bs.flatMap((b) => b.pontos.filter((q) => q[2] > 2.5).map((q) => q[0])));
    expect(maxX).toBeCloseTo(4 + 0.221, 3);
    // Viga rasa, que passa acima do fundo do lance: depois da ponta não há concreto sob ela, a barra sobe antes.
    const rasa = barrasDa(projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10)], { beams: [{ id: 'v1', x: 4, y0: -0.4, y1: 1.6, width: 0.5, depth: 0.4 }] }).p);
    expect(Math.max(...rasa.flatMap((b) => b.pontos.map((q) => q[0])))).toBeCloseTo(4 - 0.029, 2);

    // Valor do usuário (0,90 m): a ancoragem é medida a partir da dobra na face de cima do patamar, não da ponta do lance.
    const comUsuario = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10), patamarRet('p1', 4, 0, 6, 1.2)], {
      tipo: { extensaoApoioM: 0.9 },
    });
    const doLance = barrasDa(comUsuario.p).find((b) => b.bitolaMm === 8 && b.pontos.length >= 4 && b.pontos[0]![0] < 1 && Math.abs(b.pontos.at(-2)![2] - 2.971) < 1e-6)!;
    const [dobra, ponta, gancho] = doLance.pontos.slice(-3) as [[number, number, number], [number, number, number], [number, number, number]];
    expect(Math.abs(dobra[2]! - 2.971)).toBeLessThan(1e-6);
    expect(ponta[0]! - dobra[0]!).toBeCloseTo(0.9, 3);
    // Ponta com a dobra de 8 cm para dentro do patamar.
    expect(ponta[2]! - gancho[2]!).toBeCloseTo(0.08, 3);

    // Escada em L com patamar só no encontro: a ponta externa do 1º lance não tem patamar nem apoio.
    const emL = projeto([
      runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10),
      patamarRet('p1', 4, 0, 5.2, 1.2),
      runReto('r2', { x: 4, y: 1.2 }, { x: 0, y: 1 }, 1.2, 2.8, 6),
    ]);
    const bl = barrasDa(emL.p).filter((b) => b.lanceIndice === 0);
    const minProj = Math.min(...bl.flatMap((b) => b.pontos.map((q) => q[0])));
    expect(minProj).toBeGreaterThanOrEqual(0.028);
  });

  it('item 2: barras dentro da espessura da laje (face inferior/superior com cobrimento), não na linha dos degraus', () => {
    const { p } = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 12)], {
      tipo: {
        structuralDepth: 0.2,
        armadura: [
          { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 },
          { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 20 },
        ],
      },
    });
    const barras = barrasDa(p);
    const long = barras.filter((b) => b.papel === 'malha' && b.pontos.length >= 2 && Math.abs(b.pontos[0]![1] - b.pontos[1]![1]) < 1e-6);
    expect(long.some((b) => b.face === 'inferior')).toBe(true);
    expect(long.some((b) => b.face === 'superior')).toBe(true);
    const tipo = p.stairTypes[defaultStairTypeId]!;
    const l = lancesDaEscada(p.elements.st as Stair, tipo, 0, 3)[0]!;
    const cov = 0.029 / l.cos;
    for (const b of long) {
      for (const pt of b.pontos) {
        if (pt[0] < -1e-6 || pt[0] > 4 + 1e-6) continue;
        const topo = linhaDosDegraus(l, pt[0]);
        // Ponta sem apoio: a barra sobe dentro do primeiro degrau, com o cobrimento medido no piso dele.
        if (pt[0] < l.passo) {
          expect(pt[2]).toBeLessThanOrEqual(l.za + l.espelho - 0.029 + 1e-6);
          expect(pt[2]).toBeGreaterThanOrEqual(0.029 - 1e-6);
          continue;
        }
        if (b.face === 'superior') expect(pt[2]).toBeLessThanOrEqual(topo - cov + 1e-6);
        else expect(pt[2]).toBeLessThanOrEqual(topo - cov + 1e-6);
        // Espessura perpendicular: o fundo está a 20 cm da linha dos degraus, medidos na normal (ou no piso base).
        expect(pt[2]).toBeGreaterThanOrEqual(Math.max(0, topo - l.tv) + 0.029 - 1e-6);
      }
    }
  });

  it('item 3: longitudinal segue do lance para o patamar e termina ancorada no apoio (dobra vertical dentro da viga)', () => {
    const { p } = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10), patamarRet('p1', 4, 0, 5.2, 1.2)], {
      beams: [{ id: 'v1', x: 5.2, y0: -0.4, y1: 1.6, width: 0.2 }],
    });
    const barras = barrasDa(p).filter((b) => b.lanceIndice === 0 && b.face === 'inferior' && b.bitolaMm === 8);
    const ancoradas = barras.filter((b) => {
      if (b.pontos.length < 3) return false;
      // O gancho pode estar no começo ou no fim do caminho da barra.
      return [b.pontos, [...b.pontos].reverse()].some((pts) => {
      const fim = pts[pts.length - 1]!;
      const ant = pts[pts.length - 2]!;
      // O gancho fica vertical dentro da viga (subindo a partir do fundo do patamar).
      const vertical = Math.abs(fim[0] - ant[0]) < 1e-9 && Math.abs(fim[1] - ant[1]) < 1e-9 && Math.abs(ant[2] - fim[2]) > 0.05;
      return vertical && fim[0] > 5.1 && fim[0] < 5.3 && fim[2] > 2.6;
      });
    });
    expect(ancoradas.length).toBeGreaterThan(0);
    // A que corre pelo fundo do patamar é a que vai até a face oposta do apoio.
    const maiorX = (x: ArmaduraBarra): number => Math.max(...x.pontos.map((q) => q[0]));
    const b = [...ancoradas].sort((u, v) => maiorX(v) - maiorX(u))[0]!;
    const xs = b.pontos.map((q) => q[0]);
    expect(Math.min(...xs)).toBeLessThan(4); // prolonga para dentro do lance (cruzando o canto)
    expect(Math.max(...xs)).toBeCloseTo(5.2 + 0.1 - 0.029, 3); // ancorada na face oposta do apoio, com cobrimento
    expect(b.pontos.some((q) => q[0] > 5.1 && q[2] < 2.85)).toBe(true);
  });

  it('item 4: no canto reentrante a barra de baixo não dobra: duas barras distintas se cruzam e se prolongam', () => {
    const { p } = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10), patamarRet('p1', 4, 0, 5.2, 1.2)]);
    const barras = barrasDa(p).filter((b) => b.lanceIndice === 0 && b.face === 'inferior' && b.bitolaMm === 8);
    const horiz = (a: readonly number[], c: readonly number[]) => Math.abs(a[2]! - c[2]!) < 1e-9 && Math.abs(a[0]! - c[0]!) > 0.02;
    const inclinada = (a: readonly number[], c: readonly number[]) => Math.abs(c[0]! - a[0]!) > 0.02 && Math.abs(c[2]! - a[2]!) > 0.02;
    // Barra do lance: passa reta pelo canto x=4 e só dobra junto à face de cima do patamar (z = 3 − 2,9 cm).
    const reta = barras.find((b) =>
      b.pontos.some((q, i, a) => i > 0 && i + 1 < a.length && inclinada(a[i - 1]!, q) && horiz(q, a[i + 1]!) && q[0] > 4 && Math.abs(q[2] - 2.971) < 1e-6),
    );
    // Barra do patamar: corre no fundo dele (z = 3 − 0,20 + 2,9 cm) e sobe para dentro do lance.
    const fundo = barras.find((b) =>
      b.pontos.some((q, i, a) => i > 0 && i + 1 < a.length && horiz(a[i - 1]!, q) && inclinada(q, a[i + 1]!) && Math.abs(q[2] - 2.829) < 1e-6 && a[i + 1]![0] < 4),
    );
    expect(reta, 'barra do lance').toBeDefined();
    expect(fundo, 'barra do patamar').toBeDefined();
    expect(reta!.id).not.toBe(fundo!.id);
  });

  it('item 5: armadura superior opcional no apoio com os valores do usuário', () => {
    const sem = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10)], {
      beams: [{ id: 'v1', x: 4, y0: -0.4, y1: 1.6, width: 0.5 }],
    });
    expect(barrasDa(sem.p).some((b) => b.face === 'superior')).toBe(false);

    const com = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10)], {
      stair: { armaduraApoioSuperior: { chegada: { bitolaMm: 10, espacamentoCm: 20, avancoLanceM: 1.2, entraLajeM: 0.5 } } },
      beams: [{ id: 'v1', x: 4, y0: -0.4, y1: 1.6, width: 0.5 }],
    });
    const sup = barrasDa(com.p).filter((b) => b.face === 'superior' && b.bitolaMm === 10 && b.papel === 'longitudinal');
    // Largura útil 1,20 - 2*0,03 = 1,14 m; 7 barras com espaçamento efetivo de 0,19 m (não passa de 20 cm).
    expect(sup).toHaveLength(7);
    for (const b of sup) {
      expect(b.espacamentoCm).toBe(20);
      // C é a soma dos trechos: avanço no lance, o que passa sobre a viga e a perna para baixo (sem laje).
      const soma = b.pontos.slice(1).reduce((t, q, i) => t + Math.hypot(q[0] - b.pontos[i]![0], q[1] - b.pontos[i]![1], q[2] - b.pontos[i]![2]), 0);
      expect(b.comprimentoM).toBeCloseTo(soma, 3);
      expect(soma).toBeGreaterThan(1.2);
      expect(b.negativaApoio).toBe('chegada');
      expect(b.pontos.length).toBeGreaterThanOrEqual(2);
    }
    // Espaçamento efetivo entre barras consecutivas na largura (y) não passa do pedido.
    const ys = sup.map((b) => b.pontos[0]![1]).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeLessThanOrEqual(0.2 + 1e-6);
  });

  it('item 6: patamar pelo contorno real (barras recortadas e área/volume/forma sem a caixa envolvente)', () => {
    const recortado: StairLanding = {
      id: 'p1',
      kind: 'landing',
      boundary: [
        linha({ x: 4, y: 0 }, { x: 6, y: 0 }),
        linha({ x: 6, y: 0 }, { x: 6, y: 1 }),
        linha({ x: 6, y: 1 }, { x: 5, y: 1 }),
        linha({ x: 5, y: 1 }, { x: 5, y: 2 }),
        linha({ x: 5, y: 2 }, { x: 4, y: 2 }),
        linha({ x: 4, y: 2 }, { x: 4, y: 0 }),
      ],
    };
    const { p } = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10), recortado], {
      tipo: {
        structuralDepth: 0.2,
        landingThickness: 0.15,
        armadura: [
          { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 25 },
          { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 8, espacamentoCm: 25 },
        ],
      },
    });
    const barras = barrasDa(p).filter((b) => b.pontos.every((q) => q[2] > 2.5));
    expect(barras.length).toBeGreaterThan(0);
    // Nenhum ponto na caixa envolvente fora do L (x>5 e y>1 é o canto vazio).
    for (const b of barras) for (const q of b.pontos) expect(q[0] > 5.001 && q[1] > 1.001).toBe(false);

    const tab = tabelaFerrosDoProjeto(p, { elementoIds: ['st'] });
    const g = tab.grupos[0]!;
    // 10 espelhos em 4 m (piso 4/9, espelho 0,30): sob os degraus 6,00 m²; sob o fundo inclinado (tan 0,675, vertical
    // 0,241299) 4,47793 m²; lance = 1,52207 × 1,20 = 1,826483 m³. Patamar em L: 3,00 m² × 0,15 = 0,45 m³ (a caixa 2×2
    // daria 0,60). Cunha até a dobra única no fundo do patamar: 0,113417 m² × 1,20 = 0,136101 m³.
    expect(g.volumeConcretoM3).toBeCloseTo(2.412584, 5);
    // Forma: (4*1,2 + 3,0) * 2 = 15,60 m² (com caixa envolvente daria 17,60 m²).
    expect(g.areaFormaM2).toBeCloseTo(15.6, 6);
  });

  it('item 7: volume = área entre os degraus e o fundo da laje (conta conferida com literais)', () => {
    // Lance: 4,00 m, altura 2,40 m, largura 1,20 m, 12 espelhos (11 pisos de 4/11, espelho 0,20), espessura 0,20 m
    // perpendicular. Sob os degraus: 4/11 × 0,20 × 66 = 4,8 m². Fundo: tan 0,55, vertical 0,228254, parado no piso base:
    // 0,55/2 × (4 − 0,415007)² = 3,534347 m². Volume = (4,8 − 3,534347) × 1,20 = 1,518784 m³.
    const p = createEmptyProject('Volume escada');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Piso', elevation: 2.4 })];
    p.stairTypes[defaultStairTypeId] = { ...p.stairTypes[defaultStairTypeId]!, structuralDepth: 0.2, landingThickness: 0.2 } as never;
    p.elements.st = {
      ...makeStair({
        id: 'st',
        typeId: defaultStairTypeId,
        levelId: 'lv_0',
        topLevelId: 'lv_1',
        components: [runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 12)],
        mark: 'ESV',
      }),
      order: 1,
    } as Element;
    const tab = tabelaFerrosDoProjeto(p, { elementoIds: ['st'] });
    expect(tab.grupos[0]!.volumeConcretoM3).toBeCloseTo(1.518784, 5);
  });
});
