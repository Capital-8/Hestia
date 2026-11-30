import { DEFAULT_DIMENSION_STYLE, leaderStyleOf, angularDimensionData, angularDimensionGeometry, type Dimension, type DimensionStyle } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { describe, expect, it } from 'vitest';
import { MASCARA_MM, boxCorners, dimensionLaneOffsetMm, drawDimension, layoutDimensions, type DimItem, type DimLook } from './dimDraw.ts';
import { annotationHighlightOps } from './notes.ts';
import { ProjectStore, createEmptyProject } from '@hestia/model';

const SCALE = 100;
const LOOK: DimLook = { color: '#000', fina: { widthPx: 1 }, marcador: { widthPx: 2 } };
const item = (id: string, x0: number, x1: number, offset = 0.6, text = `${(x1 - x0).toFixed(2).replace('.', ',')} m`): DimItem => ({
  d: { id, a: { x: x0, y: 0 }, b: { x: x1, y: 0 }, offset },
  a: { x: x0, y: 0 }, b: { x: x1, y: 0 }, text,
});

/** Sobreposição de dois retângulos orientados (SAT simples, para o teste). */
function sobrepoe(p: ReturnType<typeof boxCorners>, q: ReturnType<typeof boxCorners>): boolean {
  for (const poly of [p, q]) {
    for (let i = 0; i < 2; i++) {
      const ex = poly[i + 1]!.x - poly[i]!.x; const ey = poly[i + 1]!.y - poly[i]!.y;
      const ax = -ey; const ay = ex;
      const pr = (pts: typeof p) => pts.map((v) => v.x * ax + v.y * ay);
      const a = pr(p); const b = pr(q);
      if (Math.max(...a) <= Math.min(...b) || Math.max(...b) <= Math.min(...a)) return false;
    }
  }
  return true;
}

describe('cotas: estilo CAD', () => {
  it('slash: dois ticks a 45° e a linha ultrapassa os ticks; extensões com folga e ultrapassagem do estilo', () => {
    const [l] = layoutDimensions([item('a', 0, 4)], { scale: SCALE });
    const ops = drawDimension(l!, SCALE, LOOK);
    const ticks = ops.strokes.filter((s) => s.widthPx === 2);
    expect(ticks).toHaveLength(2);
    const t = ticks[0]!.pts;
    expect(Math.abs(Math.abs(t[1]!.x - t[0]!.x) - Math.abs(t[1]!.y - t[0]!.y))).toBeLessThan(1e-9);
    const linha = ops.strokes.find((s) => s.pts.length === 2 && s.pts[0]!.y === 0.6 && s.pts[1]!.y === 0.6)!;
    expect(linha.pts[0]!.x).toBeLessThan(0);
    expect(linha.pts[1]!.x).toBeGreaterThan(4);
    // Extensão: começa a 1,5 mm de papel (0,15 m) do ponto e passa 2 mm (0,2 m) da linha de cota.
    const ext = ops.strokes.find((s) => s.pts[0]!.x === 0 && s.pts[0]!.y > 0 && s.pts[1]!.y > 0.6)!;
    expect(ext.pts[0]!.y).toBeCloseTo(0.15, 9);
    expect(ext.pts[1]!.y).toBeCloseTo(0.8, 9);
  });

  it('arrow-filled preenche o triângulo; dot preenche o círculo; arrow-open usa quatro traços', () => {
    const com = (tick: DimensionStyle['tick']) => drawDimension(layoutDimensions([item('a', 0, 4)], { scale: SCALE, style: { ...DEFAULT_DIMENSION_STYLE, tick } })[0]!, SCALE, LOOK);
    expect(com('arrow-filled').fills).toHaveLength(2);
    expect(com('dot').fills).toHaveLength(2);
    expect(com('arrow-open').fills).toHaveLength(0);
    expect(com('arrow-open').strokes.filter((s) => s.widthPx === 2)).toHaveLength(4);
  });

  it("textPlacement 'centered' interrompe a linha em volta do texto", () => {
    const st = { ...DEFAULT_DIMENSION_STYLE, textPlacement: 'centered' as const };
    const [l] = layoutDimensions([item('a', 0, 4)], { scale: SCALE, style: st });
    const ops = drawDimension(l!, SCALE, LOOK);
    expect(l!.textAt).toEqual({ x: 2, y: 0.6 });
    expect(ops.strokes.filter((s) => s.pts.length === 2 && s.pts[0]!.y === 0.6 && s.pts[1]!.y === 0.6)).toHaveLength(2);
  });

  it('o estilo vale: fonte no rótulo e altura do texto', () => {
    const [l] = layoutDimensions([item('a', 0, 4)], { scale: SCALE, style: { ...DEFAULT_DIMENSION_STYLE, font: 'Courier', textHeight: 3 } });
    const lab = drawDimension(l!, SCALE, LOOK).labels[0]!;
    expect(lab.fontFamily).toBe('Courier');
    expect(lab.papel?.fontMm).toBe(3);
  });
});

