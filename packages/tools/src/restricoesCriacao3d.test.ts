import { describe, expect, it } from 'vitest';
import { createEmptyProject, isColumn, isWall, makeLevel, ProjectStore, wallBaseElevation, wallTopElevation, type Column, type Wall } from '@hestia/model';
import { effectiveWallBaseLevel, resetWallPlacementOptions } from './wallPlacement.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Restrições de criação (base e topo) valem igual na planta e no 3D: nível da base, deslocamento da base, nível do topo,
 * deslocamento do topo e altura desconectada. Níveis do cenário: lv_0 = 0 m, lv_1 = 3 m, lv_2 = 6 m.
 */

function cenario(levelId = 'lv_0') {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pav. 3', elevation: 6 }) });
  return makeEnv(store, { levelId });
}

/** Ponteiro 3D no plano de trabalho do nível ativo (sem superfície sob o raio). */
const no3d = (x: number, y: number): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, 20], direcao: [0, 0, -1] } });
const paredes = (c: ReturnType<typeof cenario>): Wall[] => Object.values(c.store.project.elements).filter(isWall);
const pilares = (c: ReturnType<typeof cenario>): Column[] => Object.values(c.store.project.elements).filter(isColumn);

function desenharParede(c: ReturnType<typeof cenario>, em3d: boolean): Wall {
  const t = tool('wall', c.env);
  const pt = em3d ? no3d : P;
  t.move(pt(1, 1));
  t.click(pt(1, 1));
  t.move(pt(5, 1));
  t.click(pt(5, 1));
  t.cancel();
  const [w] = paredes(c);
  expect(w).toBeDefined();
  return w!;
}

describe.each([['planta', false], ['3D', true]] as const)('Parede: restrições escolhidas na criação (%s)', (_nome, em3d) => {
  it('sem escolha: base no nível do plano de trabalho, altura da barra e topo desconectado', () => {
    const c = cenario();
    const w = desenharParede(c, em3d);
    expect(w.levelId).toBe('lv_0');
    expect(w.topLevelId).toBeNull();
    expect(w.height).toBe(2.8);
    expect(wallBaseElevation(c.store.project, w)).toBeCloseTo(0, 9);
  });

  it('nível da base escolhido + deslocamento da base: a parede nasce no nível escolhido', () => {
    const c = cenario();
    Object.assign(c.options, { wallBaseLevelId: 'lv_1', wallBaseOffset: 0.2 });
    const w = desenharParede(c, em3d);
    expect(w.levelId).toBe('lv_1');
    expect(w.baseOffset).toBeCloseTo(0.2, 9);
    expect(wallBaseElevation(c.store.project, w)).toBeCloseTo(3.2, 9);
    expect(wallTopElevation(c.store.project, w)).toBeCloseTo(6.0, 9);
  });

  it('nível do topo + deslocamento do topo (restrição superior conectada)', () => {
    const c = cenario();
    Object.assign(c.options, { wallTopLevelId: 'lv_2', wallTopOffset: -0.1 });
    const w = desenharParede(c, em3d);
    expect(w.levelId).toBe('lv_0');
    expect(w.topLevelId).toBe('lv_2');
    expect(w.topOffset).toBeCloseTo(-0.1, 9);
    expect(wallTopElevation(c.store.project, w)).toBeCloseTo(5.9, 9);
  });

  it('base e topo escolhidos juntos: do pavimento 2 até o pavimento 3', () => {
    const c = cenario();
    Object.assign(c.options, { wallBaseLevelId: 'lv_1', wallTopLevelId: 'lv_2' });
    const w = desenharParede(c, em3d);
    expect(w.levelId).toBe('lv_1');
    expect(w.topLevelId).toBe('lv_2');
    expect(wallBaseElevation(c.store.project, w)).toBeCloseTo(3, 9);
    expect(wallTopElevation(c.store.project, w)).toBeCloseTo(6, 9);
  });

  it('altura desconectada vale quando não há nível de topo', () => {
    const c = cenario();
    c.options.wallHeight = 3.4;
    const w = desenharParede(c, em3d);
    expect(w.topLevelId).toBeNull();
    expect(wallTopElevation(c.store.project, w)).toBeCloseTo(3.4, 9);
  });

  it('topo abaixo da base escolhida é descartado (sem parede de 1 cm)', () => {
    const c = cenario();
    Object.assign(c.options, { wallBaseLevelId: 'lv_2', wallTopLevelId: 'lv_1' });
    const w = desenharParede(c, em3d);
    expect(w.levelId).toBe('lv_2');
    expect(w.topLevelId).toBeNull();
    expect(w.height).toBe(2.8);
  });

  it('nível de base inexistente cai no nível do plano', () => {
    const c = cenario();
    c.options.wallBaseLevelId = 'lv_fantasma';
    expect(desenharParede(c, em3d).levelId).toBe('lv_0');
  });
});

