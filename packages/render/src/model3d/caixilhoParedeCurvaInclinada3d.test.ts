import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { frameOfWall } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeWall, view3dOf, type Layer, type Opening, type Project } from '@hestia/model';
import { caixasEPrismasDaAbertura, type AberturaEmCaixas } from './aberturas3d.ts';

/**
 * 0.3.0: caixilho (batente, folha, vidro) em parede curva E inclinada. Os vértices ficam no corpo da parede: a distância ao centro
 * do arco, descontado o alargamento do cone (k·z·tanθ), fica dentro da meia espessura (mais o recuo e a corda do vão).
 */
const camada: Layer = { function: 'structure', materialId: 'mat_concreto', thickness: 0.2, wraps: false };

function proj(sag: number, tilt: number, kind: 'window' | 'door'): Project {
  const base = createEmptyProject();
  base.wallTypes.wt_t = { ...base.wallTypes.wt_alv14!, id: 'wt_t', name: 'T', code: 'T', layers: [camada] };
  const s = new ProjectStore(base);
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_t', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, sag, tilt }) });
  s.exec({ type: 'addOpening', opening: { id: 'o1', kind, typeId: kind === 'window' ? 'ot_j120' : 'ot_p80', hostId: 'w1', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening });
  return s.project;
}

function vertices(a: AberturaEmCaixas): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const cubo = new THREE.BoxGeometry(1, 1, 1);
  for (const c of a.caixas) {
    const m = new THREE.Matrix4().fromArray(c.matriz);
    const pos = cubo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
  }
  for (const pr of a.prismas) {
    const pos = pr.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i));
  }
  return out;
}

describe('caixilho em parede curva e inclinada', () => {
  for (const [sag, tilt] of [[1.5, 15], [-1.5, -15], [1, 10]] as const) {
    for (const kind of ['window', 'door'] as const) {
      it(`sag ${sag}, tilt ${tilt}, ${kind}: o caixilho existe e fica dentro do corpo da parede (cone do tiltMap)`, () => {
        const p = proj(sag, tilt, kind);
        const f = frameOfWall(p, 'w1')!;
        const a = caixasEPrismasDaAbertura(p, p.elements.o1 as Opening, f, 0, 3, view3dOf(p));
        expect(a).not.toBeNull();
        const v = vertices(a!);
        expect(v.length).toBeGreaterThan(24);
        const arc = f.arc!;
        const tn = Math.tan((tilt * Math.PI) / 180);
        const meia = 0.1 / Math.cos((tilt * Math.PI) / 180);
        for (const q of v) {
          const raio = Math.hypot(q.x - arc.center.x, q.y - arc.center.y);
          const raioDoEixo = arc.radius + arc.k * q.z * tn;
          // Folga: recuo do batente e corda do retângulo reto sobre o arco (alguns centímetros), nunca a espessura inteira.
          expect(Math.abs(raio - raioDoEixo)).toBeLessThan(meia + 0.06);
          // O caixilho no plano da face (inclinado) fica com a borda do batente da porta até meia espessura·senθ abaixo do piso, como na reta.
          expect(q.z).toBeGreaterThanOrEqual(-0.1 * Math.abs(Math.sin((tilt * Math.PI) / 180)) - 1e-6);
          expect(q.z).toBeLessThanOrEqual(3 + 1e-6);
        }
      });
    }
  }
});
