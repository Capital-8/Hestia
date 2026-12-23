import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  carregarVista3dWasm,
  criarCenaVista3dWasm,
  destruirCenaVista3dWasm,
  raycastLoteVista3dWasm,
} from '@hestia/geom';
import {
  createEmptyProject,
  makeView3DPoint,
  makeWall,
  type Project,
  type SheetViewport,
  type SheetView3DCamera,
} from '@hestia/model';
import { buildTriBvh, raycastTriBvh } from '../model3d/triBvh.ts';
import {
  construirVetoresVista3d,
  estatisticasVista3d,
  vista3dPartsDeVetores,
  zerarEstatisticasVista3d,
} from './vista3d.ts';

const CAM = (over: Partial<SheetView3DCamera> = {}): SheetView3DCamera => ({
  azimuth: -Math.PI / 2,
  elevation: 0.25,
  distance: 10,
  target: { x: 2, y: 1.5, z: 1.5 },
  ortho: true,
  ...over,
});

const VP = (over: Partial<SheetViewport> = {}): SheetViewport => ({
  id: 'v3',
  view: { kind: '3d' },
  at: { x: 20, y: 20 },
  size: { w: 180, h: 120 },
  scale: 100,
  ...over,
});

function casa(): Project {
  const p = createEmptyProject();
  const pts = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ];
  const lados: Array<[string, number, number]> = [
    ['a', 0, 1],
    ['b', 1, 2],
    ['c', 2, 3],
    ['d', 3, 0],
  ];
  let order = 1;
  for (const [id, i, j] of lados) {
    const w = makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: pts[i]!, b: pts[j]! });
    p.elements[w.id] = { ...w, order: order++ };
  }
  p.nextOrder = order;
  return p;
}

function comPonto(p: Project, camera: SheetView3DCamera): Project {
  const ponto = makeView3DPoint(camera, 'P');
  return { ...p, view3dPoints: [ponto] };
}

function medirParidadeSegmentos(
  a: Array<{ pts: Array<{ x: number; y: number }> }>,
  b: Array<{ pts: Array<{ x: number; y: number }> }>,
): void {
  expect(b.length).toBe(a.length);
  let maxDiff = 0;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i]!.pts;
    const pb = b[i]!.pts;
    expect(pb.length).toBe(pa.length);
    for (let k = 0; k < pa.length; k++) {
      maxDiff = Math.max(maxDiff, Math.abs(pa[k]!.x - pb[k]!.x), Math.abs(pa[k]!.y - pb[k]!.y));
    }
  }
  expect(maxDiff).toBeLessThan(0.01);
}

