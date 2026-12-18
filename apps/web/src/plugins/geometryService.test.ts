/**
 * Plataforma (docs/plugins/11): serviço host de geometria (`ctx.geometry`) — consultas espaciais sobre a cena
 * tesselada, faces paramétricas, kernel 2D (`@hestia/geom`) e integração no runtime/Worker em memória.
 */
import { createZip } from '@hestia/io';
import { KernelV1Pendente, v2 } from '@hestia/geom';
import { applyCommand, createEmptyProject, PluginIdIssuer, ProjectStore } from '@hestia/model';
import {
  ContributionRegistry,
  installWorkerRuntime,
  type GeometryMultiPolygon,
  type SceneContent,
  type SceneEntity,
  type SceneMesh,
  type WorkerLike,
} from '@hestia/plugin-api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createModelPort, setPluginInfoResolver } from './appModelPort.ts';
import { createGeometryService } from './geometryService.ts';
import { KvPackageStore, MemoryKv } from './supStore.ts';
import { SupplementRuntime } from './supRuntime.ts';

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

function mesh(positions: number[], indices: number[], hash: string): SceneMesh {
  return {
    vertexCount: positions.length / 3,
    indexCount: indices.length,
    positions,
    indices,
    groups: [{ start: 0, count: indices.length, materialId: null }],
    hash,
  };
}

function entity(id: string, m: SceneMesh | null, over: Partial<SceneEntity> = {}): SceneEntity {
  return {
    id,
    kind: 'slab',
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mesh: m,
    visible: true,
    ...over,
  };
}

function fakeScene(): SceneContent {
  const tri = mesh([0, 0, 0, 2, 0, 0, 0, 2, 0], [0, 1, 2], 'HSM1:tri');
  const mid = mesh([0, 0, 2, 2, 0, 2, 0, 2, 2], [0, 1, 2], 'HSM1:mid');
  const far = mesh([10, 0, 5, 12, 0, 5, 10, 2, 5], [0, 1, 2], 'HSM1:far');
  return {
    projectName: 'Teste',
    entities: [
      entity('tri', tri, { kind: 'wall' }),
      entity('mid', mid),
      entity('far', far),
      entity('nomesh', null),
    ],
    materials: [],
    textures: [],
  };
}

