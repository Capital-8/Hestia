/**
 * Plataforma (docs/plugins/11): contrato de `ctx.geometry` no lado do plugin-api — validação de argumentos,
 * portão de permissões (`geometry.query`/`geometry.kernel`) e repasse pelo `ScriptHost`/Worker em memória.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  CAP_GEOMETRY_KERNEL,
  CAP_GEOMETRY_QUERY,
  GEOMETRY_MAX_POINTS,
  PermissionDeniedError,
  ScriptError,
  ScriptHost,
  installWorkerRuntime,
  normalizeGeometryBox,
  normalizeGeometryDelta,
  normalizeGeometryDirection,
  normalizeGeometryEps,
  normalizeGeometryFace,
  normalizeGeometryId,
  normalizeGeometryIds,
  normalizeGeometryLayer,
  normalizeGeometryMultiPolygon,
  normalizeGeometryOperands,
  normalizeGeometryVec3,
  normalizeRaycastOptions,
  pluginGeometryApi,
  type GeometryMultiPolygon,
  type GeometryPort,
  type HostToWorker,
  type ScriptPorts,
  type WorkerLike,
  type WorkerToHost,
} from './index.ts';

const square = (x: number, y: number, w: number, h: number): GeometryMultiPolygon => [
  [
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ],
  ],
];

/** Worker em memória: roda o runtime real do Worker no mesmo thread, com o código carregado por `data:`. */
function inMemoryWorker(): WorkerLike & { terminated: boolean } {
  const scope = { postMessage: (_m: unknown) => undefined, onmessage: null as ((e: { data: unknown }) => void) | null };
  const w: WorkerLike & { terminated: boolean } = {
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage: (m) => {
      if (w.terminated) return;
      setTimeout(() => scope.onmessage?.({ data: m }), 0);
    },
    terminate: () => {
      w.terminated = true;
    },
  };
  scope.postMessage = (m) => {
    if (!w.terminated) setTimeout(() => w.onmessage?.({ data: m }), 0);
  };
  installWorkerRuntime(scope, {
    loadModule: (code) => import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as Promise<Record<string, unknown>>,
  });
  return w;
}

function makeHost(code: string, grants: string[], ports: ScriptPorts) {
  return new ScriptHost({
    pluginId: 'dev.teste.geom',
    code,
    limits: { timeoutMs: 2000, memoryMiB: 64, maxCommandsPerAction: 500 },
    grants,
    ports,
    createWorker: () => inMemoryWorker(),
    log: () => undefined,
    onFailed: () => undefined,
  });
}

