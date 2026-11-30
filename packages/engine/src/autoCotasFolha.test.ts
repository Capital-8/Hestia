import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Dimension, type Project } from '@hestia/model';
import { cotasAutomaticas, chamadasPrevistas, type AutoCotaOptions } from './autoCotas.ts';

/**
 * Cotas automáticas com qualidade de prancha: afastamentos em mm de PAPEL na escala da vista, vão livre (padrão), eixo a
 * eixo e completa, base no elemento mais saliente e faixa das chamadas. Sala 6 × 4 m de alvenaria de 18,4 cm (acabada),
 * com uma divisória interna em x = 3 e uma porta de 0,90 m na parede sul.
 */
const RECT: Array<[number, number, number, number]> = [
  [0, 0, 6, 0],
  [6, 0, 6, 4],
  [6, 4, 0, 4],
  [0, 4, 0, 0],
];

function parede(s: ProjectStore, id: string, [x0, y0, x1, y1]: [number, number, number, number], flipped = true): void {
  s.exec({
    type: 'addWall',
    wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, flipped, joinStart: { kind: 'butt', flip: false }, joinEnd: { kind: 'butt', flip: false } }),
  });
}

function sala(extras: Array<[string, [number, number, number, number]]> = [['div', [3, 0, 3, 4]]], porta = true): Project {
  const s = new ProjectStore(createEmptyProject());
  ['s', 'l', 'n', 'o'].forEach((id, i) => parede(s, id, RECT[i]!));
  for (const [id, seg] of extras) parede(s, id, seg);
  if (porta) s.exec({ type: 'addOpening', opening: { id: 'p1', kind: 'door', typeId: 'ot_p90', hostId: 's', offset: 1.5, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  return s.project;
}

const comp = (d: Dimension): number => Math.round(Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) * 1000) / 1000;
const SUL: AutoCotaOptions = { lados: 'sul' };
const camadas = (cotas: Dimension[]): number[] => [...new Set(cotas.map((c) => Math.round(Math.abs(c.offset) * 1e4) / 1e4))].sort((a, b) => a - b);

describe('cotas automáticas: afastamentos em mm de papel na escala da vista', () => {
  it('1:100: primeira linha a 10 mm de papel (1,00 m) e 7 mm entre linhas (0,70 m)', () => {
    const o = camadas(cotasAutomaticas(sala(), 'lv_0', SUL));
    expect(o.length).toBeGreaterThanOrEqual(3);
    expect(o[0]).toBeCloseTo(1.0, 6);
    expect(o[1]).toBeCloseTo(1.7, 6);
    expect(o[2]).toBeCloseTo(2.4, 6);
  });

  it('o afastamento no papel é o mesmo em qualquer escala: 1:50 e 1:200', () => {
    const o50 = camadas(cotasAutomaticas(sala(), 'lv_0', { ...SUL, escala: 50 }));
    const o200 = camadas(cotasAutomaticas(sala(), 'lv_0', { ...SUL, escala: 200 }));
    expect(o50.slice(0, 2)).toEqual([expect.closeTo(0.5, 6), expect.closeTo(0.85, 6)]);
    // Em 1:200 o texto ocupa o dobro do trecho e há chamadas: a primeira linha é a mesma, a seguinte parte da faixa delas.
    expect(o200[0]).toBeCloseTo(2.0, 6);
    expect(o200[1]! - o200[0]!).toBeGreaterThanOrEqual(1.4 - 1e-9);
  });

  it('a primeira linha e o espaçamento (mm de papel) são ajustáveis', () => {
    const o = camadas(cotasAutomaticas(sala(), 'lv_0', { ...SUL, offsetMm: 15, espacamentoMm: 10 }));
    expect(o[0]).toBeCloseTo(1.5, 6);
    expect(o[1]).toBeCloseTo(2.5, 6);
  });

  it('metros fixos (offset/espacamento) continuam valendo quando dados', () => {
    const o = camadas(cotasAutomaticas(sala(), 'lv_0', { ...SUL, offset: 0.6, espacamento: 0.45 }));
    expect(o.slice(0, 3)).toEqual([expect.closeTo(0.6, 6), expect.closeTo(1.05, 6), expect.closeTo(1.5, 6)]);
  });
});

describe('cotas automáticas: espessura da parede', () => {
  it("'vão livre' (padrão): nenhum trecho de 0,184 m em nenhuma cadeia; a divisória só aparece como vãos face a face", () => {
    const cotas = cotasAutomaticas(sala(), 'lv_0', SUL);
    expect(cotas.length).toBeGreaterThan(0);
    expect(cotas.some((c) => Math.abs(comp(c) - 0.184) < 1e-3)).toBe(false);
    // Os dois vãos da sala: face interna da parede oeste até a face da divisória, e daí até a parede leste.
    const medidas = cotas.map(comp);
    expect(medidas.filter((m) => m === 2.816).length).toBeGreaterThanOrEqual(2);
  });

  it("'completa' mede as espessuras (comportamento anterior)", () => {
    const cotas = cotasAutomaticas(sala(), 'lv_0', { ...SUL, espessura: 'completa' });
    expect(cotas.filter((c) => Math.abs(comp(c) - 0.184) < 1e-3).length).toBeGreaterThanOrEqual(3);
  });

  it("'eixo a eixo': a cadeia de paredes mede 3 m e 3 m entre os eixos", () => {
    const cotas = cotasAutomaticas(sala([['div', [3, 0, 3, 4]]], false), 'lv_0', { ...SUL, espessura: 'eixo', aberturas: false, geometria: false, geral: false });
    expect(cotas.map(comp)).toEqual([3, 3]);
  });

  it('as cotas continuam presas às faces das paredes: selecionar a parede edita a cota', () => {
    const cotas = cotasAutomaticas(sala(), 'lv_0', { ...SUL, aberturas: false, geometria: false, geral: false });
    const refs = cotas.flatMap((c) => [c.refs?.a, c.refs?.b]).filter((r): r is NonNullable<typeof r> => !!r);
    const ids = new Set(refs.map((r) => ('elementId' in r ? r.elementId : r.wallId)));
    expect(ids.has('div')).toBe(true);
    expect(ids.has('o')).toBe(true);
    expect(ids.has('l')).toBe(true);
    for (const c of cotas) expect(c.refs?.a && c.refs?.b).toBeTruthy();
  });
});

describe('cotas automáticas: linha de base no elemento mais saliente', () => {
  it('parede perpendicular que avança além da parede sul leva a linha de base para a ponta dela', () => {
    const cotas = cotasAutomaticas(sala([['proj', [3, -1, 3, 0]]], false), 'lv_0', { ...SUL, offset: 1, espacamento: 0.5 });
    expect(cotas.length).toBeGreaterThan(0);
    for (const c of cotas) {
      expect(c.a.y).toBeCloseTo(-1, 6);
      expect(c.b.y).toBeCloseTo(-1, 6);
    }
    // Sem a parede que avança, a base é a face acabada da parede sul.
    const sem = cotasAutomaticas(sala([], false), 'lv_0', { ...SUL, offset: 1, espacamento: 0.5 });
    expect(sem[0]!.a.y).toBeCloseTo(-0.092, 6);
  });
});

describe('cotas automáticas: faixa das chamadas e cadeia repetida', () => {
  it('previsão de chamadas: trechos curtos isolados ficam ao lado da ponta; amontoados exigem chamada', () => {
    const largura = (): number => 0.9;
    // Parede de 0,18 entre dois vãos: cabe ao lado da ponta, sem chamada.
    expect(chamadasPrevistas([{ t0: 0, t1: 3 }, { t0: 3, t1: 3.18 }, { t0: 3.18, t1: 6 }], largura, 0.15, 0.04)).toBe(0);
    // Oito trechos de 0,1 m seguidos entre dois vãos: não há como todos ficarem ao lado.
    const densos = Array.from({ length: 8 }, (_, i) => ({ t0: 3 + i * 0.1, t1: 3.1 + i * 0.1 }));
    expect(chamadasPrevistas([{ t0: 0, t1: 3 }, ...densos, { t0: 3.8, t1: 6.8 }], largura, 0.15, 0.04)).toBeGreaterThan(0);
  });

  it('a cadeia seguinte parte da faixa de texto da cadeia com chamadas, não da linha dela', () => {
    // Quatro divisórias coladas (0,3 m de passo) fazem vãos de 0,116 m na cadeia de paredes: o texto não cabe nem ao lado.
    const colados: Array<[string, [number, number, number, number]]> = [1, 1.3, 1.6, 1.9, 2.2].map((x, i) => [`d${i}`, [x, 0, x, 4]]);
    const com = camadas(cotasAutomaticas(sala(colados, false), 'lv_0', { ...SUL, aberturas: false, geral: false }));
    const sem = camadas(cotasAutomaticas(sala([['d', [3, 0, 3, 4]]], false), 'lv_0', { ...SUL, aberturas: false, geral: false }));
    expect(com.length).toBe(2);
    expect(sem.length).toBe(2);
    // Sem chamadas, 7 mm entre linhas (0,70 m); com chamadas, a faixa (≈ 11,2 mm de papel, 1,12 m) mais o respiro.
    expect(sem[1]! - sem[0]!).toBeCloseTo(0.7, 6);
    expect(com[1]! - com[0]!).toBeGreaterThan(1.0);
  });

  it('uma cadeia idêntica à anterior do mesmo lado é descartada (sem portas, aberturas = paredes)', () => {
    const cotas = cotasAutomaticas(sala([['div', [3, 0, 3, 4]]], false), 'lv_0', SUL);
    const porCamada = new Map<number, string[]>();
    for (const c of cotas) {
      const k = Math.round(Math.abs(c.offset) * 1e3);
      porCamada.set(k, [...(porCamada.get(k) ?? []), `${c.a.x.toFixed(3)}:${c.b.x.toFixed(3)}`]);
    }
    const listas = [...porCamada.values()].map((l) => l.join('|'));
    expect(new Set(listas).size).toBe(listas.length);
  });
});