describe('cotas: família de cotas', () => {
  const comFamilia = (style: DimensionStyle): DimItem => ({ ...item('a', 0, 4), style });

  it('o estilo da família vence o global e a fonte/altura chegam ao rótulo', () => {
    const [l] = layoutDimensions([comFamilia({ ...DEFAULT_DIMENSION_STYLE, font: 'Courier', textHeight: 4 })], { scale: SCALE, style: { ...DEFAULT_DIMENSION_STYLE, textHeight: 2.5 } });
    expect(l!.textMm).toBe(4);
    expect(l!.style.font).toBe('Courier');
    const lab = drawDimension(l!, SCALE, LOOK).labels[0]!;
    expect(lab.fontFamily).toBe('Courier');
    expect(lab.papel?.fontMm).toBe(4);
  });

  it('campos da cota ainda sobrepõem a família (textHeight da cota vence)', () => {
    const d = { ...item('a', 0, 4).d, textHeight: 6 };
    const [l] = layoutDimensions([{ d, a: d.a, b: d.b, text: '4,00 m', style: { ...DEFAULT_DIMENSION_STYLE, textHeight: 4 } }], { scale: SCALE });
    expect(l!.textMm).toBe(6);
  });

  it("readConvention 'horizontal' mantém o valor na horizontal em cota vertical", () => {
    const vertical: DimItem = { d: { id: 'v', a: { x: 0, y: 0 }, b: { x: 0, y: 4 }, offset: 0.6 }, a: { x: 0, y: 0 }, b: { x: 0, y: 4 }, text: '4,00 m' };
    expect(layoutDimensions([vertical], { scale: SCALE })[0]!.rotation).toBe(90);
    const horizontal = { ...vertical, style: { ...DEFAULT_DIMENSION_STYLE, readConvention: 'horizontal' as const } };
    const l = layoutDimensions([horizontal], { scale: SCALE })[0]!;
    expect(l.rotation).toBe(0);
    // Com texto horizontal, o "acima da linha" é o eixo y: o valor fica sobre o meio do trecho, e não girado ao lado dele.
    expect(l.textAt.y).toBeCloseTo(2.275, 6);
    expect(l.textAt.x).toBeCloseTo(-0.6, 6);
  });

  it("textFit 'inside' nunca afasta o valor; 'outside' sempre afasta, mesmo cabendo", () => {
    const curto = { ...item('a', 0, 0.2), style: { ...DEFAULT_DIMENSION_STYLE, textFit: 'inside' as const } };
    expect(layoutDimensions([curto], { scale: SCALE })[0]!.moved).toBe(false);
    const fora = { ...comFamilia({ ...DEFAULT_DIMENSION_STYLE, textFit: 'outside' }), d: { id: 'a', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, offset: 0.6 } };
    const l = layoutDimensions([fora], { scale: SCALE })[0]!;
    expect(l.moved).toBe(true);
    expect(l.leader).toBeDefined();
  });

  it('stackSpacing define o passo das pistas de texto empilhadas', () => {
    expect(dimensionLaneOffsetMm(0, 2.5, 7)).toBeCloseTo(4, 9);
    expect(dimensionLaneOffsetMm(1, 2.5, 7)).toBeCloseTo(4 + 7, 9);
    expect(dimensionLaneOffsetMm(2, 2.5, 7)).toBeCloseTo(4 + 14, 9);
    // Muito pequeno: o mínimo de 1,4 altura de texto evita rótulos encostados.
    expect(dimensionLaneOffsetMm(1, 2.5, 0.5)).toBeCloseTo(4 + 3.5, 9);
  });
});

