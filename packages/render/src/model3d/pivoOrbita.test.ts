import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { OrbitCamera } from './orbit.ts';
import { AncoraDoZoom, pivoDaOrbita } from './pivoOrbita.ts';

function camera(ortho: boolean): OrbitCamera {
  const o = new OrbitCamera();
  o.setAspect(800, 600);
  o.target.set(0, 0, 1);
  o.azimuth = 0.4;
  o.elevation = 0.3;
  o.distance = 6;
  o.setOrtho(ortho);
  return o;
}
const naTela = (o: OrbitCamera, p: THREE.Vector3): THREE.Vector2 => {
  const q = p.clone().project(o.camera);
  return new THREE.Vector2(q.x, q.y);
};
const P = new THREE.Vector3(1.5, -1, 0.4);

describe('órbita em torno de um ponto', () => {
  for (const ortho of [false, true]) {
    const nome = ortho ? 'ortogonal' : 'perspectiva';
    it(`${nome}: começar o arrasto não muda a imagem`, () => {
      const o = camera(ortho);
      const marcos = [P, new THREE.Vector3(-1, 1, 2), new THREE.Vector3(0, 0, 0)];
      const antes = marcos.map((m) => naTela(o, m));
      o.iniciarOrbita(P);
      marcos.forEach((m, i) => expect(naTela(o, m).distanceTo(antes[i]!)).toBeLessThan(1e-9));
    });

    it(`${nome}: o ponto fica parado na tela durante todo o arrasto, inclusive no limite da elevação`, () => {
      const o = camera(ortho);
      const antes = naTela(o, P);
      const dist = o.camera.position.distanceTo(P);
      o.iniciarOrbita(P);
      for (const [dx, dy] of [[40, 10], [-300, 90], [15, 900], [200, -2000]] as const) {
        o.orbit(dx, dy);
        expect(naTela(o, P).distanceTo(antes)).toBeLessThan(1e-9);
      }
      if (!ortho) expect(o.camera.position.distanceTo(P)).toBeCloseTo(dist, 9);
    });
  }

  it('sem ponto, gira em torno do alvo, como antes', () => {
    const o = camera(false);
    o.iniciarOrbita(null);
    o.orbit(120, 30);
    expect(o.target.toArray()).toEqual([0, 0, 1]);
    expect(o.distance).toBe(6);
  });
});

function cena(caixa: THREE.Box3 | null) {
  const scene = new THREE.Scene();
  const cubo = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  cubo.position.set(0, 0, 1);
  scene.add(cubo);
  scene.updateMatrixWorld(true);
  return { scene, orbit: camera(false), selectionBounds: () => caixa };
}

describe('escolha do ponto de giro', () => {
  const caixaEm = (p: THREE.Vector3): THREE.Box3 => new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(0.2, 0.2, 0.2));

  it('com seleção à vista, o centro dela', () => {
    const p = pivoDaOrbita(cena(caixaEm(P)), ['x'], { x: 0, y: 0 });
    expect(p!.distanceTo(P)).toBeLessThan(1e-9);
  });

  it('sem seleção, a superfície sob o cursor', () => {
    const p = pivoDaOrbita(cena(null), [], { x: 0, y: 0 })!;
    expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z - 1))).toBeCloseTo(0.5, 6);
  });

  it('com a seleção fora da tela, a superfície sob o cursor', () => {
    const p = pivoDaOrbita(cena(caixaEm(new THREE.Vector3(0, 500, 0))), ['x'], { x: 0, y: 0 })!;
    expect(p.length()).toBeLessThan(3);
  });

  it('cursor no vazio: a superfície do centro da tela', () => {
    const p = pivoDaOrbita(cena(null), [], { x: 0.98, y: 0.98 })!;
    expect(p.distanceTo(new THREE.Vector3(0, 0, 1))).toBeLessThan(0.9);
  });

  it('nada do modelo à vista: null', () => {
    const c = cena(null);
    c.scene.clear();
    expect(pivoDaOrbita(c, [], { x: 0, y: 0 })).toBeNull();
  });
});

describe('roda do mouse sobre um ponto do modelo', () => {
  for (const ortho of [false, true]) {
    it(`${ortho ? 'ortogonal' : 'perspectiva'}: o ponto sob o cursor fica parado ao aproximar e ao afastar`, () => {
      const c = cena(null);
      c.orbit.setOrtho(ortho);
      const ndc = { x: 0.08, y: 0.05 };
      const alvo = pivoDaOrbita(c, [], ndc)!;
      const roda = new AncoraDoZoom();
      for (const d of [-240, -240, -500, 300, 900, -240]) {
        roda.passo(c, ndc, d);
        const q = naTela(c.orbit, alvo);
        expect(Math.hypot(q.x - ndc.x, q.y - ndc.y)).toBeLessThan(1e-6);
      }
    });
  }

  it('aproximar sem parar: chega perto da superfície na reta do cursor, atravessa e segue; afastar volta', () => {
    const c = cena(null);
    const ndc = { x: 0.05, y: 0 };
    const alvo = pivoDaOrbita(c, [], ndc)!;
    const lado = c.orbit.camera.position.clone().sub(alvo).normalize();
    const roda = new AncoraDoZoom();
    const altura = (): number => c.orbit.camera.position.clone().sub(alvo).dot(lado);
    let antes = altura();
    let atravessou = false;
    for (let i = 0; i < 60 && !atravessou; i++) {
      roda.passo(c, ndc, -100);
      expect(altura()).toBeLessThan(antes);
      antes = altura();
      atravessou = antes < 0;
      // Até atravessar, a câmera não sai da reta entre ela e o ponto sob o cursor.
      const d = c.orbit.camera.position.clone().sub(alvo).normalize();
      expect(Math.abs(d.dot(lado))).toBeCloseTo(1, 6);
      if (!atravessou) expect(antes).toBeGreaterThan(0.5 - 1e-6);
    }
    expect(atravessou).toBe(true);
    for (let i = 0; i < 30; i++) roda.passo(c, ndc, 100);
    expect(altura()).toBeGreaterThan(3);
  });

  it('com o cursor no vazio, usa o centro da tela', () => {
    const c = cena(null);
    new AncoraDoZoom().passo(c, { x: 0.98, y: 0.98 }, 300);
    expect(c.orbit.target.toArray()).toEqual([0, 0, 1]);
    expect(c.orbit.distance).toBeGreaterThan(6);
  });
});