describe('geometryService: consultas espaciais', () => {
  it('bbox: todas as entidades com malha ou lista de ids; devolve cópia', () => {
    const svc = createGeometryService({ getScene: fakeScene });
    const all = svc.bbox();
    expect(all).toEqual({
      tri: { min: [0, 0, 0], max: [2, 2, 0] },
      mid: { min: [0, 0, 2], max: [2, 2, 2] },
      far: { min: [10, 0, 5], max: [12, 2, 5] },
    });
    expect(all.nomesh).toBeUndefined();
    const some = svc.bbox(['far', 'tri', 'nomesh', 'nao-existe']);
    expect(some).toEqual({
      far: { min: [10, 0, 5], max: [12, 2, 5] },
      tri: { min: [0, 0, 0], max: [2, 2, 0] },
    });
    expect(svc.bbox([])).toEqual({});
    // Cópia: alterar o retorno não contamina o cache nem a cena.
    (all.tri as { min: number[] }).min[0] = 99;
    expect(svc.bbox(['tri']).tri!.min).toEqual([0, 0, 0]);
    expect(() => svc.bbox([''])).toThrow(/inválido/);
  });

  it('mesh: cópia profunda da malha em coordenadas de mundo, ou null', () => {
    const svc = createGeometryService({ getScene: fakeScene });
    const m = svc.mesh('tri');
    expect(m).toEqual(mesh([0, 0, 0, 2, 0, 0, 0, 2, 0], [0, 1, 2], 'HSM1:tri'));
    expect(m).not.toBe(svc.mesh('tri'));
    m!.positions[0] = 42;
    m!.indices.push(1, 2);
    expect(svc.mesh('tri')!.positions[0]).toBe(0);
    expect(svc.mesh('tri')!.indices).toEqual([0, 1, 2]);
    expect(svc.mesh('nomesh')).toBeNull();
    expect(svc.mesh('nao-existe')).toBeNull();
  });

  it('inBox: ids com bbox que intersecta a caixa (inclusive), em ordem estável', () => {
    const svc = createGeometryService({ getScene: fakeScene });
    expect(svc.inBox([0, 0, -1], [1, 1, 2])).toEqual(['mid', 'tri']);
    expect(svc.inBox([0, 0, -1], [1, 1, 1])).toEqual(['tri']);
    expect(svc.inBox([2, 2, 0], [2, 2, 2])).toEqual(['mid', 'tri']);
    expect(svc.inBox([11, 0, 5], [13, 3, 6])).toEqual(['far']);
    expect(svc.inBox([5, 5, 5], [6, 6, 6])).toEqual([]);
    expect(() => svc.inBox([2, 0, 0], [1, 1, 1])).toThrow(/caixa inválida/);
  });

  it('raycast: acerta o triângulo mais próximo, normaliza a direção, ignora atrás e respeita maxDistance', () => {
    const svc = createGeometryService({ getScene: fakeScene });
    // De baixo para cima: acerta `tri` em z=0; `mid` em z=2 está mais longe.
    expect(svc.raycast([0.5, 0.5, -1], [0, 0, 1])).toEqual({
      elementId: 'tri',
      distance: 1,
      point: [0.5, 0.5, 0],
      faceIndex: 0,
    });
    // Direção não unitária é normalizada: distância continua em metros.
    expect(svc.raycast([0.5, 0.5, -1], [0, 0, 2])).toMatchObject({ elementId: 'tri', distance: 1 });
    // De cima para baixo pega `mid` (z=2) antes de `tri` (z=0); face dupla.
    expect(svc.raycast([0.5, 0.5, 5], [0, 0, -1])).toEqual({
      elementId: 'mid',
      distance: 3,
      point: [0.5, 0.5, 2],
      faceIndex: 0,
    });
    // Atrás da origem (t < 0) é ignorado.
    expect(svc.raycast([0.5, 0.5, -1], [0, 0, -1])).toBeNull();
    // Fora do triângulo (x+y > 2) não acerta nada.
    expect(svc.raycast([1.8, 1.8, -1], [0, 0, 1])).toBeNull();
    // maxDistance limita o alcance.
    expect(svc.raycast([0.5, 0.5, -1], [0, 0, 1], { maxDistance: 0.5 })).toBeNull();
    expect(svc.raycast([0.5, 0.5, -1], [0, 0, 1], { maxDistance: 1 })).toMatchObject({ elementId: 'tri', distance: 1 });
    expect(() => svc.raycast([0, 0, 0], [0, 0, 0])).toThrow(/vetor nulo/);
    expect(() => svc.raycast([0, 0, 0], [0, 0, 1], { maxDistance: -1 })).toThrow(/maxDistance inválido/);
  });

  it('faces paramétricas (opcionais): faceList e face via projeto injetado', () => {
    const p = createEmptyProject('pt');
    applyCommand(p, {
      type: 'addWall',
      wall: {
        id: 'w1',
        kind: 'wall',
        typeId: 'wt_alv14',
        levelId: 'lv_0',
        a: v2(0, 0),
        b: v2(4, 0),
        baseOffset: 0,
        topLevelId: null,
        height: 2.8,
        topOffset: 0,
        locationLine: 'wallCenter',
        flipped: false,
        noJoinStart: false,
        noJoinEnd: false,
        joinStart: { kind: 'butt', flip: false },
        joinEnd: { kind: 'butt', flip: false },
        sag: 0,
        topProfile: null,
        mark: '',
        comments: '',
      },
    });
    const semProjeto = createGeometryService({ getScene: fakeScene });
    expect(semProjeto.faceList).toBeUndefined();
    expect(semProjeto.face).toBeUndefined();

    const svc = createGeometryService({ getScene: fakeScene, getProject: () => p });
    const faces = svc.faceList!('w1');
    expect(faces.map((f) => f.face)).toEqual(expect.arrayContaining(['sideExt', 'sideInt', 'endA', 'endB', 'top', 'bottom']));
    expect(svc.faceList!('nao-existe')).toEqual([]);
    const face = svc.face!('w1', 'sideExt');
    expect(face).toMatchObject({ elementId: 'w1', elementKind: 'wall', face: 'sideExt', layer: 'all', height: 2.8, openings: [] });
    expect(face!.width).toBeGreaterThan(0);
    expect(Array.isArray(face!.boundary)).toBe(true);
    expect(face!.boundary[0]![0]!.length).toBeGreaterThanOrEqual(3);
    expect(face!.boundary[0]![0]![0]!.length).toBe(2);
    expect(svc.face!('w1', 'sideExt', 0)).toMatchObject({ layer: 0 });
    expect(svc.face!('w1', 'face-inexistente')).toBeNull();
    expect(svc.face!('nao-existe', 'sideExt')).toBeNull();
  });
});

