import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  migrateProject,
  renderOf,
  serializeProject,
  type Command,
  type Project,
  type ProjectRender,
} from './index.ts';

const fixture = (path: string): unknown => JSON.parse(readFileSync(new URL(`../../../tests/render/contract/${path}`, import.meta.url), 'utf8'));

const fullProject = (): Project => migrateProject(fixture('fixtures/project.render.full.json'));
const setRender = (patch: Extract<Command, { type: 'setRender' }>['patch']): Command => ({ type: 'setRender', patch });
const resetRender = (): Command => ({ type: 'resetRender' });

describe('comandos setRender/resetRender — atômicos, um passo de desfazer (T-V1-056/T-R13)', () => {
  it('primeira escrita grava o bloco completo e um undo volta a "ausente"', () => {
    const s = new ProjectStore(createEmptyProject());
    expect(s.project.render).toBeUndefined();
    s.exec(setRender({ atmosphere: { timeOfDay: 17 } }));
    expect(s.project.render).toBeDefined();
    expect(s.project.render!.atmosphere.timeOfDay).toBe(17);
    // O bloco gravado é completo.
    expect(Object.keys(s.project.render!).sort()).toEqual(['atmosphere', 'ground', 'materialOverrides', 'output', 'quality', 'shadows', 'version']);
    expect(s.canUndo).toBe(true);
    s.undo();
    expect(s.project.render).toBeUndefined();
    s.redo();
    expect(s.project.render!.atmosphere.timeOfDay).toBe(17);
  });

  it('um patch com vários campos é um único passo de desfazer', () => {
    const s = new ProjectStore(fullProject());
    const before = JSON.parse(JSON.stringify(s.project.render));
    s.exec(setRender({ atmosphere: { timeOfDay: 8, clouds: { density: 0.9 } }, shadows: { sharpness: 0.9 }, output: { samples: 32 } }));
    expect(s.project.render!.atmosphere.timeOfDay).toBe(8);
    expect(s.project.render!.output.samples).toBe(32);
    s.undo();
    expect(s.project.render).toEqual(before);
    expect(s.undoLabel).toBe(null);
  });

  it('preserva desconhecidos nos três níveis ao alterar um slider', () => {
    const s = new ProjectStore(fullProject());
    s.exec(setRender({ atmosphere: { timeOfDay: 9 } }));
    const r = s.project.render as unknown as Record<string, unknown>;
    expect(r.futureBlock).toEqual({ foo: 1 });
    expect((r.atmosphere as Record<string, unknown>).futureAtmosphereField).toBe(123);
    expect(((r.materialOverrides as Record<string, Record<string, unknown>>).mat_fixture!).futureParam).toBe(true);
  });

  it('comando inválido lança e não altera o projeto (nem o histórico)', () => {
    const s = new ProjectStore(fullProject());
    const before = serializeProject(s.project);
    expect(() => s.exec(setRender({ atmosphere: { timeOfDay: 25 } }))).toThrow(/render\.atmosphere\.timeOfDay/);
    expect(serializeProject(s.project)).toBe(before);
    expect(s.canUndo).toBe(false);
    expect(() => s.exec(setRender({ output: { samples: 1 as never } }))).toThrow(/render\.output\.samples/);
    expect(() => s.exec(setRender({ ground: { color: 'red' } }))).toThrow(/render\.ground\.color/);
    expect(() => s.exec(setRender({ atmosphere: { sky: { mode: 'space' as never } } }))).toThrow(/render\.atmosphere\.sky\.mode/);
    // `capture` só existe em quality.capture; `denoise` é reservado (sempre false) na v1.
    expect(() => s.exec(setRender({ quality: { atmosphere: 'capture' as never } }))).toThrow(/render\.quality\.atmosphere/);
    expect(() => s.exec(setRender({ quality: { shadows: 'capture' as never } }))).toThrow(/render\.quality\.shadows/);
    expect(() => s.exec(setRender({ shadows: { quality: 'capture' as never } }))).toThrow(/render\.shadows\.quality/);
    expect(() => s.exec(setRender({ quality: { denoise: true } }))).toThrow(/render\.quality\.denoise/);
    expect(serializeProject(s.project)).toBe(before);
  });

  it('comando inválido não cria o bloco num projeto sem render', () => {
    const s = new ProjectStore(createEmptyProject());
    expect(() => s.exec(setRender({ atmosphere: { timeOfDay: -1 } }))).toThrow();
    expect(s.project.render).toBeUndefined();
    expect(serializeProject(s.project)).not.toContain('"render"');
  });

  it('undefined remove o campo opcional (output.dir)', () => {
    const s = new ProjectStore(fullProject());
    expect(s.project.render!.output.dir).toBe('/home/user/proj/Renderizacoes');
    s.exec(setRender({ output: { dir: undefined } }));
    expect(s.project.render!.output.dir).toBeUndefined();
    expect('dir' in s.project.render!.output).toBe(false);
  });

  it('resetRender remove o bloco e um undo o restaura', () => {
    const s = new ProjectStore(fullProject());
    const before = s.project.render;
    s.exec(resetRender());
    expect(s.project.render).toBeUndefined();
    s.undo();
    expect(s.project.render).toEqual(before);
  });

  it('bloco de versão futura não é sobrescrito por setRender, mas reset é permitido', () => {
    const p = fullProject();
    p.render = { ...p.render!, version: 2 as unknown as 1 };
    const s = new ProjectStore(p);
    expect(() => s.exec(setRender({ atmosphere: { timeOfDay: 10 } }))).toThrow(/versão mais nova/i);
    expect(s.project.render!.version).toBe(2);
    s.exec(resetRender());
    expect(s.project.render).toBeUndefined();
  });

  it('applyRender direto e renderOf concordam no bloco gravado', () => {
    const p = createEmptyProject();
    const s = new ProjectStore(p);
    s.exec(setRender({ output: { width: 2560, height: 1440 }, quality: { capture: 'high' } }));
    expect(renderOf(s.project).output).toMatchObject({ width: 2560, height: 1440 });
    expect(renderOf(s.project).quality.capture).toBe('high');
    expect((s.project.render as ProjectRender).output.basename).toBeUndefined();
  });
});
