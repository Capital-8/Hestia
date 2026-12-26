import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  makeLevel,
  makeSlab,
  migrateProject,
  posicoesComBarrasDoElemento,
  type ArmaduraDef,
  type Element,
  type Project,
  type Slab,
} from '@hestia/model';
import { detalharLaje } from './laje.ts';
import { comLajesInteiras } from './lajesInteirasTeste.ts';
import { tx } from './textos.ts';
import { larguraTextoMm } from './estilo.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const dividida = migrateProject(bruto) as Project;
const vitrine = comLajesInteiras(dividida);

interface P2 { x: number; y: number }
interface Caixa { x0: number; y0: number; x1: number; y1: number }

const marcaDe = (e: unknown): string => String((e as { marca?: string; mark?: string }).marca ?? (e as { mark?: string }).mark ?? '');
const lajeMarca = (m: string): Slab => Object.values(vitrine.elements).filter((e): e is Slab => e === (e as Element) && (e as { kind?: string }).kind === 'slab').find((s) => marcaDe(s) === m)!;
const detalharMarca = (m: string): DesenhoDetalhe[] => detalharLaje(vitrine, lajeMarca(m).id, PT).desenhos;
const corteDe = (m: string, id: string): DesenhoDetalhe => detalharMarca(m).find((d) => d.id === id)!;
const chamadas = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text).filter((t) => /^N\d+ ø/.test(t));

const segmentoHorizontal = (s: DesenhoDetalhe['lista']['strokes'][number]): boolean =>
  s.pts.length === 2 && Math.abs(s.pts[0]!.y - s.pts[1]!.y) < 1e-6;

const distanciaPontoSegmento = (p: P2, a: P2, b: P2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
};

const cruzaPropriamente = (a: P2, b: P2, c: P2, d: P2): boolean => {
  const orient = (p: P2, q: P2, r: P2): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  const eps = 1e-9;
  return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) && ((o3 > eps && o4 < -eps) || (o4 > eps && o3 < -eps));
};

const dentroDoAnel = (q: P2, anel: readonly P2[]): boolean => {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y || 1e-12) + a.x) dentro = !dentro;
  }
  return dentro;
};

const caixaDoLabel = (d: DesenhoDetalhe, l: DesenhoDetalhe['lista']['labels'][number]): Caixa => {
  const fontMm = l.papel?.fontMm ?? 2.5;
  const escala = l.papel?.escala ?? d.escala ?? 50;
  const k = escala / 1000;
  const lw = larguraTextoMm(l.text, fontMm) * k;
  const lh = fontMm * 0.8 * k * Math.max(1, l.text.split('\n').length);
  if (Math.abs((l.rotation ?? 0) - 90) < 1e-6) return { x0: l.at.x - lh / 2, x1: l.at.x + lh / 2, y0: l.at.y - lw / 2, y1: l.at.y + lw / 2 };
  const x0 = l.center ? l.at.x - lw / 2 : l.at.x;
  return { x0, x1: x0 + lw, y0: l.at.y, y1: l.at.y + lh };
};

const cruzaCaixa = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

const segmentoCruzaCaixa = (a: P2, b: P2, c: Caixa): boolean => {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - c.x0], [dx, c.x1 - a.x], [-dy, a.y - c.y0], [dy, c.y1 - a.y]] as const) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
};

/** Barra encostada na origem do líder (camadas a 1 cm, mais o arredondamento da conta). */
const ENCOSTADA_M = 0.01 + 1e-6;

