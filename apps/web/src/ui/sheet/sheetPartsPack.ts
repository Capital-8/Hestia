import type { MultiPolygon } from '@hestia/geom';
import type { HachuraDeTela, SheetFill, SheetImage, SheetPath, SheetText, ViewportParts } from '@hestia/render';

/** Empacotamento binário de `ViewportParts` para envio zero-copy entre worker e thread principal. */
export interface PackedViewportParts {
  paleta: string[];
  /** Coordenadas planas [x0, y0, x1, y1, ...] de todos os anéis (fills + hachuras). */
  polyCoords: Float64Array;
  /** Número de pontos de cada anel. */
  ringLens: Uint32Array;
  /** Número de anéis de cada polígono. */
  polyLens: Uint32Array;
  /** Por fill: [corIdx, roleIdx+1, multiLen]. */
  fillMeta: Uint32Array;
  /** Coordenadas planas [x0, y0, x1, y1, ...] de todos os paths. */
  pathCoords: Float64Array;
  /** Por path: [ptsLen, flags (bit0=closed, bit1=dash), corIdx, roleIdx+1]. */
  pathMeta: Uint32Array;
  /** Por path: [widthMm, dash0, dash1]. */
  pathNums: Float32Array;
  texts: SheetText[];
  images?: SheetImage[];
  /** Metadados das hachuras + multiLen (seus polígonos ficam no fim de `polyLens`/`ringLens`/`polyCoords`). */
  hachuras?: Array<Omit<HachuraDeTela, 'polygons'> & { corIdx: number; multiLen: number }>;
}

function intern(mapa: Map<string, number>, paleta: string[], s: string): number {
  let i = mapa.get(s);
  if (i === undefined) {
    i = paleta.length;
    paleta.push(s);
    mapa.set(s, i);
  }
  return i;
}

export function packViewportParts(parts: ViewportParts): { payload: PackedViewportParts; transfer: ArrayBuffer[] } {
  const paleta: string[] = [];
  const mapa = new Map<string, number>();

  let totalPolyPts = 0;
  let totalRings = 0;
  let totalPolys = 0;
  const contarMulti = (mp: MultiPolygon): void => {
    totalPolys += mp.length;
    for (const poly of mp) {
      totalRings += poly.length;
      for (const ring of poly) totalPolyPts += ring.length;
    }
  };
  for (const f of parts.fills) contarMulti(f.polygons);
  const hachuras = parts.hachuras ?? [];
  for (const h of hachuras) contarMulti(h.polygons);

  const polyCoords = new Float64Array(totalPolyPts * 2);
  const ringLens = new Uint32Array(totalRings);
  const polyLens = new Uint32Array(totalPolys);
  let pc = 0;
  let rl = 0;
  let pl = 0;
  const gravarMulti = (mp: MultiPolygon): void => {
    for (const poly of mp) {
      polyLens[pl++] = poly.length;
      for (const ring of poly) {
        ringLens[rl++] = ring.length;
        for (const q of ring) {
          polyCoords[pc++] = q.x;
          polyCoords[pc++] = q.y;
        }
      }
    }
  };

  const fillMeta = new Uint32Array(parts.fills.length * 3);
  for (let i = 0; i < parts.fills.length; i++) {
    const f = parts.fills[i]!;
    fillMeta[i * 3] = intern(mapa, paleta, f.color);
    fillMeta[i * 3 + 1] = f.role !== undefined ? intern(mapa, paleta, f.role) + 1 : 0;
    fillMeta[i * 3 + 2] = f.polygons.length;
    gravarMulti(f.polygons);
  }

  const hachMeta: PackedViewportParts['hachuras'] = hachuras.length > 0
    ? hachuras.map((h) => {
        gravarMulti(h.polygons);
        return {
          pitchMm: h.pitchMm,
          color: '',
          corIdx: intern(mapa, paleta, h.color),
          cobertura: h.cobertura,
          afterFill: h.afterFill,
          fillStart: h.fillStart,
          fillCount: h.fillCount,
          pathStart: h.pathStart,
          pathCount: h.pathCount,
          ...(h.omitir !== undefined ? { omitir: h.omitir } : {}),
          multiLen: h.polygons.length,
        };
      })
    : undefined;

  let totalPathPts = 0;
  for (const s of parts.paths) totalPathPts += s.pts.length;
  const pathCoords = new Float64Array(totalPathPts * 2);
  const pathMeta = new Uint32Array(parts.paths.length * 4);
  const pathNums = new Float32Array(parts.paths.length * 3);
  let sc = 0;
  for (let i = 0; i < parts.paths.length; i++) {
    const s = parts.paths[i]!;
    const dash = s.dashMm;
    const flags = (s.closed ? 1 : 0) | (dash ? 2 : 0);
    pathMeta[i * 4] = s.pts.length;
    pathMeta[i * 4 + 1] = flags;
    pathMeta[i * 4 + 2] = intern(mapa, paleta, s.color);
    pathMeta[i * 4 + 3] = s.role !== undefined ? intern(mapa, paleta, s.role) + 1 : 0;
    pathNums[i * 3] = s.widthMm;
    pathNums[i * 3 + 1] = dash ? dash[0] : 0;
    pathNums[i * 3 + 2] = dash ? dash[1] : 0;
    for (const q of s.pts) {
      pathCoords[sc++] = q.x;
      pathCoords[sc++] = q.y;
    }
  }

  const payload: PackedViewportParts = {
    paleta,
    polyCoords,
    ringLens,
    polyLens,
    fillMeta,
    pathCoords,
    pathMeta,
    pathNums,
    texts: parts.texts,
    ...(parts.images ? { images: parts.images } : {}),
    ...(hachMeta ? { hachuras: hachMeta } : {}),
  };
  const transfer: ArrayBuffer[] = [
    polyCoords.buffer,
    ringLens.buffer,
    polyLens.buffer,
    fillMeta.buffer,
    pathCoords.buffer,
    pathMeta.buffer,
    pathNums.buffer,
  ];
  return { payload, transfer };
}

