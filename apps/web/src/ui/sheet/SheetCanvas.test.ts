import { describe, expect, it } from 'vitest';
import { strokeRuns } from './SheetCanvas.tsx';
import { criarConstrutorLayerStrings, fillRuns, layerStrings, temLayerStrings } from './SheetGroupContent.tsx';
import { fatiasDoGrupoSvg } from './sheetSvgSlices.tsx';
import { packViewportParts, unpackViewportParts } from './sheetPartsPack.ts';

const path = (pts: [number, number][], color: string, widthMm: number, closed = false, dashMm?: [number, number]) => ({
  pts: pts.map(([x, y]) => ({ x, y })),
  closed,
  widthMm,
  color,
  ...(dashMm ? { dashMm } : {}),
});

describe('strokeRuns: traços consecutivos de mesmo estilo viram um só caminho', () => {
  it('funde vizinhos iguais, mantém a ordem e não funde estilos diferentes nem iguais separados por outro', () => {
    const runs = strokeRuns(
      [
        path([[0, 0], [10, 5]], '#000000', 0.2),
        path([[1, 1], [2, 1], [2, 2]], '#000000', 0.2, true),
        path([[3, 3], [4, 4]], '#ff0000', 0.2),
        path([[5, 5], [6, 6]], '#000000', 0.2),
      ],
      100,
    );
    expect(runs).toEqual([
      { d: 'M0 100 L10 95 M1 99 L2 99 L2 98Z', color: '#000000', widthMm: 0.2, dash: undefined },
      { d: 'M3 97 L4 96', color: '#ff0000', widthMm: 0.2, dash: undefined },
      { d: 'M5 95 L6 94', color: '#000000', widthMm: 0.2, dash: undefined },
    ]);
  });

  it('espessura e tracejado diferentes quebram a sequência; o tracejado sai em mm', () => {
    const runs = strokeRuns(
      [path([[0, 0], [1, 0]], '#111111', 0.1, false, [2, 1]), path([[0, 1], [1, 1]], '#111111', 0.1, false, [2, 1]), path([[0, 2], [1, 2]], '#111111', 0.25)],
      10,
    );
    expect(runs).toHaveLength(2);
    expect(runs[0]).toEqual({ d: 'M0 10 L1 10 M0 9 L1 9', color: '#111111', widthMm: 0.1, dash: '2 1' });
    expect(runs[1]).toEqual({ d: 'M0 8 L1 8', color: '#111111', widthMm: 0.25, dash: undefined });
  });

  it('sem traços não gera nada', () => {
    expect(strokeRuns([], 10)).toEqual([]);
  });
});

describe('fillRuns: funde preenchimentos consecutivos de mesma cor e caixas disjuntas', () => {
  const mkFill = (color: string) => ({ color, polygons: [] as { x: number; y: number }[][][] });
  it('funde vizinhos disjuntos da mesma cor e mantém separados os sobrepostos ou de cores distintas', () => {
    const fills = [mkFill('#ccc'), mkFill('#ccc'), mkFill('#ccc'), mkFill('#aaa'), mkFill('#ccc')];
    const ds = ['A', 'B', 'C', 'D', 'E'];
    const boxes = [
      { x0: 0, y0: 0, x1: 1, y1: 1 },
      { x0: 2, y0: 0, x1: 3, y1: 1 }, // disjunto de A -> funde
      { x0: 0.5, y0: 0.5, x1: 1.5, y1: 1.5 }, // sobrepõe A -> separa
      { x0: 10, y0: 10, x1: 11, y1: 11 }, // outra cor -> separa
      { x0: 20, y0: 20, x1: 21, y1: 21 },
    ];
    const runs = fillRuns(fills, ds, boxes, 'f', () => true, (k) => fills[k]!.color);
    expect(runs).toEqual([
      { key: 'f0', d: 'A B', color: '#ccc' },
      { key: 'f2', d: 'C', color: '#ccc' },
      { key: 'f3', d: 'D', color: '#aaa' },
      { key: 'f4', d: 'E', color: '#ccc' },
    ]);
  });

  it('respeita índices protegidos e pulados', () => {
    const fills = [mkFill('#ccc'), mkFill('#ccc'), mkFill('#ccc')];
    const ds = ['A', 'B', 'C'];
    const boxes = [
      { x0: 0, y0: 0, x1: 1, y1: 1 },
      { x0: 5, y0: 0, x1: 6, y1: 1 },
      { x0: 10, y0: 0, x1: 11, y1: 1 },
    ];
    const runs = fillRuns(fills, ds, boxes, 'f', (k) => k !== 1, (k) => fills[k]!.color, new Set([0]));
    expect(runs).toEqual([
      { key: 'f0', d: 'A', color: '#ccc' },
      { key: 'f2', d: 'C', color: '#ccc' },
    ]);
  });
});