describe('Parede 3D: base escolhida convive com o plano de trabalho', () => {
  it('plano em "outro nível" (pavimento 3) com base escolhida no pavimento 2: vale a escolha; sem escolha, o plano', () => {
    const c = cenario();
    c.options.plano3d = { modo: 'outroNivel', nivelId: 'lv_2' };
    const pt = (x: number, y: number): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, 30], direcao: [0, 0, -1] } });
    const t = tool('wall', c.env);
    t.move(pt(0, 0));
    t.click(pt(0, 0));
    t.move(pt(4, 0));
    t.click(pt(4, 0));
    t.cancel();
    expect(paredes(c)[0]!.levelId).toBe('lv_2');
    c.options.wallBaseLevelId = 'lv_1';
    const u = tool('wall', c.env);
    u.move(pt(0, 5));
    u.click(pt(0, 5));
    u.move(pt(4, 5));
    u.click(pt(4, 5));
    u.cancel();
    expect(paredes(c).find((w) => w.a.y === 5)!.levelId).toBe('lv_1');
  });
});

describe('Restrição da base: regras puras', () => {
  it('effectiveWallBaseLevel usa a escolha válida ou o nível do plano', () => {
    const c = cenario();
    const p = c.store.project;
    expect(effectiveWallBaseLevel({}, p, 'lv_0')).toBe('lv_0');
    expect(effectiveWallBaseLevel({ wallBaseLevelId: null }, p, 'lv_1')).toBe('lv_1');
    expect(effectiveWallBaseLevel({ wallBaseLevelId: 'lv_2' }, p, 'lv_0')).toBe('lv_2');
    expect(effectiveWallBaseLevel({ wallBaseLevelId: 'lv_x' }, p, 'lv_0')).toBe('lv_0');
  });

  it('trocar de planta volta a base ao nível do plano (como topo e deslocamentos)', () => {
    const c = cenario();
    Object.assign(c.options, { wallBaseLevelId: 'lv_2', wallBaseOffset: 0.3 });
    const r = resetWallPlacementOptions(c.options);
    expect(r.wallBaseLevelId).toBeNull();
    expect(r.wallBaseOffset).toBe(0);
  });
});

describe.each([['planta', false], ['3D', true]] as const)('Pilar: opções de criação valem igual (%s)', (_nome, em3d) => {
  function colocar(c: ReturnType<typeof cenario>): Column {
    const t = tool('column', c.env);
    if (em3d) {
      const p = no3d(2, 2);
      t.move(p);
      t.click(p);
    } else clickAt(t, 2, 2);
    const [col] = pilares(c);
    expect(col).toBeDefined();
    return col!;
  }

  it('nível do topo, deslocamento da base e do topo da barra', () => {
    const c = cenario();
    Object.assign(c.options, { columnTopLevelId: 'lv_2', columnBaseOffset: 0.1, columnTopOffset: -0.2 });
    const col = colocar(c);
    expect(col.levelId).toBe('lv_0');
    expect(col.topLevelId).toBe('lv_2');
    expect(col.baseOffset).toBeCloseTo(0.1, 9);
    expect(col.topOffset).toBeCloseTo(-0.2, 9);
  });

  it('altura desconectada da barra (topo livre)', () => {
    const c = cenario();
    Object.assign(c.options, { columnTopLevelId: null, columnHeight: 3.3 });
    const col = colocar(c);
    expect(col.topLevelId).toBeNull();
    expect(col.height).toBeCloseTo(3.3, 9);
  });
});