describe('cotas: não cabe e anti-sobreposição', () => {
  it('trecho curto isolado: o texto sai logo fora, junto à linha de chamada, sem linha de chamada', () => {
    const [l] = layoutDimensions([item('a', 0, 0.2)], { scale: SCALE });
    expect(l!.fits).toBe(false);
    expect(l!.moved).toBe(true);
    expect(l!.placement).toBe('beside');
    expect(l!.leader).toBeUndefined();
    // Fora do trecho [0; 0,2] e do mesmo lado do texto padrão (acima da linha, y = 0,6).
    expect(l!.box.c.x < 0 - l!.box.hw || l!.box.c.x > 0.2 + l!.box.hw).toBe(true);
    expect(l!.textAt.y).toBeGreaterThan(0.6);
    expect(drawDimension(l!, SCALE, LOOK).labels[0]!.rotation).toBe(0);
  });

  it('parede de 0,18 entre dois vãos: o texto vai ao lado da chamada, sem cruzar nenhuma linha vizinha', () => {
    const itens = [item('a', 0, 3), item('p', 3, 3.18), item('b', 3.18, 5.68)];
    const ls = layoutDimensions(itens, { scale: SCALE });
    const p = ls.find((x) => x.item.d.id === 'p')!;
    expect(p.placement).toBe('beside');
    expect(p.leader).toBeUndefined();
    for (const o of ls.filter((x) => x !== p)) {
      expect(sobrepoe(boxCorners(p.box), boxCorners(o.box))).toBe(false);
      for (const seg of [o.g!.line, ...o.g!.extensions]) {
        const xs = [seg[0]!.x, seg[1]!.x];
        const cruza = Math.min(...xs) === Math.max(...xs) && xs[0]! > p.box.c.x - p.box.hw && xs[0]! < p.box.c.x + p.box.hw && Math.max(seg[0]!.y, seg[1]!.y) > p.box.c.y - p.box.hh && Math.min(seg[0]!.y, seg[1]!.y) < p.box.c.y + p.box.hh;
        expect(cruza).toBe(false);
      }
    }
  });

  it('trechos curtos consecutivos alternam acima e abaixo da linha de cota', () => {
    const itens = [item('a', 0, 6), item('p1', 6, 6.18), item('p2', 6.18, 6.36), item('b', 6.36, 12.36)];
    const ls = layoutDimensions(itens, { scale: SCALE });
    const p1 = ls.find((x) => x.item.d.id === 'p1')!;
    const p2 = ls.find((x) => x.item.d.id === 'p2')!;
    expect(p1.placement).toBe('beside');
    expect(p2.placement).toBe('beside');
    expect(Math.sign(p1.textAt.y - 0.6)).toBe(-Math.sign(p2.textAt.y - 0.6));
    expect(sobrepoe(boxCorners(p1.box), boxCorners(p2.box))).toBe(false);
  });

  it('a linha de chamada é o último recurso: só quando nenhuma posição ao lado está livre', () => {
    // Cadeia densa de trechos de 0,1 m entre dois vãos: não há como todos ficarem ao lado.
    const densos = Array.from({ length: 8 }, (_, i) => item(`d${i}`, 3 + i * 0.1, 3.1 + i * 0.1));
    const ls = layoutDimensions([item('a', 0, 3), ...densos, item('b', 3.8, 6.8)], { scale: SCALE });
    const modos = new Set(ls.filter((x) => x.item.d.id.startsWith('d')).map((x) => x.placement));
    expect(modos.has('beside')).toBe(true);
    expect(modos.has('leader')).toBe(true);
    for (const l of ls.filter((x) => x.placement === 'beside')) expect(l.leader).toBeUndefined();
    for (const l of ls.filter((x) => x.placement === 'leader')) expect(l.leader).toBeDefined();
    for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) expect(sobrepoe(boxCorners(ls[i]!.box), boxCorners(ls[j]!.box))).toBe(false);
  });

  it('cadeia de trechos curtos: nenhum par de textos se sobrepõe, e é determinístico', () => {
    const itens = [0, 0.15, 0.3, 0.45, 0.6, 0.75].map((x, i) => item(`c${i}`, x, x + 0.15));
    const a = layoutDimensions(itens, { scale: SCALE });
    const b = layoutDimensions([...itens].reverse(), { scale: SCALE });
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
      expect(sobrepoe(boxCorners(a[i]!.box), boxCorners(a[j]!.box))).toBe(false);
    }
    const pos = (ls: ReturnType<typeof layoutDimensions>) => Object.fromEntries(ls.map((l) => [l.item.d.id, l.textAt]));
    expect(pos(b)).toEqual(pos(a));
    expect(a.some((l) => l.moved)).toBe(true);
  });

  it('sem leaderWhenNoFit o texto fica no lugar padrão', () => {
    const [l] = layoutDimensions([item('a', 0, 0.2)], { scale: SCALE, style: { ...DEFAULT_DIMENSION_STYLE, leaderWhenNoFit: false } });
    expect(l!.moved).toBe(false);
    expect(l!.leader).toBeUndefined();
  });
});

