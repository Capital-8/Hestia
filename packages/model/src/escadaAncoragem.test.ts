/**
 * Forma da ancoragem da escada: saída, chegada e patamar interno, com viga e sem viga (direto na camada de concreto do
 * piso ou da laje), em várias inclinações, espessuras e sentidos.
 */
import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento,
  createEmptyProject,
  defaultStairTypeId,
  makeBeam,
  makeFloor,
  makeLevel,
  makeSlab,
  makeStair,
  type Element,
  type Project,
  type StairCurve,
  type StairLanding,
  type StairRun,
} from './index.ts';

interface Caso {
  passo: number;
  esp: number;
  ang: number;
  vigas?: 'todas' | 'nenhuma' | 'saida' | 'chegada';
  placas?: boolean;
}

const H = 3;
const h = H / 17;
const zPat = 9 * h;
/** Camadas acima do concreto (contrapiso e revestimento) e a espessura do concreto do piso e da laje. */
const ACAB = 0.04;
const PLACA = 0.12;
const BEIRA = 0.029;

function montar(c: Caso) {
  const l1 = 8 * c.passo;
  const x2 = l1 + 1.2;
  const fim = x2 + 7 * c.passo;
  const cos = Math.cos(c.ang);
  const sin = Math.sin(c.ang);
  const rot = (x: number, y: number) => ({ x: x * cos - y * sin, y: x * sin + y * cos });
  const linha = (ax: number, ay: number, bx: number, by: number): StairCurve => ({ a: rot(ax, ay), b: rot(bx, by), sag: 0 });
  const lance = (id: string, x: number, n: number): StairRun => ({
    id,
    kind: 'run',
    boundaryLeft: [linha(x, 0, x + (n - 1) * c.passo, 0)],
    boundaryRight: [linha(x, 1.2, x + (n - 1) * c.passo, 1.2)],
    risers: Array.from({ length: n }, (_, i) => linha(x + i * c.passo, 0, x + i * c.passo, 1.2)),
    path: [],
  });
  const patamar: StairLanding = { id: 'p1', kind: 'landing', boundary: [linha(l1, 0, x2, 0), linha(x2, 0, x2, 1.2), linha(x2, 1.2, l1, 1.2), linha(l1, 1.2, l1, 0)] };
  const p: Project = createEmptyProject('Ancoragem');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: H })];
  p.stairTypes[defaultStairTypeId] = { ...p.stairTypes[defaultStairTypeId]!, structuralDepth: c.esp, landingThickness: c.esp };
  const camadas = [
    { function: 'finish1' as const, materialId: 'mat_ceramica', thickness: 0.01, wraps: false },
    { function: 'substrate' as const, materialId: 'mat_argamassa', thickness: ACAB - 0.01, wraps: false },
    { function: 'structure' as const, materialId: 'mat_concreto', thickness: PLACA, wraps: false },
  ];
  p.slabTypes.ls_t = { ...Object.values(p.slabTypes)[0]!, id: 'ls_t', layers: camadas };
  p.floorTypes.ft_t = { ...Object.values(p.floorTypes)[0]!, id: 'ft_t', layers: camadas };
  p.beamTypes = { ...p.beamTypes!, bt_v: { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_v', width: 0.15, depth: 0.4 } };
  const els: Record<string, Element> = {};
  let ordem = 1;
  const por = <T extends { id: string }>(e: T): void => {
    els[e.id] = { ...e, order: ordem++ } as unknown as Element;
  };
  por(makeStair({ id: 'st', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [lance('r1', 0, 9), patamar, lance('r2', x2, 8)], mark: 'E1' }));
  const ret = (x0: number, x1: number) => [rot(x0, -1), rot(x1, -1), rot(x1, 2.2), rot(x0, 2.2)];
  if (c.placas !== false) {
    por(makeFloor({ id: 'piso', typeId: 'ft_t', levelId: 'lv_0', boundary: ret(-1.5, fim + 2) }));
    por(makeSlab({ id: 'laje', typeId: 'ls_t', levelId: 'lv_1', boundary: ret(fim, fim + 2) }));
  }
  const vigas = c.vigas ?? 'nenhuma';
  const eixos: [string, number, number][] = [];
  if (vigas === 'todas' || vigas === 'saida') eixos.push(['V1', 0, -ACAB]);
  if (vigas === 'todas' || vigas === 'chegada') eixos.push(['V4', fim, H - ACAB]);
  for (const [id, x, topo] of eixos) {
    por({ ...makeBeam({ id, typeId: 'bt_v', levelId: 'lv_0', a: rot(x, -0.4), b: rot(x, 1.6) }), zOffset: topo });
  }
  p.elements = els;
  /** Barras longitudinais de um mesmo plano vertical, em (s, z). */
  const barras = (): [number, number][][] => {
    const todas = barrasDoElemento(p, 'st')
      .filter((b) => b.bitolaMm === 8)
      .map((b) => b.pontos.map((q) => ({ s: q[0] * cos + q[1] * sin, n: -q[0] * sin + q[1] * cos, z: q[2] })));
    const n0 = Math.min(...todas.flat().map((q) => q.n));
    return todas.filter((b) => b.every((q) => Math.abs(q.n - n0) < 1e-3)).map((b) => b.map((q): [number, number] => [q.s, q.z]));
  };
  const tan = h / c.passo;
  const k = Math.hypot(1, tan);
  return { p, barras, l1, x2, fim, tan, k, tv: c.esp * k };
}

type Obra = ReturnType<typeof montar>;
type Seg = [[number, number], [number, number]];

const segmentos = (b: [number, number][]): Seg[] => b.slice(1).map((q, i) => [b[i]!, q]);
const horizontal = ([a, b]: Seg): boolean => Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(a[0] - b[0]) > 1e-3;
const vertical = ([a, b]: Seg): boolean => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) > 1e-3;
const inclinado = (o: Obra) => ([a, b]: Seg): boolean => Math.abs((b[1] - a[1]) / (b[0] - a[0]) - o.tan) < 1e-3;
const perto = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3;