describe('paridade vista 3D e BVH (TypeScript vs Rust/Wasm)', () => {
  beforeAll(async () => {
    const wasm = readFileSync(new URL('../../../geom/assets/geom_wasm.wasm', import.meta.url));
    const ok = await carregarVista3dWasm(wasm);
    expect(ok).toBe(true);
  });

  it('raycastLoteVista3dWasm bate com raycastTriBvh em distâncias, faces e casos degenerados', () => {
    const pos = new Float32Array([
      // Parede 1
      0, 0, 0, 4, 0, 0, 4, 0, 3, 0, 0, 3,
      // Parede 2 atrás
      0, 2, 0, 4, 2, 0, 4, 2, 3, 0, 2, 3,
      // Triângulo degenerado (área zero)
      1, 1, 1, 2, 1, 1, 3, 1, 1,
    ]);
    const idx = new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10]);
    const bvhTs = buildTriBvh(pos, idx);
    const cena = criarCenaVista3dWasm(pos, idx, new Float32Array(0));
    expect(cena).not.toBeNull();
    try {
      const raios: number[] = [];
      for (let i = 0; i < 40; i++) {
        const x = -0.5 + (i % 8) * 0.7;
        const z = -0.3 + Math.floor(i / 8) * 0.8;
        raios.push(x, -3, z, 0, 1, 0, 20);
      }
      // Raio curto que não alcança a parede
      raios.push(2, -3, 1.5, 0, 1, 0, 1.0);
      // Raio diagonal
      raios.push(-1, -1, 0.5, 0.70710678, 0.70710678, 0, 20);
      // Raio apontando para o triângulo degenerado
      raios.push(2, 0.5, 1, 0, 1, 0, 5);

      const n = raios.length / 7;
      const resWasm = raycastLoteVista3dWasm(cena!.handle, Float64Array.from(raios));
      expect(resWasm).not.toBeNull();

      let hitsTs = 0;
      const ray = new THREE.Ray();
      for (let i = 0; i < n; i++) {
        const o = i * 7;
        ray.origin.set(raios[o]!, raios[o + 1]!, raios[o + 2]!);
        ray.direction.set(raios[o + 3]!, raios[o + 4]!, raios[o + 5]!);
        const hTs = raycastTriBvh(bvhTs, ray, raios[o + 6]!, THREE.DoubleSide);
        const dW = resWasm!.dists[i]!;
        const fW = resWasm!.faces[i]!;
        if (hTs === null) {
          expect(fW).toBe(-1);
          expect(dW).toBe(-1);
        } else {
          hitsTs++;
          expect(fW).toBe(hTs.faceIndex);
          expect(Math.abs(dW - hTs.distance)).toBeLessThan(1e-4);
        }
      }
      expect(resWasm!.hits).toBe(hitsTs);
    } finally {
      destruirCenaVista3dWasm(cena!.handle);
    }
  });

  it('linhas ocultas em ortogonal e perspectiva batem entre TS e Rust', () => {
    const base = casa();
    const vetores = construirVetoresVista3d(base)!;
    expect(vetores.triangleIndices.length).toBeGreaterThan(0);

    for (const cam of [
      CAM({ ortho: true, azimuth: -Math.PI / 2, elevation: 0 }),
      CAM({ ortho: true, azimuth: -Math.PI / 4, elevation: 0.45 }),
      CAM({ ortho: false, azimuth: -Math.PI / 3, elevation: 0.35, distance: 8 }),
      // Câmera próxima: força recorte no plano próximo/quadro com caminhos visíveis
      CAM({ ortho: false, azimuth: -Math.PI / 2, elevation: 0.15, distance: 5.5, target: { x: 2, y: 1.5, z: 1.5 } }),
    ]) {
      const p = comPonto(base, cam);
      const ponto = p.view3dPoints![0]!;
      const vp = VP({ view: { kind: '3d', pointId: ponto.id } });
      const ts = vista3dPartsDeVetores(
        { ...vetores, box: vetores.box.clone() },
        p,
        vp,
        true,
      );
      const rs = vista3dPartsDeVetores(
        { ...vetores, box: vetores.box.clone() },
        p,
        vp,
        false,
      );
      expect(rs.paths.length).toBeGreaterThan(0);
      medirParidadeSegmentos(ts.paths, rs.paths);
    }
  });

  it('modelo maior que o quadro é enquadrado igual no TS e no caminho Rust', () => {
    const base = casa();
    const vetores = construirVetoresVista3d(base)!;
    // Câmera salva bem perto do centro: o modelo não cabe no quadro e `enquadrarNoQuadro` precisa afastá-la.
    for (const ortho of [false, true]) {
      const cam = CAM({ ortho, distance: 4, target: { x: 2, y: 1.5, z: 1.5 } });
      const p = comPonto(base, cam);
      const ponto = p.view3dPoints![0]!;
      const vp = VP({ view: { kind: '3d', pointId: ponto.id }, size: { w: 90, h: 120 } });
      const ts = vista3dPartsDeVetores({ ...vetores, box: vetores.box.clone() }, p, vp, true);
      const rs = vista3dPartsDeVetores({ ...vetores, box: vetores.box.clone() }, p, vp, false);
      expect(rs.paths.length).toBeGreaterThan(0);
      medirParidadeSegmentos(ts.paths, rs.paths);
    }
  });

  it('lida com cena vazia e deduplica arestas invertidas exatamente como o TS', () => {
    const vazio = {
      trianglePositions: new Float32Array(0),
      triangleIndices: new Uint32Array(0),
      edges: new Float32Array(0),
      box: new THREE.Box3(),
    };
    const p = createEmptyProject();
    expect(vista3dPartsDeVetores(vazio, p, VP(), false).paths).toEqual([]);

    const vetores = construirVetoresVista3d(casa())!;
    const dobradas = new Float32Array(vetores.edges.length * 2);
    dobradas.set(vetores.edges, 0);
    // Inverte a ordem das pontas de cada aresta na segunda metade.
    const nSegs = Math.floor(vetores.edges.length / 6);
    for (let s = 0; s < nSegs; s++) {
      const o = s * 6;
      const d = vetores.edges.length + o;
      dobradas[d] = vetores.edges[o + 3]!;
      dobradas[d + 1] = vetores.edges[o + 4]!;
      dobradas[d + 2] = vetores.edges[o + 5]!;
      dobradas[d + 3] = vetores.edges[o]!;
      dobradas[d + 4] = vetores.edges[o + 1]!;
      dobradas[d + 5] = vetores.edges[o + 2]!;
    }
    zerarEstatisticasVista3d();
    const rs = vista3dPartsDeVetores({ ...vetores, edges: dobradas, box: vetores.box.clone() }, casa(), VP(), false);
    const sRs = estatisticasVista3d();
    zerarEstatisticasVista3d();
    const ts = vista3dPartsDeVetores({ ...vetores, edges: dobradas, box: vetores.box.clone() }, casa(), VP(), true);
    const sTs = estatisticasVista3d();

    expect(sRs.arestasEntrada).toBe(sTs.arestasEntrada);
    expect(sRs.arestasSaida).toBe(sTs.arestasSaida);
    medirParidadeSegmentos(ts.paths, rs.paths);
  });
});
