import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento,
  createEmptyProject,
  defaultStairTypeId,
  makeBeam,
  makeLevel,
  makeStair,
  type Element,
  type Project,
  type StairCurve,
  type StairLanding,
  type StairRun,
} from '@hestia/model';
import { detalharEscada } from './escada.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const OPC = { lang: 'pt' as const, perfil: 'cor' as const };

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
  extras: { tipo?: Record<string, unknown>; stair?: Record<string, unknown>; beams?: Array<{ id: string; x: number; y0: number; y1: number; width: number; levelId?: string }> } = {},
): Project {
  const p = createEmptyProject('Escada detalhamento');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })];
  p.stairTypes[defaultStairTypeId] = {
    ...p.stairTypes[defaultStairTypeId]!,
    structuralDepth: 0.2,
    landingThickness: 0.2,
    ...extras.tipo,
  } as never;
  p.beamTypes = {
    ...p.beamTypes,
    bt_esc20: { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_esc20', width: 0.2, depth: 0.4 },
  };
  const id = 'st';
  const st = makeStair({
    id,
    typeId: defaultStairTypeId,
    levelId: 'lv_0',
    topLevelId: 'lv_1',
    components: components as never,
    mark: 'ES1',
    ...extras.stair,
  });
  const els: Record<string, Element> = { [id]: { ...st, order: 1 } as Element };
  for (const [i, b] of (extras.beams ?? []).entries()) {
    els[b.id] = {
      ...makeBeam({
        id: b.id,
        typeId: 'bt_esc20',
        levelId: b.levelId ?? 'lv_1',
        a: { x: b.x, y: b.y0 },
        b: { x: b.x, y: b.y1 },
      }),
      order: i + 2,
    } as Element;
  }
  p.elements = els;
  return p;
}

const des = (p: Project, id: string, opcoes = PT) => detalharEscada(p, 'st', opcoes).desenhos.find((d) => d.id === id)!;
const textos = (d: { lista: { labels: { text: string }[] } }): string[] => d.lista.labels.map((l) => l.text);

function localDaBarra(pt: readonly number[], origin: { x: number; y: number }, ux: number, uy: number, z0: number): { x: number; y: number } {
  const dx = pt[0]! - origin.x;
  const dy = pt[1]! - origin.y;
  return { x: dx * ux + dy * uy, y: pt[2]! - z0 };
}