describe('cotas: estilo da linha de chamada', () => {
  const fora = (extra: Partial<DimensionStyle> = {}): DimItem => ({ ...item('a', 0, 4), style: { ...DEFAULT_DIMENSION_STYLE, textFit: 'outside', ...extra } });
  const FINA = { widthPx: 2, papel: { mm: 0.25, escala: SCALE } };
  const LOOK2: DimLook = { color: '#000', fina: FINA, marcador: { widthPx: 3 } };

  it('a chamada é mais fina que a linha de cota, com ponto na origem (meio do trecho) e trecho reto até o texto', () => {
    const [l] = layoutDimensions([fora()], { scale: SCALE });
    expect(l!.placement).toBe('leader');
    const caminho = l!.leaderPath!;
    expect(caminho[0]).toEqual({ x: 2, y: 0.6 });
    // Último trecho: na direção do texto (horizontal), com o comprimento de `leaderLanding` (3 mm = 0,3 m) mais a folga da borda.
    const [pen, fim] = [caminho[caminho.length - 2]!, caminho[caminho.length - 1]!];
    expect(pen.y).toBeCloseTo(fim.y, 9);
    expect(Math.abs(pen.x - fim.x)).toBeCloseTo(0.3, 6);
    const ops = drawDimension(l!, SCALE, LOOK2);
    const linhaCota = ops.strokes.find((x) => x.pts.length === 2 && x.pts[0]!.y === 0.6 && x.pts[1]!.y === 0.6 && x.pts[0]!.x < 0)!;
    const chamada = ops.strokes.find((x) => x.pts.length === caminho.length && x.pts[0]!.x === 2 && x.pts[0]!.y === 0.6)!;
    expect(chamada.papel!.fator!).toBeLessThan(linhaCota.papel?.fator ?? 1);
    expect(chamada.papel!.fator).toBeCloseTo(0.5, 9);
    // Ponto cheio na origem.
    expect(ops.fills.some((f) => f.polygons[0]![0]!.every((q) => Math.hypot(q.x - 2, q.y - 0.6) < 0.1))).toBe(true);
  });

  it('o símbolo da origem e a espessura vêm do estilo (traço, seta, nenhum; peso e trecho reto)', () => {
    const nenhum = drawDimension(layoutDimensions([fora({ leaderOrigin: 'none' })], { scale: SCALE })[0]!, SCALE, LOOK2);
    const ponto = drawDimension(layoutDimensions([fora({ leaderOrigin: 'dot' })], { scale: SCALE })[0]!, SCALE, LOOK2);
    const traco = drawDimension(layoutDimensions([fora({ leaderOrigin: 'tick' })], { scale: SCALE })[0]!, SCALE, LOOK2);
    const seta = drawDimension(layoutDimensions([fora({ leaderOrigin: 'arrow' })], { scale: SCALE })[0]!, SCALE, LOOK2);
    expect(nenhum.fills).toHaveLength(0);
    expect(ponto.fills).toHaveLength(1);
    expect(seta.fills).toHaveLength(1);
    expect(traco.fills).toHaveLength(0);
    expect(traco.strokes.length).toBe(nenhum.strokes.length + 1);
    const fino = drawDimension(layoutDimensions([fora({ leaderWeight: 0.25, leaderLanding: 6 })], { scale: SCALE })[0]!, SCALE, LOOK2);
    const l = layoutDimensions([fora({ leaderWeight: 0.25, leaderLanding: 6 })], { scale: SCALE })[0]!;
    expect(fino.strokes.find((x) => x.pts.length === l.leaderPath!.length && x.pts[0]!.x === 2)!.papel!.fator).toBeCloseTo(0.25, 9);
    const c = l.leaderPath!;
    expect(Math.abs(c[c.length - 2]!.x - c[c.length - 1]!.x)).toBeCloseTo(0.6, 6);
  });

  it('estilo sem os campos novos (arquivo antigo) lê o padrão e desenha igual ao padrão explícito', () => {
    const { leaderWeight: _w, leaderLanding: _l, leaderOrigin: _o, ...antigo } = DEFAULT_DIMENSION_STYLE;
    void _w; void _l; void _o;
    expect(leaderStyleOf(antigo)).toEqual({ weight: 0.5, landingMm: 3, origin: 'dot' });
    expect(leaderStyleOf(undefined)).toEqual({ weight: 0.5, landingMm: 3, origin: 'dot' });
    const velho = drawDimension(layoutDimensions([{ ...item('a', 0, 4), style: { ...antigo, textFit: 'outside' } }], { scale: SCALE })[0]!, SCALE, LOOK2);
    const novo = drawDimension(layoutDimensions([fora()], { scale: SCALE })[0]!, SCALE, LOOK2);
    expect(velho).toEqual(novo);
  });

  it('texto puxado à mão (textAt) também sai com a chamada fina, o ponto e o trecho reto', () => {
    const it0: DimItem = { ...item('a', 0, 4), d: { id: 'a', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, offset: 0.6, textAt: { x: 3, y: 2 } } };
    const [l] = layoutDimensions([it0], { scale: SCALE });
    expect(l!.leaderPath![0]).toEqual({ x: 2, y: 0.6 });
    expect(l!.leader![1]).toEqual(l!.leaderPath![l!.leaderPath!.length - 1]);
    const ops = drawDimension(l!, SCALE, LOOK2);
    expect(ops.fills).toHaveLength(1);
  });
});

