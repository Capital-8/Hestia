import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { frameOfWall, openingGeometry, openingPlaneIssues } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeWall, view3dOf, type Layer, type Opening, type Project } from '@hestia/model';
import { outline } from '@hestia/model/src/openingShape.ts';
import { arcFromSagitta, arcPointAt } from '@hestia/geom';
import { caixasEPrismasDaAbertura, type AberturaEmCaixas } from './aberturas3d.ts';

/*
 * (0.3.0, esquadria curva) mesmo método do encaixeCurva3d.test.ts, agora com a esquadria varrida ao longo do arco: folga ≤ 1 mm
 * também na parede curva e na curva e inclinada.
 * Encaixe da esquadria no furo (FURO-INCLINADO §8). Mede a maior folga, em metros, entre o contorno do furo na superfície média
 * da parede e as arestas do caixilho (folha, batente e vidro). O furo é reconstruído sem o kernel: cada ponto do contorno
 * comprimido (x do vão, z) vai ao arco no comprimento `offset + x`, com o alargamento do cone do tiltMap (R_z = R + k·z·tanθ).
 * Limites: reta inclinada e curva vertical (referência) e curva inclinada (a meta de 1 mm ainda não é atingida; ver relatório).
 */
const camada: Layer = { function: 'structure', materialId: 'mat_concreto', thickness: 0.2, wraps: false };

function proj(sag: number, tilt: number, tipo: 'janela' | 'arco' | 'porta'): Project {
  const base = createEmptyProject();
  base.wallTypes.wt_t = { ...base.wallTypes.wt_alv14!, id: 'wt_t', name: 'T', code: 'T', layers: [camada] };
  const tipos = {
    janela: { id: 'ot_c', kind: 'window' as const, sill: 1.1, shape: { kind: 'circle' as const, width: 0.8, height: 0.8 }, w: 0.8, h: 0.8 },
    arco: { id: 'ot_a', kind: 'window' as const, sill: 0.9, shape: { kind: 'segmental' as const, width: 1.4, height: 1.6, rise: 0.3 }, w: 1.4, h: 1.6 },
    porta: { id: 'ot_p', kind: 'door' as const, sill: 0, shape: { kind: 'round' as const, width: 0.9, height: 2.1 }, w: 0.9, h: 2.1 },
  }[tipo];
  base.openingTypes[tipos.id] = { ...base.openingTypes.ot_j120!, id: tipos.id, width: tipos.w, height: tipos.h, sill: tipos.sill, shape: tipos.shape, leaves: tipo === 'porta' ? 1 : 2 };
  const s = new ProjectStore(base);
  const wall = makeWall({ id: 'w1', typeId: 'wt_t', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, ...(tilt ? { tilt } : {}), ...(sag ? { sag } : {}) });
  s.exec({ type: 'addWall', wall });
  s.exec({ type: 'addOpening', opening: { id: 'o1', kind: tipos.kind, typeId: tipos.id, hostId: 'w1', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening });
  return s.project;
}

/** Arestas (segmentos) dos triângulos do caixilho, em mundo (caixas unitárias e prismas). */
function arestasDaEsquadria(a: AberturaEmCaixas): Array<[THREE.Vector3, THREE.Vector3]> {
  const out: Array<[THREE.Vector3, THREE.Vector3]> = [];
  const tri = (pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, idx: ArrayLike<number> | null, m: THREE.Matrix4 | null) => {
    const n = idx ? idx.length : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const v = [0, 1, 2].map((j) => {
        const k = idx ? idx[i + j]! : i + j;
        const q = new THREE.Vector3().fromBufferAttribute(pos, k);
        return m ? q.applyMatrix4(m) : q;
      });
      out.push([v[0]!, v[1]!], [v[1]!, v[2]!], [v[2]!, v[0]!]);
    }
  };
  const cubo = new THREE.BoxGeometry(1, 1, 1);
  for (const c of a.caixas) tri(cubo.getAttribute('position') as THREE.BufferAttribute, cubo.index ? cubo.index.array : null, new THREE.Matrix4().fromArray(c.matriz));
  for (const pr of a.prismas) tri(pr.geometry.getAttribute('position') as THREE.BufferAttribute, pr.geometry.index ? pr.geometry.index.array : null, null);
  return out;
}

