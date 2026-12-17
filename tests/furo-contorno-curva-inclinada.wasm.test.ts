/**
 * Furo por contorno (Rust real) em parede em arco e inclinada: o furo do sólido tem de ficar no mesmo lugar e com a mesma largura
 * do caixilho do 3D (largura tangencial constante, `x / R_z`) e CENTRADO no vão. O cortador radial escalava o `x` inteiro por
 * `R / R_z` em vez de só a distância ao centro do vão: o furo saía deslocado de `offset·(R/R_z − 1)` (23 cm numa parede de R = 5 a
 * 10°) e a janela em arco ficava solta dentro dele.
 *
 * Roda só em `npm run test:wasm`; sem o wasm, é pulado.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Layer, type Opening, type Project } from '@hestia/model';
import { outline } from '@hestia/model/src/openingShape.ts';
import { arcFromSagitta, arcPointAt } from '@hestia/geom';
import { definirClienteFuroContorno, frameOfWall, instalarClienteFuroReal, openingGeometry, resolveLevel } from '../packages/engine/src/index.ts';
import { clearWallLayerCache } from '../packages/render/src/index.ts';
import { wallLayerSolid } from '../packages/render/src/model3d/solids.ts';
import { caminhoDoWasm } from '../packages/geom/src/kernel/caminhoWasm.ts';

const caminho = caminhoDoWasm();
const bytes = existsSync(caminho) ? readFileSync(caminho) : null;
const camada: Layer = { function: 'structure', materialId: 'mat_concreto', thickness: 0.2, wraps: false };

function proj(sag: number, tilt: number): Project {
  const base = createEmptyProject();
  base.wallTypes.wt_t = { ...base.wallTypes.wt_alv14!, id: 'wt_t', name: 'T', code: 'T', layers: [camada] };
  base.openingTypes.ot_a = { ...base.openingTypes.ot_j120!, id: 'ot_a', width: 1.4, height: 1.6, sill: 0.9, shape: { kind: 'segmental', width: 1.4, height: 1.6, rise: 0.3 }, leaves: 1 };
  const s = new ProjectStore(base);
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_t', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, tilt, sag }) });
  s.exec({ type: 'addOpening', opening: { id: 'o1', kind: 'window', typeId: 'ot_a', hostId: 'w1', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening });
  return s.project;
}

describe.skipIf(!bytes)('furo por contorno em parede em arco e inclinada: posição e largura do furo (Rust real)', () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    await instalarClienteFuroReal(bytes as Uint8Array);
  });
  afterAll(() => {
    definirClienteFuroContorno(null);
    clearWallLayerCache();
  });

  it.each([[1, 10], [1.5, 15], [1, -10], [-1.5, -15], [0.6, 5]])('sag %f / tilt %f: os vértices do furo estão onde o caixilho os espera (corda de 1 cm, tolerância 6 mm)', (sag, tilt) => {
    const p = proj(sag, tilt);
    const o = p.elements.o1 as Opening;
    const rw = resolveLevel(p, 'lv_0').walls.w1!;
    expect(openingGeometry(p, o, frameOfWall(p, 'w1')!).tiltPlane).toBe('inclinado');
    expect(rw.furosContorno).toHaveLength(1);
    const V: number[][] = [];
    for (const l of rw.layers) {
      const b = wallLayerSolid(rw, l);
      for (let i = 0; i < b.positions.length; i += 3) V.push([b.positions[i]!, b.positions[i + 1]!, b.positions[i + 2]!]);
    }
    const w = p.elements.w1 as { a: { x: number; y: number }; b: { x: number; y: number } };
    const arc = arcFromSagitta(w.a, w.b, sag)!;
    const th = (tilt * Math.PI) / 180;
    const tn = Math.tan(th), cs = Math.cos(th), sn = Math.sin(th);
    const t = p.openingTypes.ot_a!;
    const P0 = arcPointAt(arc, o.offset, 0);
    const a0 = Math.atan2(P0.y - arc.center.y, P0.x - arc.center.x);
    const sRef = (rw.sLo + rw.sHi) / 2;
    let pior = 0;
    for (const [x, z] of outline(t.shape!)) {
      for (const s of [rw.sLo, rw.sHi]) {
        const zw = t.sill + z * cs - (s - sRef) * sn; // cortador cisalhado perpendicular às faces
        const rz = arc.radius + arc.k * zw * tn; // raio do cone nessa cota
        const ang = a0 + (x / rz) * -arc.k;
        const rho = rz + (arc.k * s) / cs;
        const q = [arc.center.x + Math.cos(ang) * rho, arc.center.y + Math.sin(ang) * rho, zw];
        let m = Infinity;
        for (const v of V) m = Math.min(m, Math.hypot(v[0]! - q[0]!, v[1]! - q[1]!, v[2]! - q[2]!));
        pior = Math.max(pior, m);
      }
    }
    expect(pior).toBeLessThan(0.006);
  });
});