describe('cotas: cotovelo e chamada opcional', () => {
  const LOOK3: DimLook = { color: '#000', fina: { widthPx: 2, papel: { mm: 0.25, escala: SCALE } }, marcador: { widthPx: 3 } };
  const com = (extra: Partial<Dimension>): DimItem => ({ ...item('a', 0, 4), d: { id: 'a', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, offset: 0.6, textAt: { x: 3, y: 2 }, ...extra } });

  it('com cotovelo, o caminho passa por ele (índice 1) e termina no trecho reto junto ao texto', () => {
    const [l] = layoutDimensions([com({ leaderElbow: { x: 3.4, y: 1.1 } })], { scale: SCALE });
    expect(l!.leaderPath).toHaveLength(4);
    expect(l!.leaderPath![0]).toEqual({ x: 2, y: 0.6 });
    expect(l!.leaderPath![1]).toEqual({ x: 3.4, y: 1.1 });
    const c = l!.leaderPath!;
    expect(c[2]!.y).toBeCloseTo(c[3]!.y, 9);
    const ops = drawDimension(l!, SCALE, LOOK3);
    expect(ops.strokes.some((s) => s.pts.length === 4 && s.pts[1]!.x === 3.4)).toBe(true);
  });

  it('sem cotovelo (cota antiga) a chamada é reta e igual à de sempre', () => {
    const [l] = layoutDimensions([com({})], { scale: SCALE });
    expect(l!.leaderPath).toHaveLength(3);
    expect(l!.leader![0]).toEqual({ x: 2, y: 0.6 });
  });

  it('leader: false desenha o texto afastado sem linha de chamada nem símbolo de origem', () => {
    const sem = drawDimension(layoutDimensions([com({ leader: false })], { scale: SCALE })[0]!, SCALE, LOOK3);
    const comCh = drawDimension(layoutDimensions([com({})], { scale: SCALE })[0]!, SCALE, LOOK3);
    expect(layoutDimensions([com({ leader: false })], { scale: SCALE })[0]!.leaderPath).toBeUndefined();
    expect(sem.fills).toHaveLength(0);
    expect(comCh.fills).toHaveLength(1);
    expect(comCh.strokes.length).toBeGreaterThan(sem.strokes.length);
    expect(sem.labels[0]!.at).toEqual({ x: 3, y: 2 });
  });
});

