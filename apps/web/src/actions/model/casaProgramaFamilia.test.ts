import { createActionRegistry, type ActionContext, type ProjectSnapshot } from '@hestia/action-api';
import { applyCommand, createEmptyProject, isColumn, type Command, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { criticoQueryAction } from '../query/criticoQuery.ts';
import { modelActions } from './index.ts';

const registry = createActionRegistry([...modelActions, criticoQueryAction]);

async function criar(acao: string, params: Record<string, unknown>): Promise<{ p: Project; premissas: readonly string[] }> {
  const p = createEmptyProject('t', 'pt');
  let seq = 0;
  const ctx: ActionContext = { sessionId: 't', pluginId: null, rev: 1, read: () => structuredClone(p) as unknown as ProjectSnapshot, newId: (x) => `${x}_${++seq}` };
  const r = await registry.run(acao, params as never, ctx);
  for (const c of (r.commands ?? []) as Command[]) applyCommand(p, c);
  return { p, premissas: (r.result as { premissas: string[] }).premissas };
}

const nomes = (p: Project): string[] => Object.values(p.elements).flatMap((e) => (e.kind === 'room' ? [(e as { name: string }).name] : []));

describe('programa de família nas ações de criar casa', () => {
  it('3 quartos sem dizer banheiros saem com suíte e banheiro social, também com os campos em "programa"', async () => {
    const { p, premissas } = await criar('casa.criar', { programa: { quartos: 3, escritorio: true } });
    expect(nomes(p)).toContain('Banheiro Social');
    expect(nomes(p).some((n) => n.startsWith('Banheiro Suíte'))).toBe(true);
    expect(premissas.join(' ')).toContain('1 suíte');
  });

  it('quem diz o número de banheiros fica com ele', async () => {
    const { p } = await criar('casa.criar', { quartos: 3, banheiros: 1 });
    expect(nomes(p).filter((n) => n.startsWith('Banheiro'))).toHaveLength(1);
  });

  it('sobrado com andar sobre a varanda não deixa pilar solto no meio dela', async () => {
    const { p } = await criar('sobrado.criar', { quartosSuperior: 4, quartosTerreo: 0, suites: 2, lavabo: true, garagem: 1, varanda: true, terrenoLargura: 10, terrenoProfundidade: 25 });
    const pilares = Object.values(p.elements).filter(isColumn).filter((c) => c.levelId === 'lv_0');
    expect(pilares.length).toBeGreaterThan(0);
    const ctx: ActionContext = { sessionId: 't', pluginId: null, rev: 1, read: () => structuredClone(p) as unknown as ProjectSnapshot, newId: (x) => `${x}_c` };
    const rel = (await registry.run('projeto.criticar', {}, ctx)).result as { achados: { regraId: string }[] };
    expect(rel.achados.map((a) => a.regraId)).not.toContain('rac.pilar_solto');
  });
});
