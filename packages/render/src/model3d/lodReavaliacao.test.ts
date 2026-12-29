import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { limparCacheComponentes } from './componentSolids.ts';
import { ModelScene } from './scene3d.ts';

/** Um pendente na origem: longe da câmera ele sai como caixa; perto, com a malha inteira. */
function umPendente(): Project {
  const base = createEmptyProject('lod-reavaliacao');
  const familyId = 'fam_luz_pendente';
  const c: Component = { id: 'c0', kind: 'component', familyId, typeId: null, levelId: base.levels[0]!.id, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c0' };
  return { ...base, componentFamilies: { [familyId]: structuredClone(familiaDaBiblioteca(familyId)!) }, elements: { c0: c } };
}

function triangulos(ms: ModelScene): number {
  let n = 0;
  ms.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !Array.isArray(m.userData.ranges)) return;
    n += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;
  });
  return n;
}

const renderer = { shadowMap: { enabled: false, autoUpdate: false, needsUpdate: false }, getSize: (v: THREE.Vector2) => v.set(1200, 800) };
const quadro = (ms: ModelScene): void => { (ms.scene.onBeforeRender as unknown as (r: unknown, s: unknown, c: unknown) => void)(renderer, ms.scene, ms.orbit.camera); };

/** Cena com a câmera a 6 m de um ponto a 100 m da peça: a mesma distância de órbita de quando se chega nela por pan. */
function cenaLonge(): { ms: ModelScene; pedidos: () => number } {
  const p = umPendente();
  const ms = new ModelScene({ instanciar: true });
  let n = 0;
  ms.aoRevisarLod = () => { n++; };
  ms.orbit.target.set(100, 0, 0);
  ms.orbit.distance = 6;
  ms.orbit.apply();
  ms.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: false, dark: false });
  quadro(ms);
  vi.advanceTimersByTime(1000);
  return { ms, pedidos: () => n };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); limparCacheComponentes(); });

describe('LOD reavaliado quando a câmera para', () => {
  it('chegar na peça só deslocando a câmera (mesma distância) devolve o detalhe e pede um quadro', () => {
    const { ms, pedidos } = cenaLonge();
    const caixa = triangulos(ms);
    const antes = pedidos();
    ms.orbit.target.set(0, 0, 0);
    ms.orbit.apply();
    quadro(ms);
    vi.advanceTimersByTime(500);
    expect(triangulos(ms)).toBeGreaterThan(caixa);
    expect(pedidos()).toBe(antes + 1);
    ms.dispose();
  });

  it('enquadrar ou trocar de vista por programa também reavalia', () => {
    const { ms } = cenaLonge();
    const caixa = triangulos(ms);
    ms.orbit.fit(new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5)));
    quadro(ms);
    vi.advanceTimersByTime(500);
    expect(triangulos(ms)).toBeGreaterThan(caixa);
    ms.dispose();
  });

  it('câmera parada: os quadros seguintes não agendam revisão', () => {
    const { ms } = cenaLonge();
    quadro(ms);
    quadro(ms);
    expect(vi.getTimerCount()).toBe(0);
    ms.dispose();
  });

  it('pose de LOD é comparada como tupla numérica estável e não re-aloca string em quadros parados', () => {
    const { ms, pedidos } = cenaLonge();
    const antes = pedidos();
    const lodInterno = ms as unknown as { lodPose: [number, number, number, number, number] | null };
    expect(Array.isArray(lodInterno.lodPose)).toBe(true);
    const refInicial = lodInterno.lodPose;
    for (let i = 0; i < 10; i++) quadro(ms);
    expect(lodInterno.lodPose).toBe(refInicial);
    expect(vi.getTimerCount()).toBe(0);
    expect(pedidos()).toBe(antes);
    ms.orbit.target.set(0, 0, 0);
    ms.orbit.apply();
    quadro(ms);
    // Mesmo ao mudar a pose, a tupla é reaproveitada no lugar (zero realocação).
    expect(lodInterno.lodPose).toBe(refInicial);
    ms.dispose();
  });

  it('enquanto a câmera se move a revisão espera', () => {
    const { ms } = cenaLonge();
    const caixa = triangulos(ms);
    let movendo = true;
    ms.cameraEmMovimento = () => movendo;
    ms.orbit.target.set(0, 0, 0);
    ms.orbit.apply();
    quadro(ms);
    vi.advanceTimersByTime(2000);
    expect(triangulos(ms)).toBe(caixa);
    movendo = false;
    vi.advanceTimersByTime(500);
    expect(triangulos(ms)).toBeGreaterThan(caixa);
    ms.dispose();
  });
});
