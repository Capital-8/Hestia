import { describe, expect, it } from 'vitest';
import {
  ACTION_CONTRIBUTION_GROUPS,
  CAPABILITY_REQUIRES_V2,
  POINT_CAPABILITY,
  isCapabilityV2,
  validateContributes,
  validateManifestAny,
  type ManifestV2Issue,
} from './index.ts';

/** Manifesto de script que contribui uma ação (`com.exemplo:cotas.padrao`). */
const script = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  manifestVersion: 2,
  id: 'com.exemplo.cotas',
  name: 'Cotas padrão',
  version: '1.0.0',
  hestiaApi: '1.0',
  runtime: 'script',
  entry: 'main.js',
  capabilities: ['model.read', 'model.write', 'actions.model', 'actions.contribute'],
  contributes: {
    actions: [{ id: 'cotas.padrao', title: 'Cotas padrão', group: 'model', params: { type: 'object', properties: { nivel: { type: 'string' } } }, mutates: true, handler: 'cotas' }],
  },
  ...over,
});

const issues = (r: ReturnType<typeof validateManifestAny>): ManifestV2Issue[] => (r.ok ? [] : r.issues);
const has = (r: ReturnType<typeof validateManifestAny>, code: string): boolean => issues(r).some((i) => i.code === code);
const badPath = (r: ReturnType<typeof validateManifestAny>, path: string): boolean =>
  issues(r).some((i) => i.code === 'bad_field' && 'path' in i && i.path === path);

describe('ações contribuídas: manifesto 2.x', () => {
  it('aceita e normaliza a ação contribuída', () => {
    const r = validateManifestAny(script());
    expect(issues(r)).toEqual([]);
    if (!r.ok) return;
    expect(r.manifest.contributes.actions).toEqual([
      { id: 'cotas.padrao', title: 'Cotas padrão', group: 'model', params: { type: 'object', properties: { nivel: { type: 'string' } } }, mutates: true, handler: 'cotas' },
    ]);
  });

  it('exige a concessão `actions.contribute` para publicar ações', () => {
    const r = validateManifestAny(script({ capabilities: ['model.read', 'actions.model'] }));
    expect(has(r, 'missing_capability')).toBe(true);
    expect(issues(r).some((i) => i.code === 'missing_capability' && i.capability === 'actions.contribute')).toBe(true);
  });

  it('o runtime declarativo não pode pedir ações nem contribuir (não executa código)', () => {
    const r = validateManifestAny({
      manifestVersion: 2, id: 'dev.exemplo.norma', name: 'Norma', version: '1.0.0', hestiaApi: '1.0', runtime: 'declarative',
      capabilities: ['model.read', 'actions.contribute'],
      contributes: { actions: [{ id: 'x', title: 'X', group: 'query', mutates: false, handler: 'x' }] },
    });
    expect(has(r, 'capability_not_allowed')).toBe(true);
    expect(issues(r).some((i) => i.code === 'runtime_conflict' && i.path === 'contributes.actions')).toBe(true);
  });

  it('recusa consulta que muta, grupo inválido, handler ausente e id duplicado', () => {
    const consulta = validateManifestAny(script({ contributes: { actions: [{ id: 'a', title: 'A', group: 'query', mutates: true, handler: 'a' }] } }));
    expect(badPath(consulta, 'contributes.actions[0].mutates')).toBe(true);

    const grupo = validateManifestAny(script({ contributes: { actions: [{ id: 'a', title: 'A', group: 'render', mutates: false, handler: 'a' }] } }));
    expect(badPath(grupo, 'contributes.actions[0].group')).toBe(true);

    const semHandler = validateManifestAny(script({ contributes: { actions: [{ id: 'a', title: 'A', group: 'model', mutates: false }] } }));
    expect(badPath(semHandler, 'contributes.actions[0].handler')).toBe(true);

    const repetida = validateManifestAny(script({ contributes: { actions: [
      { id: 'a', title: 'A', group: 'model', mutates: false, handler: 'a' },
      { id: 'a', title: 'B', group: 'model', mutates: false, handler: 'b' },
    ] } }));
    expect(has(repetida, 'duplicate_id')).toBe(true);
  });

  it('validateContributes confere a permissão e o grupo sem passar pelo manifesto inteiro', () => {
    const ok = validateContributes(
      { actions: [{ id: 'cotas.padrao', title: 'Cotas', group: 'model', mutates: true, handler: 'cotas' }] },
      { runtime: 'script', capabilities: ['model.read', 'actions.contribute'], i18n: {} },
    );
    expect(ok.issues).toEqual([]);
    expect(ok.value.actions?.[0]?.id).toBe('cotas.padrao');

    const falta = validateContributes(
      { actions: [{ id: 'cotas.padrao', title: 'Cotas', group: 'model', mutates: true, handler: 'cotas' }] },
      { runtime: 'script', capabilities: ['model.read'], i18n: {} },
    );
    expect(falta.issues).toEqual([{ code: 'missing_capability', path: 'contributes.actions', capability: 'actions.contribute' }]);
  });
});

describe('permissões das ações (ADR 0060)', () => {
  it('as permissões novas existem e todo grupo de ação exige `model.read`', () => {
    for (const cap of ['actions.model', 'actions.project', 'actions.docs', 'actions.content', 'actions.contribute', 'view.capture', 'session.own']) {
      expect(isCapabilityV2(cap)).toBe(true);
    }
    for (const cap of ['actions.model', 'actions.project', 'actions.docs', 'actions.content', 'actions.contribute'] as const) {
      expect(CAPABILITY_REQUIRES_V2[cap]).toEqual(['model.read']);
    }
    expect(POINT_CAPABILITY.actions).toBe('actions.contribute');
  });

  it('os grupos da contribuição são os mesmos do contrato de ações', () => {
    expect(ACTION_CONTRIBUTION_GROUPS).toEqual(['model', 'project', 'docs', 'content', 'query']);
  });
});