function conferirChamadasDoCorte(marca: string, desenhos: DesenhoDetalhe[]): void {
  for (const id of ['corte-A', 'corte-B']) {
    const c = desenhos.find((d) => d.id === id)!;
    const leaders = c.lista.strokes.filter((s) => s.role === 'lider');
    const calls = chamadas(c);
    expect(leaders.length, `${marca} ${id}`).toBe(calls.length);
    const inicios = leaders.map((s) => `${s.pts[0]!.x.toFixed(5)}|${s.pts[0]!.y.toFixed(5)}`);
    expect(new Set(inicios).size, `${marca} ${id}`).toBe(leaders.length);
    const barras = c.lista.strokes.filter((s) => (s.role === 'barra' || s.role === 'barra-negativa') && s.pts.length >= 2);
    const pontos = c.lista.fills
      .filter((f) => (f.color === '#e0b800' || f.color === '#0f8f8a') && f.polygons[0]?.[0]?.length === 14)
      .map((f) => {
        const pts = f.polygons[0]![0]!;
        return { x: pts.reduce((s, q) => s + q.x, 0) / pts.length, y: pts.reduce((s, q) => s + q.y, 0) / pts.length };
      });
    for (const l of leaders) {
      const a = l.pts[0]!;
      const b = l.pts[l.pts.length - 1]!;
      const comprimento = Math.hypot(b.x - a.x, b.y - a.y);
      expect(comprimento, `${marca} ${id}`).toBeLessThan(0.6);
      expect(comprimento).toBeGreaterThan(0);
      const naBarra = barras.some((bar) => {
        for (let i = 0; i + 1 < bar.pts.length; i++) if (distanciaPontoSegmento(a, bar.pts[i]!, bar.pts[i + 1]!) < 0.002) return true;
        return false;
      });
      const noPonto = pontos.some((q) => Math.hypot(q.x - a.x, q.y - a.y) < 0.002);
      expect(naBarra || noPonto, `${marca} ${id} âncora ${a.x.toFixed(3)},${a.y.toFixed(3)}`).toBe(true);
      for (const bar of barras) {
        for (let i = 0; i + 1 < bar.pts.length; i++) {
          const p0 = bar.pts[i]!;
          const p1 = bar.pts[i + 1]!;
          if (cruzaPropriamente(a, b, p0, p1) && distanciaPontoSegmento(a, p0, p1) > ENCOSTADA_M && distanciaPontoSegmento(b, p0, p1) > 0.01) {
            throw new Error(`${marca} ${id}: líder cruza barra em (${a.x.toFixed(3)},${a.y.toFixed(3)})`);
          }
        }
      }
    }
  }
}

