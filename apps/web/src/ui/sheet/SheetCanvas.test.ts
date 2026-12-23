import { describe, expect, it } from 'vitest';
import { strokeRuns } from './SheetCanvas.tsx';
import { fillRuns } from './SheetGroupContent.tsx';
import { criarPintorCamada2d, type ContextoCamada2d } from './sheetCanvas2d.ts';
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

describe('criarPintorCamada2d: pintura progressiva em fatias com a mesma ordem do SVG', () => {
  const mkCtx = () => {
    const ops: string[] = [];
    const ctx: ContextoCamada2d = {
      save: () => ops.push('save'),
      restore: () => ops.push('restore'),
      setTransform: () => ops.push('transform'),
      clearRect: () => ops.push('clear'),
      beginPath: () => ops.push('begin'),
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      fill: (rule) => ops.push(`fill:${rule ?? 'nonzero'}:${String(ctx.fillStyle)}`),
      stroke: () => ops.push(`stroke:${String(ctx.strokeStyle)}`),
      setLineDash: (segs) => ops.push(`dash:${segs.join(',')}`),
      translate: () => {},
      rotate: () => {},
      fillText: (txt) => ops.push(`text:${txt}`),
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineJoin: 'butt',
      lineCap: 'butt',
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    };
    return { ctx, ops };
  };

  it('pinta preenchimentos, traços tracejados e textos em ordem e cede quando o orçamento zera', () => {
    const { ctx, ops } = mkCtx();
    const g = {
      fills: [
        { color: '#eeeeee', polygons: [[[{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }]]] },
        { color: '#111111', role: 'armadura:barra', polygons: [[[{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 3 }]]] },
      ],
      paths: [
        { pts: [{ x: 0, y: 0 }, { x: 5, y: 0 }], closed: false, widthMm: 0.2, color: '#222222', dashMm: [2, 1] as [number, number] },
        { pts: [{ x: 0, y: 1 }, { x: 5, y: 1 }], closed: false, widthMm: 0.2, color: '#222222', dashMm: [2, 1] as [number, number] },
        { pts: [{ x: 0, y: 2 }, { x: 5, y: 2 }], closed: false, widthMm: 0.3, color: '#ff0000' },
      ],
      texts: [{ at: { x: 1, y: 1 }, text: 'P1', sizeMm: 2.5, rotation: 0, center: true, color: '#000000' }],
    };
    const pintor = criarPintorCamada2d(ctx, g, {
      larguraPx: 200,
      alturaPx: 100,
      vbX: 0,
      vbY: 0,
      vbW: 20,
      vbH: 10,
      H: 100,
      zoomPxPorMm: 10,
    });
    let chamadas = 0;
    while (pintor.avancar(0)) chamadas++;
    expect(chamadas).toBeGreaterThan(1);
    expect(pintor.concluido).toBe(true);
    expect(ops).toContain('fill:evenodd:#eeeeee');
    expect(ops).toContain('fill:evenodd:#111111');
    expect(ops).toContain('dash:2,1');
    expect(ops).toContain('stroke:#222222');
    expect(ops).toContain('stroke:#ff0000');
    expect(ops).toContain('text:P1');
    expect(ops.indexOf('fill:evenodd:#eeeeee')).toBeLessThan(ops.indexOf('fill:evenodd:#111111'));
    expect(ops.indexOf('fill:evenodd:#111111')).toBeLessThan(ops.indexOf('stroke:#222222'));
    expect(ops.indexOf('stroke:#ff0000')).toBeLessThan(ops.indexOf('text:P1'));
  });
});

describe('packViewportParts / unpackViewportParts: ida e volta binária fiel', () => {
  it('preserva fills com furos, role, paths tracejados/fechados, textos, imagens e hachuras', () => {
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
        { pts: [{ x: 1, y: 2 }, { x: 3, y: 4 }], closed: true, widthMm: 0.25, color: '#112233', dashMm: [2, 1] as [number, number], role: 'hatch' },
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
    expect(transfer.length).toBeGreaterThan(0);
    expect(unpackViewportParts(payload)).toEqual(orig);
  });
});