function cruzam([a, b]: Seg, [c, d]: Seg): boolean {
  const lado = (p: [number, number], q: [number, number], r: [number, number]): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return lado(a, b, c) * lado(a, b, d) < -1e-12 && lado(c, d, a) * lado(c, d, b) < -1e-12;
}

/** Faces do concreto do lance, do patamar, das placas e das vigas na posição `s`. */
function concreto(o: Obra, c: Caso, s: number): [number, number][] {
  const out: [number, number][] = [];
  const zs = (x: number) => x * o.tan - o.tv;
  const dentro = (a: number, b: number) => s >= a - 1e-9 && s <= b + 1e-9;
  const placas = c.placas !== false;
  if (dentro(0, o.l1)) out.push([Math.max(zs(s), placas ? -ACAB - PLACA : 0), Math.min(zPat, (Math.floor(s / c.passo + 1e-9) + 1) * h)]);
  if (dentro(o.l1, o.x2)) {
    const chega = Math.min(zs(s), zPat - c.esp);
    const sai = Math.max((s - o.x2) * o.tan + zPat - o.tv, zPat - c.esp);
    out.push([Math.min(chega, sai), zPat]);
  }
  if (dentro(o.x2, o.fim)) {
    const sobe = (s - o.x2) * o.tan + zPat - o.tv;
    out.push([Math.max(sobe, zPat - c.esp), Math.min(H, zPat + (Math.floor((s - o.x2) / c.passo + 1e-9) + 1) * h)]);
  }
  if (placas) {
    if (s < 0) out.push([-ACAB - PLACA, -ACAB]);
    if (s >= o.fim) out.push([Math.min((s - o.x2) * o.tan + zPat - o.tv, H - ACAB - PLACA), H - ACAB]);
  }
  const vigas = c.vigas ?? 'nenhuma';
  const viga = (x: number, topo: number) => dentro(x - 0.075, x + 0.075) && out.push([topo - 0.4, topo]);
  if (vigas === 'todas' || vigas === 'saida') viga(0, -ACAB);
  if (vigas === 'todas' || vigas === 'chegada') viga(o.fim, H - ACAB);
  return out;
}