describe('geometry: validação/normalização de argumentos', () => {
  it('ids, vetores, caixa, direção e opções de raycast', () => {
    expect(normalizeGeometryId('w1')).toBe('w1');
    expect(() => normalizeGeometryId('')).toThrow(/id do elemento inválido/);
    expect(() => normalizeGeometryId('a\u0000b')).toThrow(/inválido/);
    expect(() => normalizeGeometryId(42)).toThrow(/inválido/);
    expect(normalizeGeometryIds(['a', 'b'])).toEqual(['a', 'b']);
    expect(() => normalizeGeometryIds('a')).toThrow(/lista de ids/);
    expect(() => normalizeGeometryIds([1])).toThrow(/inválido/);

    expect(normalizeGeometryVec3([1, 2.5, -3], 'origem')).toEqual([1, 2.5, -3]);
    expect(() => normalizeGeometryVec3([1, 2], 'origem')).toThrow(/\[x, y, z\]/);
    expect(() => normalizeGeometryVec3([1, Number.NaN, 3])).toThrow(/números finitos/);
    expect(() => normalizeGeometryVec3([1, Infinity, 3])).toThrow(/números finitos/);
    expect(() => normalizeGeometryVec3([1e12, 0, 0])).toThrow(/limite/);

    expect(normalizeGeometryDirection([0, 0, 2])).toEqual([0, 0, 2]);
    expect(() => normalizeGeometryDirection([0, 0, 0])).toThrow(/vetor nulo/);

    expect(normalizeGeometryBox([0, 0, 0], [1, 2, 3])).toEqual([
      [0, 0, 0],
      [1, 2, 3],
    ]);
    expect(() => normalizeGeometryBox([2, 0, 0], [1, 2, 3])).toThrow(/min maior que max/);

    expect(normalizeRaycastOptions(undefined)).toBeUndefined();
    expect(normalizeRaycastOptions(null)).toBeUndefined();
    expect(normalizeRaycastOptions({})).toBeUndefined();
    expect(normalizeRaycastOptions({ maxDistance: 2.5 })).toEqual({ maxDistance: 2.5 });
    expect(() => normalizeRaycastOptions(5)).toThrow(/opções de raycast inválidas/);
    expect(() => normalizeRaycastOptions({ maxDistance: -1 })).toThrow(/maxDistance inválido/);
    expect(() => normalizeRaycastOptions({ maxDistance: Number.NaN })).toThrow(/maxDistance inválido/);
  });

  it('MultiPolygon 2D: aceita quadrado com furo e recusa forma/valores inválidos', () => {
    const withHole: GeometryMultiPolygon = [
      [
        [
          [0, 0],
          [4, 0],
          [4, 4],
          [0, 4],
        ],
        [
          [1, 1],
          [1, 2],
          [2, 2],
          [2, 1],
        ],
      ],
    ];
    expect(normalizeGeometryMultiPolygon(withHole, 'polígono')).toEqual(withHole);
    expect(normalizeGeometryMultiPolygon([], 'polígono')).toEqual([]);
    expect(() => normalizeGeometryMultiPolygon({}, 'polígono')).toThrow(/polígono inválido/);
    expect(() => normalizeGeometryMultiPolygon([[[[0, 0], [1, 0]]]], 'polígono')).toThrow(/menos de 3 pontos/);
    expect(() => normalizeGeometryMultiPolygon([[[[0, 0], [1, 0], [1, 1, 1]]]], 'polígono')).toThrow(/\[x, y\]/);
    expect(() => normalizeGeometryMultiPolygon([[[[0, 0], [1, 0], [Number.NaN, 1]]]], 'polígono')).toThrow(/finitos/);
    expect(() => normalizeGeometryMultiPolygon([[[[0, 0], [1, 0], [Infinity, 1]]]], 'polígono')).toThrow(/finitos/);
    expect(() => normalizeGeometryMultiPolygon([[[[0, 0], [1, 0], [1e12, 1]]]], 'polígono')).toThrow(/limite/);
    expect(() => normalizeGeometryMultiPolygon('x', 'polígono')).toThrow(/lista de polígonos/);
  });

  it('limita o total de pontos do MultiPolygon e dos operandos do kernel', () => {
    const huge: [number, number][] = Array.from({ length: GEOMETRY_MAX_POINTS + 1 }, (_, i) => [i, 0]);
    expect(() => normalizeGeometryMultiPolygon([[[...huge]]], 'polígono')).toThrow(new RegExp(`${GEOMETRY_MAX_POINTS}`));
    const big = square(0, 0, 1, 1);
    // 25_001 pontos de cada lado passam individualmente (cada um < 50k), mas somam > 100k.
    const half = Array.from({ length: Math.floor(GEOMETRY_MAX_POINTS / 2) + 1 }, (_, i): [number, number] => [i, 0]);
    const a: GeometryMultiPolygon = [[half]];
    const b: GeometryMultiPolygon = [[half]];
    expect(() => normalizeGeometryOperands(a, b)).toThrow(/operandos acima do teto/);
    expect(normalizeGeometryOperands(square(0, 0, 1, 1), square(1, 0, 1, 1))).toEqual([square(0, 0, 1, 1), square(1, 0, 1, 1)]);
    expect(big).toEqual(square(0, 0, 1, 1));
  });

  it('camada, face, deslocamento e épsilon', () => {
    expect(normalizeGeometryLayer(undefined)).toBe('all');
    expect(normalizeGeometryLayer(null)).toBe('all');
    expect(normalizeGeometryLayer('all')).toBe('all');
    expect(normalizeGeometryLayer(0)).toBe(0);
    expect(normalizeGeometryLayer(3)).toBe(3);
    expect(() => normalizeGeometryLayer(-1)).toThrow(/camada inválida/);
    expect(() => normalizeGeometryLayer(1.5)).toThrow(/camada inválida/);
    expect(() => normalizeGeometryLayer('1')).toThrow(/camada inválida/);

    expect(normalizeGeometryFace(' sideExt ')).toBe('sideExt');
    expect(normalizeGeometryFace('edge:0:2')).toBe('edge:0:2');
    expect(() => normalizeGeometryFace('')).toThrow(/nome de face inválido/);
    expect(() => normalizeGeometryFace('a\nb')).toThrow(/nome de face inválido/);

    expect(normalizeGeometryDelta(-1.5)).toBe(-1.5);
    expect(() => normalizeGeometryDelta(Number.NaN)).toThrow(/deslocamento inválido/);
    expect(() => normalizeGeometryDelta(1e9)).toThrow(/deslocamento inválido/);

    expect(normalizeGeometryEps(undefined)).toBeUndefined();
    expect(normalizeGeometryEps(null)).toBeUndefined();
    expect(normalizeGeometryEps(0.001)).toBe(0.001);
    expect(() => normalizeGeometryEps(0)).toThrow(/épsilon inválido/);
    expect(() => normalizeGeometryEps(-1)).toThrow(/épsilon inválido/);
    expect(() => normalizeGeometryEps(1e9)).toThrow(/épsilon inválido/);
  });
});

