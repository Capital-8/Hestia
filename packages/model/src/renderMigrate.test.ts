import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  SchemaError,
  createEmptyProject,
  migrateProject,
  renderBlockStatus,
  renderIssues,
  renderOf,
  renderSettingsOf,
  serializeProject,
  validateProject,
  type Project,
} from './index.ts';

const fixture = (path: string): unknown => JSON.parse(readFileSync(new URL(`../../../tests/render/contract/${path}`, import.meta.url), 'utf8'));

const HOST = { date: '2026-03-21', timeZone: -3 } as const;

describe('migração sem bump do render — a versão do arquivo vai ao esquema atual (T-V1-053/T-V1-054/T-R3/T-R4)', () => {
  it('arquivo v30 sem render migra para o esquema atual, segue sem render e idempotente', () => {
    const p = migrateProject(fixture('fixtures/project.render.legacy-v30.json'));
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
    expect(p.render).toBeUndefined();
    expect('render' in p).toBe(false);
    // Idempotente: migrar a saída não muda nada.
    const again = migrateProject(JSON.parse(serializeProject(p)));
    expect(again.schemaVersion).toBe(SCHEMA_VERSION);
    expect(again.render).toBeUndefined();
    expect(serializeProject(again)).toBe(serializeProject(p));
  });

  it('abrir/navegar/capturar (leitura + projeção) não grava render', () => {
    const p = migrateProject(fixture('fixtures/project.render.legacy-v30.json'));
    const before = serializeProject(p);
    // O que a view faz ao abrir, navegar e preparar a captura: lê o bloco, projeta o settings e valida.
    for (let i = 0; i < 3; i++) {
      expect(renderOf(p, HOST).version).toBe(1);
      expect(renderSettingsOf(p, {}, HOST).version).toBe(1);
      expect(renderIssues(p)).toEqual([]);
      expect(validateProject(p)).toEqual([]);
    }
    expect(p.render).toBeUndefined();
    expect(serializeProject(p)).toBe(before);
    expect(serializeProject(p)).not.toContain('"render"');
  });

  it('versão de arquivo futura continua recusada pelo migrate (T-R5)', () => {
    const raw = fixture('fixtures/project.render.legacy-v30.json') as Record<string, unknown>;
    expect(() => migrateProject({ ...raw, schemaVersion: 99 })).toThrow(SchemaError);
    try {
      migrateProject({ ...raw, schemaVersion: 99 });
    } catch (e) {
      expect((e as Error).message).toMatch(/mais novo que este programa/);
    }
  });
});

describe('round-trip profundo com desconhecidos (T-V1-052/T-R1/T-R2)', () => {
  it('serializeProject → migrateProject preserva o bloco inteiro nos três níveis', () => {
    const p1 = migrateProject(fixture('fixtures/project.render.full.json'));
    const p2 = migrateProject(JSON.parse(serializeProject(p1)));
    expect(p2.schemaVersion).toBe(SCHEMA_VERSION);
    expect(p2.render).toEqual(p1.render);
    const r = p1.render as unknown as Record<string, unknown>;
    expect(r.futureBlock).toEqual({ foo: 1 });
    expect((r.atmosphere as Record<string, unknown>).futureAtmosphereField).toBe(123);
    expect(((r.materialOverrides as Record<string, Record<string, unknown>>).mat_fixture!).futureParam).toBe(true);
    // A projeção ignora os três.
    const settings = renderSettingsOf(p1, {}, HOST);
    const text = JSON.stringify(settings);
    expect(text).not.toContain('futureBlock');
    expect(text).not.toContain('futureAtmosphereField');
    expect(text).not.toContain('futureParam');
  });

  it('render.version futura é preservada crua no arquivo e no round-trip (T-R6)', () => {
    const raw = fixture('fixtures/project.render.full.json') as Record<string, unknown>;
    const futuro = { ...raw, render: { ...(raw.render as Record<string, unknown>), version: 2 } };
    const p = migrateProject(futuro);
    expect(p.render).toEqual(futuro.render);
    expect(renderBlockStatus(p)).toBe('newer');
    const saved = migrateProject(JSON.parse(serializeProject(p)));
    expect(saved.render).toEqual(futuro.render);
    expect(renderOf(p, HOST).atmosphere.timeOfDay).toBe(14);
  });

  it('bloco não-objeto no arquivo abre com aviso e não é semeado no save', () => {
    const raw = fixture('fixtures/project.render.legacy-v30.json') as Record<string, unknown>;
    const p = migrateProject({ ...raw, render: [] });
    expect(p.render).toEqual([]);
    expect(renderIssues(p).map((i) => i.code)).toEqual(['render-block-invalid']);
    const saved = migrateProject(JSON.parse(serializeProject(p)));
    expect(saved.render).toEqual([]);
  });

  it('projeto novo salvo não ganha render', () => {
    const p: Project = createEmptyProject();
    expect(serializeProject(p)).not.toContain('"render"');
  });
});
