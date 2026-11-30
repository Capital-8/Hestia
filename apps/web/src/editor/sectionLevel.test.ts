import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject } from '@hestia/model';
import { levelDragElevation, levelExtentAfterGrip, resolveSectionClick, resolveSectionLevelHover, sectionLevelExtentCommand } from './sectionLevel.ts';

describe('clique no corte: nível, elemento ou vazio', () => {
  it('o elemento vence a linha de nível', () => {
    expect(resolveSectionClick({ id: 'w1', kind: 'wall' }, 'lv_1', false)).toEqual({ kind: 'element', id: 'w1' });
  });
  it('o nível vence o terreno e o vazio', () => {
    expect(resolveSectionClick({ id: 't1', kind: 'site' }, 'lv_0', false)).toEqual({ kind: 'level', id: 'lv_0' });
    expect(resolveSectionClick(null, 'lv_1', false)).toEqual({ kind: 'level', id: 'lv_1' });
  });
  it('sem nível, o vazio limpa e o terreno segue como elemento; com Shift o nível não entra', () => {
    expect(resolveSectionClick(null, null, false)).toEqual({ kind: 'element', id: null });
    expect(resolveSectionClick({ id: 't1', kind: 'site' }, null, false)).toEqual({ kind: 'element', id: 't1' });
    expect(resolveSectionClick({ id: 't1', kind: 'site' }, 'lv_0', true)).toEqual({ kind: 'element', id: 't1' });
  });
});

describe('hover do nível no corte', () => {
  it('devolve o nível sob o cursor quando nada de prioridade está por cima', () => {
    expect(resolveSectionLevelHover(null, 'lv_1', null)).toBe('lv_1');
    expect(resolveSectionLevelHover({ id: 't1', kind: 'site' }, 'lv_1', null)).toBe('lv_1');
  });
  it('elemento e anotação vencem a linha; o nível selecionado não ganha destaque extra', () => {
    expect(resolveSectionLevelHover({ id: 'w1', kind: 'wall' }, 'lv_1', null)).toBeNull();
    expect(resolveSectionLevelHover({ id: 'd1', kind: 'dimension' }, 'lv_1', null)).toBeNull();
    expect(resolveSectionLevelHover(null, 'lv_1', 'lv_1')).toBeNull();
    expect(resolveSectionLevelHover(null, null, null)).toBeNull();
  });
});

describe('arraste do nível', () => {
  it('desloca a cota pelo movimento vertical e arredonda ao centímetro', () => {
    expect(levelDragElevation(3, 3.001, 3.2349)).toBe(3.23);
    expect(levelDragElevation(3, 3, 2.5)).toBe(2.5);
    expect(levelDragElevation(3, 3, 3)).toBe(3);
  });
});

describe('extensão da linha de nível (alças das pontas)', () => {
  it('mexe só na ponta arrastada e normaliza a ordem', () => {
    expect(levelExtentAfterGrip(6, undefined, 'lv_0', 'max', 4.004)).toEqual({ a: -0.5, b: 4 });
    expect(levelExtentAfterGrip(6, { lv_0: { a: 5, b: 1 } }, 'lv_0', 'min', 2.5)).toEqual({ a: 2.5, b: 5 });
    expect(levelExtentAfterGrip(6, { lv_0: { a: 1, b: 5 } }, 'lv_0', 'max', 0)).toEqual({ a: 0, b: 1 });
  });
  it('pontas coincidentes não geram extensão', () => {
    expect(levelExtentAfterGrip(6, { lv_0: { a: 1, b: 5 } }, 'lv_0', 'max', 1.001)).toBeNull();
  });
  it('o comando grava a extensão e é um passo de desfazer; sem mudança, nada', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addView', view: { id: 'sv', name: 'Corte', kind: 'section', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, depth: 5 } });
    const cmd = sectionLevelExtentCommand(store.project, 'sv', 'lv_0', { a: 1, b: 4 });
    expect(cmd).toEqual({ type: 'setSectionLevelExtent', sectionId: 'sv', levelId: 'lv_0', extent: { a: 1, b: 4 } });
    store.exec(cmd!);
    expect(store.project.views.find((v) => v.id === 'sv')!.levelExtents).toEqual({ lv_0: { a: 1, b: 4 } });
    expect(sectionLevelExtentCommand(store.project, 'sv', 'lv_0', { a: 1, b: 4 })).toBeNull();
    expect(sectionLevelExtentCommand(store.project, 'sv', 'lv_0', null)).toBeNull();
    store.undo();
    expect(store.project.views.find((v) => v.id === 'sv')!.levelExtents).toBeUndefined();
  });
});