describe('criarConstrutorLayerStrings: preparo incremental idêntico a layerStrings', () => {
  it('fatia com orçamento 0 ms, grava no cache e devolve exatamente o mesmo resultado de layerStrings', () => {
    const fills = Array.from({ length: 160 }, (_, i) => ({
      color: i % 2 === 0 ? '#eeeeee' : '#dddddd',
      polygons: [[[{ x: i * 2, y: 0 }, { x: i * 2 + 1, y: 0 }, { x: i * 2 + 1, y: 1 }]]],
    }));
    const paths = Array.from({ length: 300 }, (_, i) =>
      path([[i, 0], [i + 1, 1]], '#16181c', i % 3 === 0 ? 0.18 : 0.25, false, i % 5 === 0 ? [2, 1] : undefined),
    );
    const g = { fills, paths, texts: [{ at: { x: 1, y: 1 }, text: 'P1', sizeMm: 2.5, rotation: 0, center: true, color: '#000000' }] };
    const H = 594;
    expect(temLayerStrings(g, H)).toBe(false);
    const construtor = criarConstrutorLayerStrings(g, H);
    let passos = 0;
    while (construtor.avancar(0)) passos++;
    expect(passos).toBeGreaterThan(1);
    expect(construtor.concluido).toBe(true);
    expect(temLayerStrings(g, H)).toBe(true);

    // Compara contra uma cópia nova calculada de uma só vez por layerStrings.
    const copia = { fills: [...fills], paths: [...paths], texts: [...g.texts] };
    expect(layerStrings(g, H)).toEqual(layerStrings(copia, H));
  });

  it('vista 3D densa no SVG da folha emite 100% dos segmentos sem perder nenhum', () => {
    const H = 594;
    const terreno = [
      path([[10, 10], [190, 10]], '#16181c', 0.18),
      path([[190, 10], [190, 130]], '#16181c', 0.18),
      path([[190, 130], [10, 130]], '#16181c', 0.18),
      path([[10, 130], [10, 10]], '#16181c', 0.18),
    ];
    const arestas = Array.from({ length: 2500 }, (_, i) => {
      const x = 50 + (i % 50) * 1.5;
      const y = 30 + Math.floor(i / 50) * 1.2;
      return path([[x, y], [x + 1, y + 0.5]], '#16181c', 0.18);
    });
    const g = { fills: [], paths: [...terreno, ...arestas], texts: [] };
    const construtor = criarConstrutorLayerStrings(g, H);
    while (construtor.avancar(8)) {
      // avança em fatias até concluir
    }
    const st = layerStrings(g, H);
    const totalSegmentos = st.runs.reduce((acc, r) => acc + (r.d.match(/M/g)?.length ?? 0), 0);
    expect(totalSegmentos).toBe(2504);
    expect(st.runs.every((r) => r.widthMm === 0.18 && r.color === '#16181c')).toBe(true);
    const tudoD = st.runs.map((r) => r.d).join(' ');
    expect(tudoD).toContain('M10 584 L190 584');
    expect(tudoD).toContain('M190 584 L190 464');
    expect(tudoD).toContain('M190 464 L10 464');
    expect(tudoD).toContain('M10 464 L10 584');
  });

  it('fatiasDoGrupoSvg preserva 100% dos preenchimentos, traços, segmentos e textos na ordem de pintura', () => {
    const H = 594;
    const fills = Array.from({ length: 120 }, (_, i) => ({
      color: i % 2 === 0 ? '#dddddd' : '#cccccc',
      polygons: [[[{ x: i * 3, y: 0 }, { x: i * 3 + 1, y: 0 }, { x: i * 3 + 1, y: 1 }]]],
    }));
    const paths = Array.from({ length: 900 }, (_, i) =>
      path([[i * 0.2, 0], [i * 0.2 + 0.1, 1]], i % 2 === 0 ? '#111111' : '#222222', 0.18),
    );
    const texts = [{ at: { x: 5, y: 5 }, text: 'FIM', sizeMm: 2.5, rotation: 0, center: false, color: '#000000' }];
    const g = { fills, paths, texts };
    const st = layerStrings(g, H);
    const fatias = fatiasDoGrupoSvg(st, g, 1, 200, 10_000);
    expect(fatias.length).toBeGreaterThan(1);
    const todos = fatias.flat();
    expect(todos.filter((x) => x.tipo === 'fill')).toHaveLength(st.fillRunsBase.length);
    const strokes = todos.filter((x) => x.tipo === 'stroke');
    expect(strokes).toHaveLength(st.runs.length);
    const segs = strokes.reduce((acc, x) => acc + (x.r.d.match(/M/g)?.length ?? 0), 0);
    expect(segs).toBe(900);
    expect(todos[todos.length - 1]).toMatchObject({ tipo: 'text', t: { text: 'FIM' } });
    // Todos os fills vêm antes de todos os strokes, e os strokes antes do texto.
    const ultFill = todos.map((x, i) => (x.tipo === 'fill' ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    const primStroke = todos.findIndex((x) => x.tipo === 'stroke');
    expect(ultFill).toBeLessThan(primStroke);
  });
});

describe('packViewportParts / unpackViewportParts: ida e volta binária fiel', () => {
  it('preserva fills com furos, role, paths tracejados/fechados, textos, imagens e hachuras (precisão Float64)', () => {
    const orig = {
      fills: [
        {
          color: '#dddddd',
          role: 'armadura:dot',
          polygons: [[
            [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }],
            [{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }],
          ]],
        },
      ],
      paths: [
        { pts: [{ x: 1, y: 2 }, { x: 3, y: 4 }], closed: true, widthMm: 0.18, color: '#112233', dashMm: [2.1, 0.7] as [number, number], role: 'hatch' },
        { pts: [{ x: 5, y: 6 }, { x: 7, y: 8 }], closed: false, widthMm: 0.5, color: '#112233' },
      ],
      texts: [{ at: { x: 2, y: 3 }, text: 'CORTE AA', sizeMm: 3, rotation: 90, center: true, color: '#000000' }],
      images: [{ at: { x: 0, y: 0 }, w: 10, h: 5, src: 'data:image/png;base64,AA==' }],
      hachuras: [{
        pitchMm: 1.5,
        color: '#888888',
        cobertura: 0.25,
        polygons: [[[{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }]]],
        afterFill: 0,
        fillStart: 0,
        fillCount: 0,
        pathStart: 0,
        pathCount: 1,
        omitir: true,
      }],
    };
    const { payload, transfer } = packViewportParts(orig);
    expect(payload.pathNums).toBeInstanceOf(Float64Array);
    expect(transfer.length).toBeGreaterThan(0);
    expect(unpackViewportParts(payload)).toEqual(orig);
  });
});