describe('geometry: portão de permissões (`pluginGeometryApi`)', () => {
  function fakePort() {
    const calls: string[] = [];
    const port: GeometryPort = {
      bbox: (ids) => {
        calls.push(`bbox:${ids ? ids.join(',') : 'all'}`);
        return {};
      },
      mesh: (id) => {
        calls.push(`mesh:${id}`);
        return null;
      },
      inBox: (min, max) => {
        calls.push(`inBox:${min.join(',')}|${max.join(',')}`);
        return [];
      },
      raycast: (origin, dir, opts) => {
        calls.push(`raycast:${origin.join(',')}|${dir.join(',')}|${opts?.maxDistance ?? ''}`);
        return null;
      },
      faceList: (id) => {
        calls.push(`faceList:${id}`);
        return [];
      },
      face: (id, face, layer) => {
        calls.push(`face:${id}:${face}:${String(layer)}`);
        return null;
      },
      kernel: {
        union: (a) => {
          calls.push('union');
          return a;
        },
        difference: (a) => {
          calls.push('difference');
          return a;
        },
        intersection: (a) => {
          calls.push('intersection');
          return a;
        },
        offset: (m) => {
          calls.push('offset');
          return m;
        },
        closeGaps: (m) => {
          calls.push('closeGaps');
          return m;
        },
        area: () => {
          calls.push('area');
          return 4;
        },
      },
    };
    return { port, calls };
  }

  it('sem geometry.query: ctx.geometry nega qualquer chamada e não expõe kernel', async () => {
    const { port, calls } = fakePort();
    const api = pluginGeometryApi(port, () => ['model.read']);
    await expect(api.bbox()).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(api.bbox()).rejects.toThrow(/permission_denied: geometry\.query/);
    expect(api.kernel).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('com geometry.query e sem geometry.kernel: consultas passam e kernel não existe', async () => {
    const { port, calls } = fakePort();
    const api = pluginGeometryApi(port, () => ['model.read', CAP_GEOMETRY_QUERY]);
    expect(api.kernel).toBeUndefined();
    await expect(api.bbox(['w1'])).resolves.toEqual({});
    await expect(api.mesh('w1')).resolves.toBeNull();
    await expect(api.inBox([0, 0, 0], [1, 1, 1])).resolves.toEqual([]);
    await expect(api.raycast([0, 0, 0], [0, 0, 2], { maxDistance: 5 })).resolves.toBeNull();
    await expect(api.faceList('w1')).resolves.toEqual([]);
    await expect(api.face('w1', 'top', 1)).resolves.toBeNull();
    expect(calls).toEqual([
      'bbox:w1',
      'mesh:w1',
      'inBox:0,0,0|1,1,1',
      'raycast:0,0,0|0,0,2|5',
      'faceList:w1',
      'face:w1:top:1',
    ]);
    // Argumentos inválidos são recusados antes da porta.
    await expect(api.inBox([2, 0, 0], [1, 1, 1])).rejects.toThrow(/caixa inválida/);
    await expect(api.raycast([0, 0, 0], [0, 0, 0])).rejects.toThrow(/vetor nulo/);
  });

  it('com geometry.kernel: valida operandos e confere a permissão a cada chamada', async () => {
    const { port, calls } = fakePort();
    let grants = ['model.read', CAP_GEOMETRY_QUERY, CAP_GEOMETRY_KERNEL];
    const api = pluginGeometryApi(port, () => grants);
    expect(api.kernel).toBeDefined();
    const a = square(0, 0, 2, 2);
    const b = square(1, 0, 2, 2);
    await expect(api.kernel!.union(a, b)).resolves.toEqual(a);
    await expect(api.kernel!.difference(a, b)).resolves.toEqual(a);
    await expect(api.kernel!.intersection(a, b)).resolves.toEqual(a);
    await expect(api.kernel!.offset(a, 0.5)).resolves.toEqual(a);
    await expect(api.kernel!.closeGaps(a, 0.001)).resolves.toEqual(a);
    await expect(api.kernel!.area(a)).resolves.toBe(4);
    await expect(api.kernel!.union([[[[0, 0]]]], b)).rejects.toThrow(/menos de 3 pontos/);
    await expect(api.kernel!.offset(a, Number.NaN)).rejects.toThrow(/deslocamento inválido/);
    expect(calls).toEqual(['union', 'difference', 'intersection', 'offset', 'closeGaps', 'area']);

    // Revogou geometry.query (e portanto kernel): a chamada seguinte é negada pelo portão.
    grants = ['model.read'];
    await expect(api.kernel!.union(a, b)).rejects.toThrow(/permission_denied: geometry\.query/);
    grants = ['model.read', CAP_GEOMETRY_QUERY];
    await expect(api.kernel!.union(a, b)).rejects.toThrow(/permission_denied: geometry\.kernel/);
    expect(calls).toEqual(['union', 'difference', 'intersection', 'offset', 'closeGaps', 'area']);
  });

  it('porta sem kernel: namespace existe com a concessão, mas a chamada falha como unavailable', async () => {
    const { port } = fakePort();
    delete (port as { kernel?: unknown }).kernel;
    const api = pluginGeometryApi(port, () => ['model.read', CAP_GEOMETRY_QUERY, CAP_GEOMETRY_KERNEL]);
    await expect(api.kernel!.area(square(0, 0, 1, 1))).rejects.toThrow(/unavailable: geometry\.kernel\.area/);
  });
});

describe('geometry: `ctx.geometry` no Worker em memória + ScriptHost', () => {
  const code = `export async function consultar(ctx) {
    if (!ctx.geometry) return 'sem-geometria';
    if (!ctx.geometry.kernel) return 'sem-kernel';
    const bb = await ctx.geometry.bbox();
    const box = await ctx.geometry.inBox([0, 0, 0], [1, 1, 1]);
    const hit = await ctx.geometry.raycast([0, 0, 0], [0, 0, 2], { maxDistance: 10 });
    const m = await ctx.geometry.mesh('w1');
    const u = await ctx.geometry.kernel.union(
      [[[[0, 0], [2, 0], [2, 2], [0, 2]]]],
      [[[[1, 0], [3, 0], [3, 2], [1, 2]]]],
    );
    const area = await ctx.geometry.kernel.area(u);
    return { bb, box, hit, hash: m ? m.hash : null, area };
  }
  export async function soConsulta(ctx) {
    if (!ctx.geometry) return 'sem-geometria';
    return { kernel: !!ctx.geometry.kernel, lista: await ctx.geometry.bbox(['w1']) };
  }
  export async function argInvalido(ctx) {
    await ctx.geometry.inBox([2, 0, 0], [1, 1, 1]);
  }`;

  it('expõe bbox/inBox/raycast/mesh e kernel.union/area com as concessões', async () => {
    const calls: string[] = [];
    const ports: ScriptPorts = {
      geometryBbox: (ids) => {
        calls.push(`bbox:${ids ? ids.join(',') : 'all'}`);
        return { w1: { min: [0, 0, 0], max: [2, 2, 0] } };
      },
      geometryInBox: (min, max) => {
        calls.push(`inBox:${min.join(',')}|${max.join(',')}`);
        return ['w1'];
      },
      geometryRaycast: (origin, dir, opts) => {
        calls.push(`raycast:${origin.join(',')}|${dir.join(',')}|${opts?.maxDistance ?? ''}`);
        return { elementId: 'w1', distance: 0, point: [0, 0, 0], faceIndex: 0 };
      },
      geometryMesh: (id) => {
        calls.push(`mesh:${id}`);
        return { vertexCount: 3, indexCount: 3, positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [], hash: 'HSM1:w1' };
      },
      geometryKernelUnion: (a, b) => {
        calls.push(`union:${a.length + b.length}`);
        return a;
      },
      geometryKernelArea: (m) => {
        calls.push(`area:${m.length}`);
        return 6;
      },
    };
    const host = makeHost(code, ['model.read', CAP_GEOMETRY_QUERY, CAP_GEOMETRY_KERNEL], ports);
    const out = await host.call('consultar', []);
    expect(out).toEqual({
      bb: { w1: { min: [0, 0, 0], max: [2, 2, 0] } },
      box: ['w1'],
      hit: { elementId: 'w1', distance: 0, point: [0, 0, 0], faceIndex: 0 },
      hash: 'HSM1:w1',
      area: 6,
    });
    expect(calls).toEqual(['bbox:all', 'inBox:0,0,0|1,1,1', 'raycast:0,0,0|0,0,2|10', 'mesh:w1', 'union:2', 'area:1']);
  });

  it('sem geometry.query ctx.geometry não existe; com query e sem kernel, kernel não existe', async () => {
    const ports: ScriptPorts = { geometryBbox: () => ({}) };
    const sem = makeHost(code, ['model.read'], ports);
    expect(await sem.call('consultar', [])).toBe('sem-geometria');
    const soQuery = makeHost(code, ['model.read', CAP_GEOMETRY_QUERY], ports);
    expect(await soQuery.call('soConsulta', [])).toEqual({ kernel: false, lista: {} });
  });

  it('ScriptHost valida os argumentos e recusa caixa inválida antes da porta', async () => {
    const inBox = vi.fn(() => []);
    const host = makeHost(code, ['model.read', CAP_GEOMETRY_QUERY], { geometryInBox: inBox });
    const err = await host.call('argInvalido', []).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ScriptError);
    expect((err as ScriptError).code).toBe('script_error');
    expect((err as ScriptError).message).toContain('caixa inválida');
    expect(inBox).not.toHaveBeenCalled();
  });

  it('porta forjada por um Worker comprometido é negada sem a capability (mesmo com stub presente)', async () => {
    for (const method of ['geometry.bbox', 'geometry.kernel.union'] as const) {
      const replies: HostToWorker[] = [];
      const w: WorkerLike = {
        onmessage: null,
        onerror: null,
        postMessage: (m) => {
          const msg = m as HostToWorker;
          if (msg.t === 'load') setTimeout(() => w.onmessage?.({ data: { t: 'loaded', ok: true, exports: ['x'] } }), 0);
          else if (msg.t === 'call') setTimeout(() => w.onmessage?.({ data: { t: 'port', id: 7, method, args: [null, null] } satisfies WorkerToHost }), 0);
          else if (msg.t === 'reply') replies.push(msg);
        },
        terminate: () => undefined,
      };
      const bbox = vi.fn(() => ({}));
      const unionK = vi.fn(() => []);
      const host = new ScriptHost({
        pluginId: 'dev.teste.forja',
        code: 'export function x() { return 1; }',
        limits: { timeoutMs: 500, memoryMiB: 64, maxCommandsPerAction: 500 },
        grants: ['model.read'],
        ports: { geometryBbox: bbox, geometryKernelUnion: unionK },
        createWorker: () => w,
        log: () => undefined,
        onFailed: () => undefined,
      });
      const call = host.call('x', []);
      void call.catch(() => undefined);
      const until = Date.now() + 500;
      while (replies.length === 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
      expect(replies).toHaveLength(1);
      expect(replies[0]).toMatchObject({ t: 'reply', id: 7, ok: false });
      expect(String((replies[0] as { error?: string }).error)).toMatch(/permission_denied: geometry\.(query|kernel)/);
      expect(bbox).not.toHaveBeenCalled();
      expect(unionK).not.toHaveBeenCalled();
      host.stop();
      void call.catch(() => undefined);
    }
  });

  it('porta forjada com geometry.query e sem geometry.kernel nega apenas o kernel', async () => {
    const replies: HostToWorker[] = [];
    const w: WorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage: (m) => {
        const msg = m as HostToWorker;
        if (msg.t === 'load') setTimeout(() => w.onmessage?.({ data: { t: 'loaded', ok: true, exports: ['x'] } }), 0);
        else if (msg.t === 'call') {
          setTimeout(() => w.onmessage?.({ data: { t: 'port', id: 9, method: 'geometry.kernel.union', args: [square(0, 0, 1, 1), square(1, 0, 1, 1)] } satisfies WorkerToHost }), 0);
        } else if (msg.t === 'reply') replies.push(msg);
      },
      terminate: () => undefined,
    };
    const unionK = vi.fn(() => []);
    const host = new ScriptHost({
      pluginId: 'dev.teste.forja2',
      code: 'export function x() { return 1; }',
      limits: { timeoutMs: 500, memoryMiB: 64, maxCommandsPerAction: 500 },
      grants: ['model.read', CAP_GEOMETRY_QUERY],
      ports: { geometryKernelUnion: unionK },
      createWorker: () => w,
      log: () => undefined,
      onFailed: () => undefined,
    });
    const call = host.call('x', []);
    void call.catch(() => undefined);
    const until = Date.now() + 500;
    while (replies.length === 0 && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
    expect(replies[0]).toMatchObject({ t: 'reply', id: 9, ok: false, error: 'permission_denied: geometry.kernel' });
    expect(unionK).not.toHaveBeenCalled();
    host.stop();
    void call.catch(() => undefined);
  });
});