describe('corte 031: longos com ruptura, emenda, chamadas e espessura', () => {
  it('LJ1 em 1:10 quebra em trechos com ruptura, mantém apoios, pontas e a cota real 1720; LJ5 B curto fica inteiro', () => {
    const a = corteDe('LJ1', 'corte-A');
    const rupturas = a.lista.strokes.filter((s) => s.role === 'contorno-concreto' && !s.closed && s.pts.length === 6);
    expect(rupturas.length).toBeGreaterThan(0);
    const textos = a.lista.labels.map((l) => l.text);
    expect(textos).toContain('1720');
    for (const apoio of ['V17', 'V21', 'V18', 'V12']) expect(textos).toContain(apoio);
    // Cobrimento na borda: a barra Y que corria a 3 mm do degrau do contorno (x = 10,8) passou para x = 10,772 e é
    // contínua; a posição curta de 994 cm deixa de existir (2 chamadas a menos, numeração seguinte desce 1).
    expect(chamadas(a)).toHaveLength(8);
    const barras = a.lista.strokes.filter((s) => (s.role === 'barra' || s.role === 'barra-negativa') && segmentoHorizontal(s));
    const xs = barras.flatMap((s) => s.pts.map((q) => q.x));
    const larguraMm = ((Math.max(...xs) - Math.min(...xs)) * 1000) / a.escala;
    expect(larguraMm).toBeLessThanOrEqual(640 + 1e-6);
    expect(Math.min(...xs)).toBeLessThan(0.04);
    expect(Math.max(...xs)).toBeGreaterThan(6.3);

    const b = corteDe('LJ5', 'corte-B');
    expect(b.lista.strokes.filter((s) => s.role === 'contorno-concreto' && !s.closed && s.pts.length === 6)).toHaveLength(0);
    const textosB = b.lista.labels.map((l) => l.text);
    expect(textosB).toContain('590');
    const xsB = b.lista.strokes
      .filter((s) => (s.role === 'barra' || s.role === 'barra-negativa') && segmentoHorizontal(s))
      .flatMap((s) => s.pts.map((q) => q.x));
    expect(Math.max(...xsB) - Math.min(...xsB)).toBeGreaterThan(5.8);
    expect(Math.max(...xsB) - Math.min(...xsB)).toBeLessThan(5.9);
  });

  it('LJ1 corte A: a barra inferior tem as duas peças emendadas com traspasse e cobre até a ponta (não para em 873)', () => {
    const c = corteDe('LJ1', 'corte-A');
    const horizontais = c.lista.strokes.filter((s) => (s.role === 'barra' || s.role === 'barra-negativa') && segmentoHorizontal(s));
    const yMin = Math.min(...horizontais.map((s) => s.pts[0]!.y));
    const inferiores = horizontais.filter((s) => Math.abs(s.pts[0]!.y - yMin) < 1e-6);
    expect(inferiores).toHaveLength(6); // duas peças de 873/876 cm, cada uma cortada em 3 trechos pelo desenho quebrado
    const intervalos = inferiores
      .map((s) => ({ a: Math.min(s.pts[0]!.x, s.pts[1]!.x), b: Math.max(s.pts[0]!.x, s.pts[1]!.x) }))
      .sort((p, q) => p.a - q.a);
    expect(Math.min(...intervalos.map((i) => i.a))).toBeLessThan(0.04);
    expect(Math.max(...intervalos.map((i) => i.b))).toBeGreaterThan(6.3);
    const sobreposicoes: number[] = [];
    for (let i = 0; i < intervalos.length; i++) {
      for (let j = i + 1; j < intervalos.length; j++) {
        const s = Math.min(intervalos[i]!.b, intervalos[j]!.b) - Math.max(intervalos[i]!.a, intervalos[j]!.a);
        if (s > 1e-4) sobreposicoes.push(s);
      }
    }
    expect(sobreposicoes).toHaveLength(1);
    expect(sobreposicoes[0]).toBeCloseTo(0.32, 2); // 40 Ø de 8 mm
  });

  it('chamadas do corte ficam perto da própria barra, sem cruzar outra barra, e cada uma sai de ponto distinto', () => {
    for (const marca of ['LJ1', 'LJ2', 'LJ3', 'LJ4', 'LJ5']) conferirChamadasDoCorte(marca, detalharMarca(marca));
  });

  it('o mesmo nos cortes opcionais de todos os painéis das lajes divididas', () => {
    const paineis = Object.values(dividida.elements).filter((e): e is Slab => (e as { kind?: string }).kind === 'slab' && !!(e as Slab).marca);
    expect(paineis.length).toBeGreaterThan(20);
    const erros: string[] = [];
    for (const laje of paineis) {
      try {
        conferirChamadasDoCorte(laje.marca!, detalharLaje(dividida, laje.id, PT).desenhos);
      } catch (e) {
        erros.push(`${laje.marca}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    expect(erros).toEqual([]);
  }, 120_000);

  it('espessura 13,5 fica igual em planta e corte, sem arredondar o valor guardado do modelo', () => {
    const p = createEmptyProject('Laje 13,5');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    const armadura: ArmaduraDef[] = [
      { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 15 },
      { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
    ];
    p.slabTypes.ls_mac12 = {
      ...p.slabTypes.ls_mac12!,
      estrutural: true,
      layers: [{ ...p.slabTypes.ls_mac12!.layers[0]!, thickness: 0.135 }],
      armadura,
    };
    p.elements.l13 = {
      ...makeSlab({ id: 'l13', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], marca: 'L13' }),
      order: 1,
    } as Element;
    const d = detalharLaje(p, 'l13', PT);
    const textosPlanta = d.desenhos.filter((x) => /^planta-(positiva|negativa)-/.test(x.id)).flatMap((x) => x.lista.labels.map((l) => l.text));
    expect(textosPlanta).toContain('h=13,5');
    const textosCortes = d.desenhos.filter((x) => x.id.startsWith('corte-')).flatMap((x) => x.lista.labels.map((l) => l.text));
    expect(textosCortes).toContain('13,5');
    expect(textosCortes).not.toContain('14');
    // A vitrine também mantém os valores com uma casa decimal.
    expect(detalharMarca('LJ2').filter((x) => x.id === 'planta-positiva-x')[0]!.lista.labels.map((l) => l.text)).toContain('h=13,5');
    expect(corteDe('LJ2', 'corte-A').lista.labels.map((l) => l.text)).toContain('13,5');
    expect(detalharMarca('LJ1').filter((x) => x.id === 'planta-positiva-x')[0]!.lista.labels.map((l) => l.text)).toContain('h=14,5');
    expect(corteDe('LJ1', 'corte-A').lista.labels.map((l) => l.text)).toContain('14,5');
  });
});

describe('corte 031: laje de dois trechos de armação chama só as barras do trecho cortado', () => {
  it('L em dois trechos: corte A chama N1/N2/N4 e nunca N3 do outro trecho, com líderes em pontos distintos', () => {
    const p = createEmptyProject('Laje em L');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    p.slabTypes.ls_mac12 = {
      ...p.slabTypes.ls_mac12!,
      estrutural: true,
      armadura: [
        { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 },
        { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
      ],
    };
    p.elements.lL = {
      ...makeSlab({
        id: 'lL',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 8 }, { x: 0, y: 8 }],
        marca: 'LL',
      }),
      order: 1,
    } as Element;
    const d = detalharLaje(p, 'lL', PT);
    const a = d.desenhos.find((x) => x.id === 'corte-A')!;
    expect(chamadas(a).slice().sort()).toEqual([
      'N1 ø6,3 c/20 (inf. Y)',
      'N2 ø6,3 c/20 (inf. Y)',
      'N4 ø8,0 c/20 (inf. X)',
    ]);
    expect(chamadas(a).some((t) => t.startsWith('N3 '))).toBe(false);
    const leaders = a.lista.strokes.filter((s) => s.role === 'lider');
    expect(leaders).toHaveLength(3);
    const starts = leaders.map((s) => `${s.pts[0]!.x.toFixed(4)}|${s.pts[0]!.y.toFixed(4)}`);
    expect(new Set(starts).size).toBe(3);

    // A LJ1 corte B (linha no trecho esquerdo do vão) não chama as posições do trecho direito (N3/N9).
    const lj1b = corteDe('LJ1', 'corte-B');
    // A numeração vale para o pavimento inteiro: a sacada ocupa o N8, e as malhas de ø8 passam a N10..N12.
    expect(chamadas(lj1b).slice().sort()).toEqual([
      'N10 ø8,0 c/15 (inf. X)',
      'N11 ø8,0 c/15 (inf. X)',
      'N12 ø8,0 c/15 (inf. X)',
      'N4 ø6,3 c/20 (inf. Y)',
      'N4 ø6,3 c/20 (sup. X)',
      'N4 ø6,3 c/20 (sup. Y)',
      'N5 ø6,3 c/20 (sup. X)',
      'N6 ø6,3 c/20 (sup. X)',
    ]);
    expect(chamadas(lj1b).some((t) => t.startsWith('N3 ') || t.startsWith('N9 '))).toBe(false);
  });
});

describe('corte 031: planta com vão da escada, círculo dentro do pano real e chamada comprida sem encostar', () => {
  it('LJ1: círculo dentro do contorno real (fora dos recortes e furos), vão da escada desenhado e identificado', () => {
    const slab = lajeMarca('LJ1');
    const minX = Math.min(...slab.boundary.map((q) => q.x));
    const minY = Math.min(...slab.boundary.map((q) => q.y));
    const contorno = slab.boundary.map((q) => ({ x: q.x - minX, y: q.y - minY }));
    const furos = (slab.holes ?? []).map((h) => h.map((q) => ({ x: q.x - minX, y: q.y - minY })));
    const d = detalharLaje(vitrine, slab.id, PT);
    for (const plant of d.desenhos.filter((x) => /^planta-(positiva|negativa)-/.test(x.id))) {
      const circulos = plant.lista.fills.filter((f) => f.color === '#ffffff' && (f.polygons[0]?.[0]?.length ?? 0) >= 20);
      expect(circulos.length, plant.id).toBe(1);
      const pts = circulos[0]!.polygons[0]![0]!;
      for (const q of pts) {
        expect(dentroDoAnel(q, contorno), `${plant.id} círculo fora do contorno em ${q.x},${q.y}`).toBe(true);
        expect(furos.some((h) => dentroDoAnel(q, h)), `${plant.id} círculo dentro do furo`).toBe(false);
      }
    }
    const pl = d.desenhos.find((x) => x.id === 'planta-positiva-x')!;
    const rotulos = pl.lista.labels.map((l) => l.text);
    expect(rotulos).toContain('VÃO ESC-01');
    const contornoFuro = pl.lista.strokes.filter((s) => s.role === 'contorno-concreto' && s.closed && s.pts.length === 4);
    const bboxFuro = {
      x0: Math.min(...furos[0]!.map((q) => q.x)),
      x1: Math.max(...furos[0]!.map((q) => q.x)),
      y0: Math.min(...furos[0]!.map((q) => q.y)),
      y1: Math.max(...furos[0]!.map((q) => q.y)),
    };
    expect(contornoFuro.some((s) => {
      const xs = s.pts.map((q) => q.x);
      const ys = s.pts.map((q) => q.y);
      return Math.abs(Math.min(...xs) - bboxFuro.x0) < 1e-6 && Math.abs(Math.max(...xs) - bboxFuro.x1) < 1e-6 &&
        Math.abs(Math.min(...ys) - bboxFuro.y0) < 1e-6 && Math.abs(Math.max(...ys) - bboxFuro.y1) < 1e-6;
    })).toBe(true);

    // A barra 35 N9 C=654 começa depois do furo da escada (o vão explica o recuo, não é barra curta).
    const pos10 = posicoesComBarrasDoElemento(vitrine, slab.id).find((p) => p.posicao.numero === 9)!;
    expect(pos10.posicao.quantidadeTotal).toBe(35);
    expect(pos10.posicao.comprimentoUnitarioCm).toBe(654);
    const inicioN10 = Math.min(...pos10.barra!.pontos.map((q) => q[0]));
    expect(inicioN10).toBeCloseTo(12.03, 2);
    expect(Math.max(...slab.holes![0]!.map((q) => q.x))).toBeCloseTo(12, 6);

    // A planta geral também desenha o furo e põe a marca dentro do pano.
    const geral = d.desenhos.find((x) => x.id === 'planta-geral');
    if (geral) {
      expect(geral.lista.labels.map((l) => l.text)).toContain('VÃO ESC-01');
      const marca = geral.lista.labels.find((l) => l.text === 'LJ1')!;
      expect(dentroDoAnel({ x: marca.at.x, y: marca.at.y }, contorno)).toBe(true);
      expect(furos.some((h) => dentroDoAnel({ x: marca.at.x, y: marca.at.y }, h))).toBe(false);
    }
  });

  it('o texto do vão existe nos 7 idiomas', () => {
    expect(tx('pt', 'vao')).toBe('VÃO');
    expect(tx('en', 'vao')).toBe('OPENING');
    expect(tx('es', 'vao')).toBe('HUECO');
    expect(tx('de', 'vao')).toBe('AUSSPARUNG');
    expect(tx('fr', 'vao')).toBe('TRÉMIE');
    expect(tx('it', 'vao')).toBe('VANO');
    expect(tx('pl', 'vao')).toBe('OTWÓR');
  });

  it('LJ5: comprimento 653 e chamada 80 N3 não se encostam e nenhum rótulo se sobrepõe', () => {
    for (const plant of detalharMarca('LJ5').filter((x) => /^planta-(positiva|negativa)-/.test(x.id))) {
      const labels = plant.lista.labels;
      if (plant.id === 'planta-positiva-x') {
        const call = labels.find((l) => l.text.includes('80 N3') && l.text.includes('C=653'));
        expect(call, plant.id).toBeDefined();
        expect(labels.find((l) => l.text === '653'), plant.id).toBeDefined();
      }
      const boxes = labels.map((l) => ({ l, box: caixaDoLabel(plant, l) }));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(cruzaCaixa(boxes[i]!.box, boxes[j]!.box), `${plant.id} ${boxes[i]!.l.text} × ${boxes[j]!.l.text}`).toBe(false);
        }
      }
      for (const call of boxes.filter((b) => /^N\d+ ø/.test(b.l.text))) {
        for (const s of plant.lista.strokes.filter((x) => (x.role === 'barra' || x.role === 'barra-negativa') && x.pts.length >= 2)) {
          for (let i = 0; i + 1 < s.pts.length; i++) {
            expect(segmentoCruzaCaixa(s.pts[i]!, s.pts[i + 1]!, call.box), `${plant.id} chamada cruza barra`).toBe(false);
          }
        }
      }
    }
  });
});
