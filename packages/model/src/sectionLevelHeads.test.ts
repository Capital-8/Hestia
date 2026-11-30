import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  SCHEMA_VERSION,
  createEmptyProject,
  migrateProject,
  sectionLevelHeadIssue,
  sectionLevelHeadOf,
  sectionViewIssue,
  serializeProject,
  type SectionView,
} from './index.ts';

const view = (patch: Partial<SectionView> = {}): SectionView => ({
  id: 'sv1',
  name: 'Corte A',
  kind: 'section',
  a: { x: 0, y: 0 },
  b: { x: 8, y: 0 },
  depth: 6,
  ...patch,
});

function projectWithView(patch: Partial<SectionView> = {}) {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'addView', view: view(patch) });
  return store;
}

const set = (store: ProjectStore, head: { dx: number; dy: number } | undefined, levelId = 'lv_0') =>
  store.exec({ type: 'setSectionLevelHead', sectionId: 'sv1', levelId, head });

describe('cabeça da linha de nível no corte', () => {
  it('grava, troca e limpa a cabeça por vista e por nível', () => {
    const store = projectWithView();
    set(store, { dx: 0.3, dy: 0.5 });
    expect(sectionLevelHeadOf(store.project.views[0], 'lv_0')).toEqual({ dx: 0.3, dy: 0.5 });
    set(store, { dx: 0.1, dy: -0.4 }, 'lv_1');
    set(store, { dx: 0.6, dy: 0.5 });
    expect(store.project.views[0]!.levelHeads).toEqual({ lv_0: { dx: 0.6, dy: 0.5 }, lv_1: { dx: 0.1, dy: -0.4 } });
    set(store, undefined);
    set(store, { dx: 0, dy: 0 }, 'lv_1');
    expect(store.project.views[0]!.levelHeads).toBeUndefined();
  });

  it('cada gravação é um passo de desfazer', () => {
    const store = projectWithView();
    set(store, { dx: 0.3, dy: 0.5 });
    set(store, { dx: 0.3, dy: -0.5 });
    store.undo();
    expect(sectionLevelHeadOf(store.project.views[0], 'lv_0')).toEqual({ dx: 0.3, dy: 0.5 });
    store.undo();
    expect(store.project.views[0]!.levelHeads).toBeUndefined();
    store.redo();
    expect(sectionLevelHeadOf(store.project.views[0], 'lv_0')).toEqual({ dx: 0.3, dy: 0.5 });
  });

  it('recusa vista, nível e números inválidos', () => {
    const store = projectWithView();
    expect(() => store.exec({ type: 'setSectionLevelHead', sectionId: 'sv_x', levelId: 'lv_0', head: { dx: 1, dy: 1 } })).toThrow('Vista de corte/elevação inexistente');
    expect(() => set(store, { dx: 1, dy: 1 }, 'lv_x')).toThrow('Nível inexistente');
    expect(() => set(store, { dx: Number.NaN, dy: 1 })).toThrow('finitos');
    expect(() => set(store, { dx: 1, dy: 5000 })).toThrow('1 000 m');
    expect(store.project.views[0]!.levelHeads).toBeUndefined();
  });

  it('a validação da vista cobre as cabeças', () => {
    expect(sectionViewIssue(view({ levelHeads: { lv_0: { dx: 0.2, dy: 0.4 } } }))).toBeNull();
    expect(sectionViewIssue(view({ levelHeads: { lv_0: { dx: Number.POSITIVE_INFINITY, dy: 0 } } }))).toContain('Nível "lv_0"');
    expect(sectionViewIssue(view({ levelHeads: { '': { dx: 0, dy: 0 } } }))).toContain('nível vazio');
    expect(sectionLevelHeadIssue({ dx: 1, dy: 1 })).toBeNull();
  });
});

describe('persistência da cabeça do nível', () => {
  it('salvar e abrir preserva a cabeça sem mudar a versão do esquema', () => {
    const store = projectWithView();
    set(store, { dx: 0.3, dy: -0.45 });
    const lido = migrateProject(JSON.parse(serializeProject(store.project)));
    expect(lido.schemaVersion).toBe(SCHEMA_VERSION);
    expect(sectionLevelHeadOf(lido.views[0], 'lv_0')).toEqual({ dx: 0.3, dy: -0.45 });
  });

  it('projeto antigo, sem o campo, abre igual e continua sem ele ao salvar de novo', () => {
    const store = projectWithView({ levelExtents: { lv_0: { a: 1, b: 4 } } });
    const antigo = JSON.parse(serializeProject(store.project)) as { views: Array<Record<string, unknown>> };
    expect('levelHeads' in antigo.views[0]!).toBe(false);
    const lido = migrateProject(antigo);
    expect(lido.views[0]!.levelHeads).toBeUndefined();
    expect(lido.views[0]!.levelExtents).toEqual({ lv_0: { a: 1, b: 4 } });
    expect(JSON.parse(serializeProject(lido)).views[0]).toEqual(antigo.views[0]);
  });
});
