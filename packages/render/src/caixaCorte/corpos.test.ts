import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CaixaCorte, Project } from '@hestia/model';
import { CaixaNaCena } from './cena.ts';
import { facesCortadas } from './corpos.ts';
import { cortarVetores } from './vetores.ts';

const projeto = (elements: Record<string, unknown> = {}): Project => ({ elements, materials: {} }) as unknown as Project;
/** Corta em x = 0: fica o lado x <= 0. */
const caixa: CaixaCorte = { ativa: true, giro: 0, centro: { x: -50, y: 0, z: 0 }, tam: { x: 100, y: 1000, z: 100 } };

function malha(geo: THREE.BufferGeometry, id: string, kind: string): THREE.Mesh {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
  m.userData = { kind, ranges: [{ id, start: 0, count: geo.index!.count }] };
  return m;
}

/** Área (m²) dos triângulos de todos os grupos da face `face`. */
function area(grupos: ReturnType<typeof facesCortadas>, face: number): number {
  let s = 0;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const g of grupos) {
    if (g.face !== face) continue;
    for (let i = 0; i < g.tri.length; i += 9) s += new THREE.Triangle(a.fromArray(g.tri, i), b.fromArray(g.tri, i + 3), c.fromArray(g.tri, i + 6)).getArea();
  }
  return s;
}

describe('faces cortadas', () => {
  it('muitos corpos: cada um é preenchido e leva o seu elemento', () => {
    const raiz = new THREE.Group();
    for (let i = 0; i < 400; i++) raiz.add(malha(new THREE.BoxGeometry(2, 0.5, 3).translate(0, i, 0), `p${i}`, 'wall'));
    const grupos = facesCortadas(raiz, projeto(), caixa);
    expect(area(grupos, 1)).toBeCloseTo(400 * 1.5, 3);
    expect(new Set(grupos.flatMap((g) => g.faixas.map((f) => f.id))).size).toBe(400);
  });

  it('o solo dividido em malhas abertas (superfície e saia/base) sai preenchido', () => {
    const tudo = new THREE.BoxGeometry(2, 4, 1).toNonIndexed();
    const p = tudo.getAttribute('position');
    const parte = (topo: boolean): THREE.BufferGeometry => {
      const out: number[] = [];
      for (let t = 0; t < p.count; t += 3) {
        const noTopo = [0, 1, 2].every((k) => p.getZ(t + k) > 0.49);
        if (noTopo === topo) for (let k = 0; k < 3; k++) out.push(p.getX(t + k), p.getY(t + k), p.getZ(t + k));
      }
      const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
      geo.setIndex([...Array(out.length / 3).keys()]);
      return geo;
    };
    const raiz = new THREE.Group().add(malha(parte(true), 'reg', 'site'), malha(parte(false), 'ter', 'site'));
    const grupos = facesCortadas(raiz, projeto({ ter: { kind: 'terrain' }, reg: { kind: 'terrainRegion' } }), caixa);
    expect(area(grupos, 1)).toBeCloseTo(4, 4);
    expect(grupos.flatMap((g) => g.faixas.map((f) => f.id))).toContain('ter');
  });

  it('os vetores da prancha ficam só dentro da caixa', () => {
    const geo = new THREE.BoxGeometry(2, 2, 2).toNonIndexed();
    const tri = Float32Array.from(geo.getAttribute('position').array);
    const v = { trianglePositions: tri, triangleIndices: Uint32Array.from({ length: tri.length / 3 }, (_, i) => i), edges: Float32Array.from([-1, 0, 0, 1, 0, 0]), box: new THREE.Box3() };
    const cortado = cortarVetores(v, caixa, []);
    expect(cortado.box.max.x).toBeLessThan(0.001);
    expect(cortado.edges[3]).toBeCloseTo(0, 2);
  });
});

describe('caixa na cena', () => {
  it('aplica os planos sem refazer a geometria e devolve tudo ao remover', () => {
    const cena = new THREE.Scene();
    const parede = malha(new THREE.BoxGeometry(2, 1, 1), 'p', 'wall');
    cena.add(parede);
    const renderer = { localClippingEnabled: false };
    const c = new CaixaNaCena(cena);
    expect(c.sincronizar(renderer, projeto(), caixa)).toBe(true);
    const geo = parede.geometry;
    const mat = parede.material as THREE.Material;
    expect(mat.clippingPlanes).toHaveLength(6);
    expect(c.facesCortadas.length).toBeGreaterThan(0);
    expect(c.sincronizar(renderer, projeto(), caixa)).toBe(false);
    expect(parede.geometry).toBe(geo);
    expect(c.remover()).toBe(true);
    expect(mat.clippingPlanes).toBeNull();
    expect(renderer.localClippingEnabled).toBe(false);
  });
});