/** Contorno do furo na superfície média (sem o kernel): ângulo x/R_z(z), com R_z = R + k·z·tanθ (largura tangencial constante). */
function contornoDoFuro(p: Project, o: Opening): THREE.Vector3[] {
  const w = p.elements.w1 as { a: { x: number; y: number }; b: { x: number; y: number }; tilt?: number; sag?: number };
  const th = ((w.tilt ?? 0) * Math.PI) / 180;
  const tn = Math.tan(th), cs = Math.cos(th);
  const t = p.openingTypes[o.typeId]!;
  const c = outline(t.shape!).map(([x, z]) => [x, z * cs] as [number, number]);
  const sill = o.sillOverride ?? t.sill;
  const arc = w.sag ? arcFromSagitta(w.a, w.b, w.sag) : null;
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const n = { x: -d.y, y: d.x };
  return c.map(([x, z]) => {
    const zz = sill + z;
    if (arc) {
      const rz = arc.radius + arc.k * zz * tn;
      const P0 = arcPointAt(arc, o.offset, 0);
      const dir0 = { x: (P0.x - arc.center.x) / arc.radius, y: (P0.y - arc.center.y) / arc.radius };
      const a0 = Math.atan2(dir0.y, dir0.x);
      const phi = (x / rz) * -arc.k;
      const ang = a0 + phi;
      return new THREE.Vector3(arc.center.x + Math.cos(ang) * rz, arc.center.y + Math.sin(ang) * rz, zz);
    }
    const along = o.offset + x;
    return new THREE.Vector3(w.a.x + d.x * along + n.x * zz * tn, w.a.y + d.y * along + n.y * zz * tn, zz);
  });
}

/** Maior folga, em metros: distância máxima (amostrada) do contorno do furo às arestas do caixilho. */
function folgaMaxima(p: Project, o: Opening, a: AberturaEmCaixas): number {
  const segs = arestasDaEsquadria(a).map(([s0, s1]) => [s0.x, s0.y, s0.z, s1.x - s0.x, s1.y - s0.y, s1.z - s0.z, Math.max((s1.x - s0.x) ** 2 + (s1.y - s0.y) ** 2 + (s1.z - s0.z) ** 2, 1e-18)] as const);
  let mx = 0;
  const contorno = contornoDoFuro(p, o);
  for (let i = 0; i < contorno.length; i += 3) {
    const q = contorno[i]!;
    let best = Infinity;
    for (const [x, y, z, dx, dy, dz, l2] of segs) {
      const u = Math.max(0, Math.min(1, ((q.x - x) * dx + (q.y - y) * dy + (q.z - z) * dz) / l2));
      best = Math.min(best, Math.hypot(q.x - x - dx * u, q.y - y - dy * u, q.z - z - dz * u));
    }
    mx = Math.max(mx, best);
  }
  return mx;
}

const CASOS: Array<[string, number, number]> = [
  ['curva vertical +1', 1, 0],
  ['curva vertical -1', -1, 0],
  ['curva inclinada +10 (sag +1)', 1, 10],
  ['curva inclinada -10 (sag -1)', -1, -10],
  ['curva inclinada +15 (sag +1)', 1, 15],
];

describe('encaixe da esquadria curva no furo: folga ≤ 1 mm', () => {
  for (const [nome, sag, tilt] of CASOS) {
    for (const tipo of ['janela', 'arco', 'porta'] as const) {
      it(`${nome}, ${tipo}`, () => {
        const p = proj(sag, tilt, tipo);
        const o = p.elements.o1 as Opening;
        const f = frameOfWall(p, 'w1')!;
        const a = caixasEPrismasDaAbertura(p, o, f, 0, 3, view3dOf(p))!;
        expect(a.prismas.length).toBeGreaterThan(0);
        expect(folgaMaxima(p, o, a)).toBeLessThanOrEqual(0.001);
      });
    }
  }
});

describe('vão com forma em arco que passaria do limite do corte reto (sag 1,5, tilt 15°, R = 3,75, w² > 0,4·R)', () => {
  it('o furo é por contorno: segue o plano inclinado, sem aviso, e o caixilho encaixa em 1 mm (sem recuo nem vão aberto)', () => {
    for (const [sag, tilt] of [[1.5, 15], [-1.5, -15], [1.5, -15]] as const) {
      const p = proj(sag, tilt, 'arco');
      expect(openingPlaneIssues(p, 'pt').map((i) => i.code)).not.toContain('aberturaPlanoVerticalNoArco');
      const o = p.elements.o1 as Opening;
      const f = frameOfWall(p, 'w1')!;
      expect(openingGeometry(p, o, f).tiltPlane).toBe('inclinado');
      const a = caixasEPrismasDaAbertura(p, o, f, 0, 3, view3dOf(p))!;
      expect(folgaMaxima(p, o, a), `sag ${sag} tilt ${tilt}`).toBeLessThanOrEqual(0.001);
    }
  });
});