describe('escada estrutural: planta, corte e barras desdobradas', () => {
  it('itens 1/2/3/4: o corte usa a geometria do modelo (barras dentro da espessura, dobra no apoio e canto em duas barras)', () => {
    const p = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10), patamarRet('p1', 4, 0, 5.2, 1.2)], {
      beams: [{ id: 'v1', x: 5.2, y0: -0.4, y1: 1.6, width: 0.2 }],
    });
    const c = des(p, 'corte-A');
    const barras = barrasDoElemento(p, 'st');
    const long = barras.filter((b) => b.lanceIndice === 0 && b.face === 'inferior' && b.bitolaMm === 8);
    expect(long.length).toBeGreaterThan(0);
    const strokes = c.lista.strokes.filter((s) => s.role === 'barra' && !s.closed);
    // Cada barra longitudinal do modelo tem um traço correspondente no corte, com os mesmos pontos locais (s, z).
    const pontosStrokes = strokes.map((s) => s.pts.map((q) => ({ x: q.x, y: q.y })));
    const ancorada = long.find((b) => {
      const pts = b.pontos;
      const fim = pts[pts.length - 1]!;
      const ant = pts[pts.length - 2]!;
      return Math.abs(fim[0] - ant[0]) < 1e-9 && Math.abs(ant[2] - fim[2]) > 0.05;
    });
    expect(ancorada, 'barra com dobra vertical no apoio').toBeDefined();
    const localAnc = ancorada!.pontos.map((q) => localDaBarra(q, { x: 0, y: 0 }, 1, 0, 0));
    const achou = pontosStrokes.some((st) => st.length >= localAnc.length && localAnc.every((q) => st.some((r) => Math.hypot(r.x - q.x, r.y - q.y) < 1e-6)));
    expect(achou, 'corte desenha a barra ancorada com os mesmos pontos do modelo').toBe(true);
    // Nenhum ponto longitudinal do corte fica na linha dos degraus (topo) sem cobrimento.
    const run = p.elements.st as { components: StairRun[] };
    const L = 4;
    void run;
    for (const st of strokes) {
      for (const q of st.pts) {
        // No primeiro degrau a ponta sem apoio sobe com a dobra e cruza a linha dos cantos.
        if (q.x < L / 9 || q.x > L + 1e-6) continue;
        // 10 espelhos em 4 m: a linha dos cantos dos degraus sobe 0,675 por metro.
        const topo = 0.675 * q.x;
        expect(Math.abs(q.y - topo)).toBeGreaterThan(0.02);
      }
    }
    // Duas barras distintas cruzando o canto reentrante: a do lance vai à face de cima e dobra; a do patamar corre no
    // fundo dele e sobe para dentro do lance.
    const horiz = (a: { x: number; y: number }, c: { x: number; y: number }) => Math.abs(a.y - c.y) < 1e-9 && Math.abs(a.x - c.x) > 0.02;
    const sobe = (a: { x: number; y: number }, c: { x: number; y: number }) => Math.abs(c.x - a.x) > 0.02 && Math.abs(c.y - a.y) > 0.02;
    const temInclinada = pontosStrokes.some((st) =>
      st.some((q, i) => i > 0 && i + 1 < st.length && sobe(st[i - 1]!, q) && horiz(q, st[i + 1]!) && q.x > 4 && Math.abs(q.y - 2.971) < 1e-6),
    );
    const temHorizontal = pontosStrokes.some((st) =>
      st.some((q, i) => i > 0 && i + 1 < st.length && horiz(st[i - 1]!, q) && sobe(q, st[i + 1]!) && Math.abs(q.y - 2.829) < 1e-6 && st[i + 1]!.x < 4),
    );
    expect(temInclinada).toBe(true);
    expect(temHorizontal).toBe(true);
  });

  it('item 8: planta com barras, chamadas e indicação do corte; transversais como pontos no corte; formas desdobradas', () => {
    const p = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10)]);
    const d = detalharEscada(p, 'st', OPC);
    const planta = d.desenhos.find((x) => x.id === 'planta')!;
    expect(planta.tipo).toBe('planta');
    expect(planta.titulo).toContain('PLANTA');
    expect(planta.lista.strokes.some((s) => s.role === 'barra')).toBe(true);
    const chamadas = planta.lista.labels.filter((l) => /^\d+ N\d+ /.test(l.text));
    expect(chamadas.length).toBeGreaterThanOrEqual(2);
    expect(planta.lista.strokes.some((s) => s.role === 'simbolo-corte')).toBe(true);
    expect(textos(planta)).toContain('A');
    const nomes = {
      pt: 'PLANTA',
      en: 'PLAN',
      es: 'PLANTA',
      de: 'GRUNDRISS',
      fr: 'PLAN',
      it: 'PIANTA',
      pl: 'RZUT',
    } as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const pl = d.desenhos.find((x) => x.id === 'planta')!;
      const outra = detalharEscada(p, 'st', { ...OPC, lang }).desenhos.find((x) => x.id === 'planta')!;
      void pl;
      expect(outra.titulo, lang).toContain(nomes[lang]);
    }
    const corte = des(p, 'corte-A');
    // Transversais em pontos no corte (círculos cheios de 14 vértices). Contam pelo comprimento inclinado: 4 m em planta,
    // 10 espelhos de 30 cm e piso de 4/9 m dão 4,825 m inclinado; teto(4,825 / 0,20) = 25 barras.
    const pontos = corte.lista.fills.filter((f) => f.polygons[0]?.[0]?.length === 14 && f.color === '#e0b800');
    expect(pontos).toHaveLength(25);
    // Barras desdobradas junto do corte, sem repetir em desenhos avulsos.
    expect(corte.lista.strokes.some((s) => s.role === 'barra-desdobrada')).toBe(true);
    expect(d.desenhos.some((x) => x.tipo === 'forma')).toBe(false);
    const barrasCorte = corte.lista.strokes.filter((s) => (s.role === 'barra' || s.role === 'barra-negativa') && s.pts.length >= 2);
    // Sem piso, laje nem viga não há segundo apoio: todas as barras têm o mesmo caminho, desenhado uma vez.
    expect(barrasCorte).toHaveLength(1);
  });

  it('item 5 no detalhe: armadura superior opcional aparece como barra negativa no corte e na planta', () => {
    const sem = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10)], {
      beams: [{ id: 'v1', x: 4, y0: -0.4, y1: 1.6, width: 0.2 }],
    });
    expect(des(sem, 'corte-A').lista.strokes.some((s) => s.role === 'barra-negativa')).toBe(false);
    const com = projeto([runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10)], {
      stair: { armaduraApoioSuperior: { chegada: { bitolaMm: 10, espacamentoCm: 20, avancoLanceM: 1.2, entraLajeM: 0.5 } } },
      beams: [{ id: 'v1', x: 4, y0: -0.4, y1: 1.6, width: 0.2 }],
    });
    expect(des(com, 'corte-A').lista.strokes.some((s) => s.role === 'barra-negativa')).toBe(true);
    // A negativa tem planta própria; a da armação de baixo não muda.
    expect(des(com, 'planta').lista.strokes.some((s) => s.role === 'barra-negativa')).toBe(false);
    expect(des(com, 'planta-negativa').lista.strokes.some((s) => s.role === 'barra-negativa')).toBe(true);
    expect(detalharEscada(sem, 'st', PT).desenhos.some((d) => d.id === 'planta-negativa')).toBe(false);
  });

  it('item 9: escada em L e em U têm um corte por lance (A-A e B-B), cada um com seus degraus e barras', () => {
    const emL = projeto([
      runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10),
      patamarRet('p1', 4, 0, 5.2, 1.2),
      runReto('r2', { x: 4, y: 1.2 }, { x: 0, y: 1 }, 1.2, 2.8, 6),
    ]);
    const dl = detalharEscada(emL, 'st', PT);
    const cortesL = dl.desenhos.filter((x) => x.tipo === 'corte');
    expect(cortesL.map((x) => x.id)).toEqual(['corte-A', 'corte-B']);
    expect(cortesL[0]!.titulo).toContain('A-A');
    expect(cortesL[1]!.titulo).toContain('B-B');
    // Um dente por piso: 10 espelhos no primeiro lance e 6 no segundo (o último espelho sobe para o piso de chegada).
    expect(cortesL.map((c) => c.lista.fills.filter((f) => f.polygons[0]?.[0]?.length === 3 && f.color === '#a8a8a8').length)).toEqual([9, 5]);
    for (const c of cortesL) {
      expect(c.lista.strokes.some((s) => s.role === 'barra')).toBe(true);
    }
    const planta = dl.desenhos.find((x) => x.id === 'planta')!;
    expect(planta.lista.labels.some((l) => l.text === 'A')).toBe(true);
    expect(planta.lista.labels.some((l) => l.text === 'B')).toBe(true);

    const emU = projeto([
      runReto('r1', { x: 0, y: 0 }, { x: 1, y: 0 }, 1.2, 4, 10),
      patamarRet('p1', 4, 0, 5.2, 3.6),
      runReto('r2', { x: 4, y: 2.4 }, { x: -1, y: 0 }, 1.2, 4, 10),
    ]);
    const du = detalharEscada(emU, 'st', PT);
    const cortesU = du.desenhos.filter((x) => x.tipo === 'corte');
    expect(cortesU.map((x) => x.id)).toEqual(['corte-A', 'corte-B']);
    expect(cortesU[0]!.titulo).toContain('A-A');
    expect(cortesU[1]!.titulo).toContain('B-B');
    for (const c of cortesU) {
      expect(c.lista.fills.filter((f) => f.polygons[0]?.[0]?.length === 3 && f.color === '#a8a8a8').length).toBe(9);
      expect(c.lista.strokes.some((s) => s.role === 'barra')).toBe(true);
    }
  });
});