function tudoDentro(o: Obra, c: Caso): void {
  for (const b of o.barras()) {
    for (const [a, z] of segmentos(b)) {
      for (let i = 0; i <= 20; i++) {
        const s = a[0] + ((z[0] - a[0]) * i) / 20;
        const q = a[1] + ((z[1] - a[1]) * i) / 20;
        const ok = concreto(o, c, s).some(([z0, z1]) => q >= z0 + 0.012 && q <= z1 - 0.012);
        expect(ok, `ponto (${s.toFixed(3)}, ${q.toFixed(3)}) fora do concreto`).toBe(true);
      }
    }
  }
}

const VARIANTES: Caso[] = [
  { passo: 0.28, esp: 0.15, ang: 0 },
  { passo: 0.25, esp: 0.12, ang: Math.PI / 2 },
  { passo: 0.32, esp: 0.2, ang: (217 * Math.PI) / 180 },
];
const nome = (c: Caso): string => `passo ${c.passo}, laje ${c.esp}, sentido ${Math.round((c.ang * 180) / Math.PI)}°`;

/** Barra do lance que passa reta pelo canto e dobra na horizontal junto à face de cima. */
const atravessa = (o: Obra, x: number, zTopo: number) =>
  o.barras().find((b) =>
    segmentos(b).some(
      (s, i, a) => inclinado(o)(s) && i + 1 < a.length && horizontal(a[i + 1]!) && perto(s[1][1], zTopo - BEIRA) && s[1][0] > x && a[i + 1]![1][0] >= s[1][0] + 0.09,
    ),
  );
/** Barra da laje/patamar: corre no fundo e sobe para dentro do lance, junto à face de cima dele. */
const daPlaca = (o: Obra, zFundo: number, zPitch: (s: number) => number) =>
  o.barras().find((b) =>
    segmentos(b).some(
      (s, i, a) => horizontal(s) && perto(s[0][1], zFundo + BEIRA) && [a[i - 1], a[i + 1]].some((v) => v && inclinado(o)(v) && v.some((q) => perto(q[1], zPitch(q[0]) - BEIRA * o.k) && q[0] < s[0][0] + 0.2)),
    ),
  );

describe.each(VARIANTES)('ancoragem sem viga, direto no concreto do piso e da laje (%o)', (c) => {
  it(`saída: uma barra só, com uma dobra, horizontal no fundo do concreto do piso (${nome(c)})`, () => {
    const o = montar(c);
    const zFundo = -ACAB - PLACA;
    const bs = o.barras().filter((b) => b.some((q) => perto(q[1], zFundo + BEIRA) && q[0] < 0.3));
    expect(bs).toHaveLength(1);
    const [g, a, b] = segmentos(bs[0]!);
    // Gancho na ponta, depois o trecho horizontal e a inclinada: uma dobra só no canto.
    expect(vertical(g!)).toBe(true);
    expect(g![0][1]).toBeGreaterThan(g![1][1]);
    expect(horizontal(a!)).toBe(true);
    expect(inclinado(o)(b!)).toBe(true);
    expect(a![1][0] - a![0][0]).toBeGreaterThanOrEqual(0.39);
  });

  it('patamar interno: a barra do lance vai à face de cima e cruza a barra do fundo do patamar', () => {
    const o = montar(c);
    const a = atravessa(o, o.l1, zPat)!;
    const b = daPlaca(o, zPat - c.esp, (s) => s * o.tan)!;
    expect(a, 'barra do lance').toBeDefined();
    expect(b, 'barra do patamar').toBeDefined();
    expect(segmentos(a).some((s) => segmentos(b).some((t) => cruzam(s, t)))).toBe(true);
    // A mesma barra do fundo do patamar sobe pelo lance seguinte com uma dobra.
    expect(Math.max(...b.map((q) => q[0]))).toBeGreaterThan(o.x2 + 0.5);
  });

  it('chegada: a barra do lance vai à face de cima da laje e a de baixo da laje entra no lance', () => {
    const o = montar(c);
    const zTopo = H - ACAB;
    const a = atravessa(o, o.fim, zTopo)!;
    const b = daPlaca(o, zTopo - PLACA, (s) => zPat + (s - o.x2) * o.tan)!;
    expect(a, 'barra do lance').toBeDefined();
    expect(b, 'barra da laje').toBeDefined();
    expect(a).not.toBe(b);
    expect(segmentos(a).some((s) => segmentos(b).some((t) => cruzam(s, t)))).toBe(true);
    expect(Math.max(...b.map((q) => q[0]))).toBeGreaterThan(o.fim + 0.2);
  });

  it('nenhuma barra sai do concreto', () => {
    tudoDentro(montar(c), c);
  });
});