describe('cotas: hover e seleção', () => {
  const store = new ProjectStore(createEmptyProject());
  const dim: Dimension = { id: 'dv', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, offset: 1 };
  store.exec({ type: 'addDimension', levelId: 'lv_0', dimension: dim });
  const anot = { dimensions: [dim], texts: [], detailLines: [], detailRegions: [], tags: [] };
  it('hover redesenha a cota inteira (linha, chamadas, ticks, texto) na cor de realce, mais grossa', () => {
    const ops = annotationHighlightOps(store.project, 'lv_0', SCALE, { select: '#f00', hoverColor: '#0af' }, { hover: 'dv' }, anot);
    const cor = ops.strokes.filter((s) => s.color === '#0af' && s.alpha === 1);
    expect(cor.length).toBeGreaterThanOrEqual(5);
    expect(ops.labels).toHaveLength(1);
    expect(ops.labels[0]!.color).toBe('#0af');
  });
  it('seleção troca a cor da cota inteira', () => {
    const ops = annotationHighlightOps(store.project, 'lv_0', SCALE, { select: '#f00' }, { selection: ['dv'] }, anot);
    expect(ops.labels).toHaveLength(0);
  });
});

const mPerMm = SCALE / 1000;
/** Traços colineares com a linha de cota `y` (horizontal). */
const linhasEm = (ops: ReturnType<typeof drawDimension>, y: number) => ops.strokes.filter((s) => s.pts.length === 2 && s.pts[0]!.y === y && s.pts[1]!.y === y);
/** Distância de um ponto ao segmento p–q. */
const distanciaSegmento = (p: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x; const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

describe('cotas: texto CAD sem caixa e linha interrompida', () => {
  it('rótulo de cota linear não traz máscara/caixa de fundo', () => {
    const [l] = layoutDimensions([item('a', 0, 4)], { scale: SCALE });
    const lab = drawDimension(l!, SCALE, LOOK).labels[0]!;
    expect(lab.maskBoundary).toBeUndefined();
    expect(lab.maskColor).toBeUndefined();
    expect(lab.maskBorderColor).toBeUndefined();
  });

  it('texto centrado sobre a linha: a linha é interrompida em volta da caixa do texto', () => {
    const st = { ...DEFAULT_DIMENSION_STYLE, textPlacement: 'centered' as const };
    const [l] = layoutDimensions([item('a', 0, 4)], { scale: SCALE, style: st });
    const ops = drawDimension(l!, SCALE, LOOK);
    const segs = linhasEm(ops, 0.6);
    expect(segs).toHaveLength(2);
    const [esq, dir] = segs[0]!.pts[0]!.x < segs[1]!.pts[0]!.x ? [segs[0]!, segs[1]!] : [segs[1]!, segs[0]!];
    const fimEsq = Math.max(...esq.pts.map((p) => p.x));
    const iniDir = Math.min(...dir.pts.map((p) => p.x));
    const folga = MASCARA_MM * mPerMm;
    expect(fimEsq).toBeCloseTo(l!.box.c.x - l!.box.hw - folga, 9);
    expect(iniDir).toBeCloseTo(l!.box.c.x + l!.box.hw + folga, 9);
    // Nenhum traço passa por baixo do número.
    expect(iniDir - fimEsq).toBeGreaterThan(l!.w);
  });

  it('texto acima (fora) da linha: a linha de cota fica inteira', () => {
    const [l] = layoutDimensions([item('a', 0, 4)], { scale: SCALE });
    const segs = linhasEm(drawDimension(l!, SCALE, LOOK), 0.6);
    expect(segs).toHaveLength(1);
    expect(Math.min(...segs[0]!.pts.map((p) => p.x))).toBeLessThanOrEqual(0);
    expect(Math.max(...segs[0]!.pts.map((p) => p.x))).toBeGreaterThanOrEqual(4);
  });

  it('texto deslocado para fora com linha de chamada: a linha de cota não é interrompida', () => {
    const [l] = layoutDimensions([item('a', 0, 0.2)], { scale: SCALE });
    expect(l!.moved).toBe(true);
    const segs = linhasEm(drawDimension(l!, SCALE, LOOK), 0.6);
    expect(segs).toHaveLength(1);
  });

  it('cota vertical com texto girado: o intervalo acompanha o ângulo da linha', () => {
    const vertical: DimItem = { d: { id: 'v', a: { x: 0, y: 0 }, b: { x: 0, y: 4 }, offset: 0.6 }, a: { x: 0, y: 0 }, b: { x: 0, y: 4 }, text: '4,00 m' };
    const st = { ...DEFAULT_DIMENSION_STYLE, textPlacement: 'centered' as const };
    const [l] = layoutDimensions([{ ...vertical, style: st }], { scale: SCALE });
    expect(l!.rotation).toBe(90);
    const xLinha = l!.g!.line[0]!.x;
    const verticais = drawDimension(l!, SCALE, LOOK).strokes.filter((s) => s.pts.length === 2 && s.pts[0]!.x === xLinha && s.pts[1]!.x === xLinha);
    expect(verticais).toHaveLength(2);
    const ys = verticais.map((s) => s.pts.map((p) => p.y).sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!);
    expect(ys[1]![0]! - ys[0]![1]!).toBeCloseTo(l!.w + 2 * MASCARA_MM * mPerMm, 9);
  });

  it('texto sobre o arco: o arco é interrompido em volta do número; fora dele fica inteiro', () => {
    const angular = angularDimensionData({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, 2, 'minor', 'a', 'b');
    const d: Dimension = { id: 'ang', a: { x: 0, y: 0 }, b: { x: 0, y: 2 }, offset: 0, angular };
    const ang = angularDimensionGeometry(d)!;
    const meio = ang.arc[Math.floor(ang.arc.length / 2)]!;
    /** Subsegmentos do arco (o desenho pode mandar o arco inteiro num traço ou em vários, quando há intervalo). */
    const arcos = (ops: ReturnType<typeof drawDimension>) => ops.strokes.filter((s) => s.widthPx === 1);
    const subArco = (ops: ReturnType<typeof drawDimension>): Array<[Vec2, Vec2]> => arcos(ops)
      .flatMap((s) => s.pts.slice(1).map((p, i) => [s.pts[i]!, p] as [Vec2, Vec2]));
    const fora = { x: meio.x * 2, y: meio.y * 2 };
    const semTexto = layoutDimensions([{ d, a: d.a, b: d.b, text: '90°', ang: { ...ang, textAt: fora } }], { scale: SCALE })[0]!;
    const comTexto = layoutDimensions([{ d, a: d.a, b: d.b, text: '90°', ang: { ...ang, textAt: meio } }], { scale: SCALE })[0]!;
    const sem = arcos(drawDimension(semTexto, SCALE, LOOK));
    const com = arcos(drawDimension(comTexto, SCALE, LOOK));
    // Fora do arco: um traço único com todos os vértices do arco.
    expect(sem).toHaveLength(1);
    expect(sem[0]!.pts).toHaveLength(ang.arc.length);
    // Sobre o arco: o traço é partido em mais de um trecho e nenhum cobre o centro (onde está o número).
    expect(com.length).toBeGreaterThan(1);
    for (const [a, b] of subArco(drawDimension(comTexto, SCALE, LOOK))) expect(distanciaSegmento(meio, a, b)).toBeGreaterThan(0.05);
  });
});