describe('geometryService: kernel 2D (`@hestia/geom`)', () => {
  it('union, difference, intersection, offset, closeGaps e area com quadrados e furo', () => {
    const svc = createGeometryService({ getScene: fakeScene });
    const a = square(0, 0, 2, 2);
    const b = square(1, 0, 2, 2);

    expect(svc.kernel.area(a)).toBeCloseTo(4, 6);
    const u = svc.kernel.union(a, b);
    expect(svc.kernel.area(u)).toBeCloseTo(6, 6);
    const inter = svc.kernel.intersection(a, b);
    expect(svc.kernel.area(inter)).toBeCloseTo(2, 6);
    const diff = svc.kernel.difference(a, b);
    expect(svc.kernel.area(diff)).toBeCloseTo(2, 6);

    // Furo: quadrado 4×4 menos quadrado 2×2 no centro = 12.
    const outer = square(0, 0, 4, 4);
    const hole = square(1, 1, 2, 2);
    const withHole = svc.kernel.difference(outer, hole);
    expect(svc.kernel.area(withHole)).toBeCloseTo(12, 6);
    expect(withHole[0]!.length).toBe(2);

    // Offset positivo cresce o quadrado 2×2 para 3×3.
    const grown = svc.kernel.offset(a, 0.5);
    expect(svc.kernel.area(grown)).toBeCloseTo(9, 5);
    const shrunk = svc.kernel.offset(a, -0.5);
    expect(svc.kernel.area(shrunk)).toBeCloseTo(1, 5);

    // closeGaps é estável em um quadrado bem fechado.
    const closed = svc.kernel.closeGaps(a);
    expect(svc.kernel.area(closed)).toBeCloseTo(4, 6);
    const closedEps = svc.kernel.closeGaps(a, 0.001);
    expect(svc.kernel.area(closedEps)).toBeCloseTo(4, 6);
  });

  it('valida operandos antes do kernel e propaga erro do kernel com mensagem clara', () => {
    const unionSpy = vi.fn((a: GeometryMultiPolygon, _b: GeometryMultiPolygon) => a);
    const svc = createGeometryService({
      getScene: fakeScene,
      kernel: {
        union: (a, b) => {
          unionSpy(a, b);
          return a;
        },
      },
    });
    expect(svc.kernel.union(square(0, 0, 1, 1), square(1, 0, 1, 1))).toEqual(square(0, 0, 1, 1));
    expect(unionSpy).toHaveBeenCalledTimes(1);
    expect(() => svc.kernel.union([[[[0, 0]]]], square(0, 0, 1, 1))).toThrow(/menos de 3 pontos/);
    expect(unionSpy).toHaveBeenCalledTimes(1);
    expect(() => svc.kernel.offset(square(0, 0, 1, 1), Number.NaN)).toThrow(/deslocamento inválido/);
    expect(() => svc.kernel.area([[[[0, 0], [1, Number.POSITIVE_INFINITY], [1, 1]]]])).toThrow(/finitos/);

    const falha = createGeometryService({
      getScene: fakeScene,
      kernel: {
        union: () => {
          throw new KernelV1Pendente('union');
        },
        area: () => Number.NaN,
      },
    });
    const err = (() => {
      try {
        falha.kernel.union(square(0, 0, 1, 1), square(1, 0, 1, 1));
        return null;
      } catch (e) {
        return e as Error;
      }
    })();
    expect(err).not.toBeNull();
    expect(err!.message).toMatch(/geometry\.kernel\.union:/);
    expect(err!.message).toMatch(/wasm ainda não carregou/);
    expect(err!.name).toBe('KernelV1Pendente');
    expect(() => falha.kernel.area(square(0, 0, 1, 1))).toThrow(/área não finita/);
  });

  it('serviço injetado no app (padrão) e resultado validado como MultiPolygon', () => {
    const svc = createGeometryService({
      getScene: fakeScene,
      kernel: {
        intersection: () => [[[[0, 0], [1, 0], [1, 1]]]] as GeometryMultiPolygon,
      },
    });
    expect(svc.kernel.intersection(square(0, 0, 2, 2), square(0, 0, 2, 2))).toEqual([[[[0, 0], [1, 0], [1, 1]]]]);
    const bad = createGeometryService({
      getScene: fakeScene,
      kernel: { union: () => [[[[0, 0]]]] as unknown as GeometryMultiPolygon },
    });
    expect(() => bad.kernel.union(square(0, 0, 1, 1), square(1, 0, 1, 1))).toThrow(/resultado do kernel|menos de 3 pontos/);
  });
});

