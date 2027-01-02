import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { createEmptyProject, makeLevel, makeSlab, makeWall, ProjectStore } from '@hestia/model';
import { dicaSnap3dEmTela, pontoDeInsercao3d, previaDoPlano3d } from './tresDPlanoTrabalho.ts';
import type { PointerInfo, SegmentoPrevia3D } from '@hestia/tools';

const camera = new PerspectiveCamera(60, 1, 0.1, 100);
camera.position.set(0, 0, 5);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();

describe('dica do traçado 3D', () => {
  it('sem rótulo não mostra dica', () => {
    expect(dicaSnap3dEmTela(camera, { width: 100, height: 100 }, [])).toBeNull();
  });

  it('mostra a porta ativa quando ela tem rótulo', () => {
    const segs: SegmentoPrevia3D[] = [{ a: [0, 0, 0], b: [0, 0, 0], point: [0, 0, 0], portKind: 'ativa', label: 'Porta: topo' }];
    const dica = dicaSnap3dEmTela(camera, { width: 100, height: 100 }, segs);
    expect(dica?.text).toBe('Porta: topo');
    expect(dica?.x).toBeCloseTo(50, 0);
    expect(dica?.y).toBeCloseTo(50, 0);
  });

  it('sem porta ativa, usa a dica do eixo/face/comprimento', () => {
    const segs: SegmentoPrevia3D[] = [{ a: [0, 0, 0], b: [0, 0, 0], point: [0, 0, 0], label: 'No eixo X · 1,50 m' }];
    expect(dicaSnap3dEmTela(camera, { width: 100, height: 100 }, segs)?.text).toBe('No eixo X · 1,50 m');
  });
});

describe('cálculo único da inserção no 3D (pontoDeInsercao3d)', () => {
  const base = () => {
    const s = new ProjectStore(createEmptyProject('t'));
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], heightOffset: 0 }) });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, height: 2.8 }) });
    s.exec({ type: 'addOpening', opening: { id: 'op1', kind: 'window', typeId: 'ot_j120', hostId: 'w2', offset: 4, flipped: false } as never });
    return s.project;
  };
  const ptr = (x: number, y: number, sup: ReadonlyArray<{ elementId: string; ponto: readonly [number, number, number]; distancia: number }>): PointerInfo => ({
    raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, 12], direcao: [0, 0, -1] }, superficies3d: sup,
  });

  it('nível ativo (padrão): a laje de outro pavimento não rouba o ponto; o plano fica no nível 0', () => {
    const p = base();
    const r = pontoDeInsercao3d(p, 'lv_0', ptr(4, 4, [{ elementId: 'sl2', ponto: [4, 4, 3], distancia: 9 }]), { modo: 'nivel' }, false);
    expect(r.nivelId).toBe('lv_0');
    expect(r.zRel).toBe(0);
  });

  it('plano livre em pé: a peça fica na altura apontada no plano, no nível escolhido (não cai no chão)', () => {
    const p = base();
    const livre = { ponto: [0, -2, 0] as [number, number, number], normal: [0, -1, 0] as [number, number, number], origem: 'emPe' as const, eixo: 'y' as const };
    const noAr: PointerInfo = { raw: { x: 0, y: 0 }, shift: false, ctrl: false, alt: false, ray3d: { origem: [1.5, -9, 1.2], direcao: [0, 1, 0] }, superficies3d: [] };
    const r = pontoDeInsercao3d(p, 'lv_0', noAr, { modo: 'livre', livre, nivelId: 'lv_0' }, false);
    expect(r.nivelId).toBe('lv_0');
    expect(r.ponto.x).toBeCloseTo(1.5, 9);
    expect(r.ponto.y).toBeCloseTo(-2, 9);
    expect(r.zRel).toBeCloseTo(1.2, 9);
    const pv = previaDoPlano3d(p, 'lv_0', noAr, { modo: 'livre', livre, nivelId: 'lv_0', gradeM: 0.1 }, 'pt');
    expect(pv?.plano.modo).toBe('livre');
    expect(pv?.segs.some((s) => s.grade)).toBe(true);
    expect(pv?.segs.filter((s) => s.dashed)).toHaveLength(4);
  });

  it('face sob o cursor: a peça nasce no pavimento 2 (antes: nível 0 com a peça sob a laje, a 1,8 m de onde apontei)', () => {
    const p = base();
    const r = pontoDeInsercao3d(p, 'lv_0', ptr(4, 4, [{ elementId: 'sl2', ponto: [4, 4, 3], distancia: 9 }]), { modo: 'face' }, false);
    expect(r.nivelId).toBe('lv_1');
    expect(r.ponto).toEqual({ x: 4, y: 4 });
    expect(r.zRel).toBeCloseTo(0, 9);
  });

  it('peça hospedada em parede: o raio que acerta a JANELA usa a parede da janela, com a altura tocada relativa ao pavimento', () => {
    const p = base();
    const r = pontoDeInsercao3d(p, 'lv_0', ptr(4, 0, [{ elementId: 'op1', ponto: [4, 0, 4.2], distancia: 5 }, { elementId: 'w2', ponto: [4, 0.07, 4.2], distancia: 5.1 }]), { modo: 'nivel' }, true);
    expect(r.nivelId).toBe('lv_1');
    expect(r.pontoNaParede).toEqual({ x: 4, y: 0 });
    expect(r.alturaCliqueMm).toBe(1200);
  });

  it('peça comum não entra em parede de outro pavimento no modo nível', () => {
    const p = base();
    const r = pontoDeInsercao3d(p, 'lv_0', ptr(4, 0, [{ elementId: 'w2', ponto: [4, 0, 4.2], distancia: 5 }]), { modo: 'nivel' }, false);
    expect(r.pontoNaParede).toBeUndefined();
    expect(r.nivelId).toBe('lv_0');
  });
});

describe('grade e indicador do plano de trabalho no 3D', () => {
  it('desenha a grade no plano do nível com o rótulo "Plano: Pav. 2 (+3.00 m)" e muda para o plano da face', () => {
    const s = new ProjectStore(createEmptyProject('t'));
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], heightOffset: 0 }) });
    const ptr: PointerInfo = { raw: { x: 4, y: 4 }, shift: false, ctrl: false, alt: false, ray3d: { origem: [4, 4, 12], direcao: [0, 0, -1] }, superficies3d: [{ elementId: 'sl2', ponto: [4, 4, 3], distancia: 9 }] };
    const nivel = previaDoPlano3d(s.project, 'lv_1', ptr, { modo: 'nivel' }, 'pt')!;
    expect(nivel.plano.nivelId).toBe('lv_1');
    expect(nivel.segs.find((q) => q.label)?.label).toContain('Pav. 2');
    expect(nivel.segs.filter((q) => q.grade).length).toBe(0);
    expect(nivel.segs.every((q) => Math.abs(q.a[2] - 3) < 1e-9)).toBe(true);
    const face = previaDoPlano3d(s.project, 'lv_0', ptr, { modo: 'face' }, 'en')!;
    expect(face.plano).toMatchObject({ modo: 'face', nivelId: 'lv_1' });
    expect(face.segs.find((q) => q.label)?.label).toContain('Plane');
    expect(previaDoPlano3d(s.project, 'lv_0', { raw: { x: 0, y: 0 }, shift: false, ctrl: false, alt: false }, { modo: 'nivel' }, 'pt')).toBeNull();
  });
});