describe.each(VARIANTES.map((v): Caso => ({ ...v, vigas: 'todas' })))('ancoragem nas vigas reais (%o)', (c) => {
  /** Barra que termina dentro da seção da viga com um trecho vertical (gancho ou subida na viga). */
  const comGanchoNa = (o: Obra, x: number, topo: number) =>
    o.barras().filter((b) =>
      [segmentos(b)[0]!, segmentos(b)[1]!, segmentos(b).at(-2)!, segmentos(b).at(-1)!].some((s) => vertical(s) && Math.abs(s[0][0] - x) <= 0.075 && s.every((q) => q[1] <= topo - 0.02 && q[1] >= topo - 0.4)),
    );

  it('saída e chegada terminam com gancho dentro da viga; o patamar é a laje simples da escada', () => {
    const o = montar(c);
    expect(comGanchoNa(o, 0, -ACAB).length).toBeGreaterThan(0);
    expect(comGanchoNa(o, o.fim, H - ACAB).length).toBeGreaterThan(0);
  });

  it('nenhuma barra sai do concreto', () => {
    tudoDentro(montar(c), c);
  });
});

describe('um lado com viga e o outro com laje; nenhum apoio', () => {
  it.each(['saida', 'chegada'] as const)('viga só na %s: os dois lados ancoram', (vigas) => {
    const c: Caso = { passo: 0.28, esp: 0.15, ang: 0, vigas };
    const o = montar(c);
    tudoDentro(o, c);
    const s = o.barras().flat().map((q) => q[0]);
    expect(Math.min(...s)).toBeLessThan(vigas === 'saida' ? -0.03 : -0.3);
    expect(Math.max(...s)).toBeGreaterThan(o.fim + (vigas === 'chegada' ? 0.03 : 0.3));
  });

  it('sem piso, laje nem viga não há apoio inventado: nada passa das pontas da escada', () => {
    const c: Caso = { passo: 0.28, esp: 0.15, ang: 0, placas: false };
    const o = montar(c);
    tudoDentro(o, c);
    const s = o.barras().flat().map((q) => q[0]);
    expect(Math.min(...s)).toBeGreaterThan(0);
    expect(Math.max(...s)).toBeLessThan(o.fim);
  });

  it('mexer na laje ou na viga recalcula; mexer longe não', () => {
    const o = montar({ passo: 0.28, esp: 0.15, ang: 0, vigas: 'chegada' });
    const antes = barrasDoElemento(o.p, 'st');
    expect(barrasDoElemento(o.p, 'st')).toBe(antes);
    const viga = o.p.elements.V4 as Element & { zOffset: number };
    const movida: Project = { ...o.p, elements: { ...o.p.elements, V4: { ...viga, zOffset: viga.zOffset - 1.5 } as Element } };
    expect(barrasDoElemento(movida, 'st').map((b) => b.pontos)).not.toEqual(antes.map((b) => b.pontos));
    const semViga = montar({ passo: 0.28, esp: 0.15, ang: 0 });
    const semLaje: Project = { ...semViga.p, slabTypes: { ...semViga.p.slabTypes, ls_t: { ...semViga.p.slabTypes.ls_t!, layers: semViga.p.slabTypes.ls_t!.layers.map((x) => (x.function === 'structure' ? { ...x, thickness: 0.2 } : x)) } } };
    expect(barrasDoElemento(semLaje, 'st').map((b) => b.pontos)).not.toEqual(barrasDoElemento(semViga.p, 'st').map((b) => b.pontos));
  });
});