// ---- integração: runtime de suplementos + Worker em memória ----

function inMemoryWorker(): WorkerLike {
  const scope = { postMessage: (_m: unknown) => undefined, onmessage: null as ((e: { data: unknown }) => void) | null };
  let dead = false;
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => {
      if (!dead) setTimeout(() => scope.onmessage?.({ data: m }), 0);
    },
    terminate: () => {
      dead = true;
    },
  };
  scope.postMessage = (m) => {
    if (!dead) setTimeout(() => w.onmessage?.({ data: m }), 0);
  };
  installWorkerRuntime(scope, {
    loadModule: (code) =>
      import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as Promise<Record<string, unknown>>,
  });
  return w;
}

function pkgBytes(manifest: Record<string, unknown>, files: Record<string, string | Uint8Array>): Uint8Array {
  return createZip([
    { path: 'manifest.json', data: JSON.stringify(manifest) },
    ...Object.entries(files).map(([path, data]) => ({ path, data })),
  ]);
}

function makeRuntime(scene: SceneContent) {
  const store = new ProjectStore(createEmptyProject());
  const issuer = new PluginIdIssuer();
  const { model, data } = createModelPort(() => store, issuer);
  const registry = new ContributionRegistry();
  const rt = new SupplementRuntime({
    store: new KvPackageStore(new MemoryKv()),
    createWorker: () => inMemoryWorker(),
    registry,
    model,
    data,
    geometry: createGeometryService({ getScene: () => scene }),
    modelIssuer: issuer,
    setInfoResolver: setPluginInfoResolver,
    defer: (fn) => fn(),
  });
  return { rt };
}

const scriptCode = `export async function medir(ctx) {
  if (!ctx.geometry) return { erro: 'sem-geometria' };
  const bb = await ctx.geometry.bbox(['tri']);
  const ids = await ctx.geometry.inBox([0, 0, -1], [1, 1, 1]);
  const hit = await ctx.geometry.raycast([0.5, 0.5, -1], [0, 0, 1]);
  const m = await ctx.geometry.mesh('tri');
  if (!ctx.geometry.kernel) return { bb, ids, hit, verts: m ? m.vertexCount : null, kernel: false };
  const a = [[[[0, 0], [2, 0], [2, 2], [0, 2]]]];
  const b = [[[[1, 0], [3, 0], [3, 2], [1, 2]]]];
  const u = await ctx.geometry.kernel.union(a, b);
  const d = await ctx.geometry.kernel.difference(a, b);
  const area = await ctx.geometry.kernel.area(u);
  const diffArea = await ctx.geometry.kernel.area(d);
  const off = await ctx.geometry.kernel.offset(a, 0.5);
  const offArea = await ctx.geometry.kernel.area(off);
  return { bb, ids, hit, verts: m ? m.vertexCount : null, kernel: true, area, diffArea, offArea };
}
export async function temGeometria(ctx) {
  return { geometria: !!ctx.geometry, kernel: !!(ctx.geometry && ctx.geometry.kernel) };
}`;