export function unpackViewportParts(p: PackedViewportParts): ViewportParts {
  const { paleta, polyCoords, ringLens, polyLens, fillMeta, pathCoords, pathMeta, pathNums } = p;
  let pc = 0;
  let rl = 0;
  let pl = 0;
  const lerMulti = (multiLen: number): MultiPolygon => {
    const mp: MultiPolygon = new Array(multiLen);
    for (let m = 0; m < multiLen; m++) {
      const nRings = polyLens[pl++]!;
      const poly = new Array(nRings);
      for (let r = 0; r < nRings; r++) {
        const nPts = ringLens[rl++]!;
        const ring = new Array(nPts);
        for (let k = 0; k < nPts; k++) {
          ring[k] = { x: polyCoords[pc++]!, y: polyCoords[pc++]! };
        }
        poly[r] = ring;
      }
      mp[m] = poly;
    }
    return mp;
  };

  const nFills = Math.floor(fillMeta.length / 3);
  const fills: SheetFill[] = new Array(nFills);
  for (let i = 0; i < nFills; i++) {
    const color = paleta[fillMeta[i * 3]!]!;
    const roleIdx = fillMeta[i * 3 + 1]!;
    const multiLen = fillMeta[i * 3 + 2]!;
    const f: SheetFill = { polygons: lerMulti(multiLen), color };
    if (roleIdx > 0) f.role = paleta[roleIdx - 1]!;
    fills[i] = f;
  }

  const hachuras: HachuraDeTela[] | undefined = p.hachuras
    ? p.hachuras.map((h) => ({
        pitchMm: h.pitchMm,
        color: paleta[h.corIdx]!,
        cobertura: h.cobertura,
        polygons: lerMulti(h.multiLen),
        afterFill: h.afterFill,
        fillStart: h.fillStart,
        fillCount: h.fillCount,
        pathStart: h.pathStart,
        pathCount: h.pathCount,
        ...(h.omitir !== undefined ? { omitir: h.omitir } : {}),
      }))
    : undefined;

  const nPaths = Math.floor(pathMeta.length / 4);
  const paths: SheetPath[] = new Array(nPaths);
  let sc = 0;
  for (let i = 0; i < nPaths; i++) {
    const nPts = pathMeta[i * 4]!;
    const flags = pathMeta[i * 4 + 1]!;
    const color = paleta[pathMeta[i * 4 + 2]!]!;
    const roleIdx = pathMeta[i * 4 + 3]!;
    const pts = new Array(nPts);
    for (let k = 0; k < nPts; k++) {
      pts[k] = { x: pathCoords[sc++]!, y: pathCoords[sc++]! };
    }
    const s: SheetPath = {
      pts,
      closed: (flags & 1) !== 0,
      widthMm: pathNums[i * 3]!,
      color,
    };
    if ((flags & 2) !== 0) s.dashMm = [pathNums[i * 3 + 1]!, pathNums[i * 3 + 2]!];
    if (roleIdx > 0) s.role = paleta[roleIdx - 1]!;
    paths[i] = s;
  }

  return {
    fills,
    paths,
    texts: p.texts,
    ...(p.images ? { images: p.images } : {}),
    ...(hachuras ? { hachuras } : {}),
  };
}