afterEach(() => {
  setPluginInfoResolver((p) => ({ name: p, dataSchema: 1, version: '' }));
});

describe('geometry: integração no Worker/runtime', () => {
  it('script usa ctx.geometry.bbox/inBox/raycast/mesh e ctx.geometry.kernel.union/difference/offset/area', async () => {
    const { rt } = makeRuntime(fakeScene());
    const manifest = {
      manifestVersion: 2,
      id: 'dev.teste.geom',
      name: 'Geometria',
      version: '1.0.0',
      hestiaApi: '1.0',
      runtime: 'script',
      entry: 'main.js',
      capabilities: ['model.read', 'geometry.query', 'geometry.kernel'],
      limits: { timeoutMs: 5000, memoryMiB: 64 },
    };
    const bytes = pkgBytes(manifest, { 'main.js': scriptCode });
    expect((await rt.install({ kind: 'package', bytes })).ok).toBe(true);
    expect(await rt.approve('dev.teste.geom', manifest.capabilities)).toEqual({ ok: true, state: 'active' });
    const r = await rt.runHandler('dev.teste.geom', 'medir');
    expect(r).toMatchObject({
      ok: true,
      value: {
        bb: { tri: { min: [0, 0, 0], max: [2, 2, 0] } },
        ids: ['tri'],
        hit: { elementId: 'tri', distance: 1, point: [0.5, 0.5, 0], faceIndex: 0 },
        verts: 3,
        kernel: true,
        area: 6,
        diffArea: 2,
        offArea: 9,
      },
    });
  });

  it('sem geometry.query ctx.geometry não existe; com query e sem kernel o namespace de kernel não existe', async () => {
    const { rt } = makeRuntime(fakeScene());
    const base = {
      manifestVersion: 2,
      name: 'Geom',
      version: '1.0.0',
      hestiaApi: '1.0',
      runtime: 'script',
      entry: 'main.js',
    };
    const semQuery = { ...base, id: 'dev.teste.geom.sem', capabilities: ['model.read'] };
    const soQuery = { ...base, id: 'dev.teste.geom.query', capabilities: ['model.read', 'geometry.query'] };
    for (const m of [semQuery, soQuery]) {
      expect((await rt.install({ kind: 'package', bytes: pkgBytes(m, { 'main.js': scriptCode }) })).ok).toBe(true);
      expect(await rt.approve(m.id, m.capabilities)).toEqual({ ok: true, state: 'active' });
    }
    expect(await rt.runHandler('dev.teste.geom.sem', 'medir')).toEqual({ ok: true, value: { erro: 'sem-geometria' } });
    expect(await rt.runHandler('dev.teste.geom.sem', 'temGeometria')).toEqual({ ok: true, value: { geometria: false, kernel: false } });
    expect(await rt.runHandler('dev.teste.geom.query', 'temGeometria')).toEqual({ ok: true, value: { geometria: true, kernel: false } });
    // Com query e sem kernel, o handler ainda consegue ler bbox/raycast/mesh, mas não kernel.
    const r = await rt.runHandler('dev.teste.geom.query', 'medir');
    expect(r).toMatchObject({
      ok: true,
      value: {
        bb: { tri: { min: [0, 0, 0], max: [2, 2, 0] } },
        verts: 3,
        kernel: false,
      },
    });
  });
});
