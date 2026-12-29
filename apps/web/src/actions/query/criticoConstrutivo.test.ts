import { describe, expect, it } from 'vitest';
import { createActionRegistry, type ActionContext, type JsonValue, type ProjectSnapshot } from '@hestia/action-api';
import { applyCommand, createEmptyProject, type Command, type Project, type Wall } from '@hestia/model';
import { analisarConstrutivo, criarCacheConstrutivo } from '@hestia/engine';
import { modelActions } from '../model/index.ts';
import { projectActions } from '../project/index.ts';
import { createQueryActions } from './index.ts';

const registry = createActionRegistry([...modelActions, ...projectActions, ...createQueryActions()]);

class Montagem {
  projeto: Project;
  seq = 0;
  constructor(nome: string) {
    this.projeto = structuredClone(createEmptyProject(nome, 'pt'));
  }
  ctx(): ActionContext {
    return {
      sessionId: 'critico-construtivo',
      pluginId: null,
      rev: 1,
      read: () => structuredClone(this.projeto) as unknown as ProjectSnapshot,
      newId: (prefix) => `${prefix}_${++this.seq}`,
    };
  }
  async rodar(id: string, params: Readonly<Record<string, JsonValue>> = {}): Promise<unknown> {
    const saida = await registry.run(id, params, this.ctx());
    for (const c of (saida.commands ?? []) as readonly Command[]) applyCommand(this.projeto, c);
    return saida.result;
  }
}

/** Projeto grande gerado por ações: 8 pavimentos, uma casa completa em cada um (centenas de elementos). */
async function gerarGrande(): Promise<Project> {
  const m = new Montagem('critico-grande');
  const niveis = ['lv_0', 'lv_1'];
  for (let i = 2; i < 8; i++) {
    const r = (await m.rodar('nivel.criar', { name: `Pavimento ${i + 1}`, elevation: i * 3 })) as { id: string };
    niveis.push(r.id);
  }
  for (let i = 0; i < niveis.length; i++) {
    await m.rodar('casa.criar', {
      levelId: niveis[i]!,
      origem: { x: i * 30, y: 0 },
      quartos: 4,
      suites: 4,
      banheiros: 4,
      cozinhaIntegrada: true,
      lavanderia: true,
      largura: 18,
      profundidade: 11.5,
      telhado: true,
    });
  }
  return m.projeto;
}

describe('verificador construtivo dentro do app', () => {
  it('projeto.criticar devolve achados construtivos graves com mensagem e sugestão traduzidas', async () => {
    const m = new Montagem('casa-critico');
    await m.rodar('casa.criar', {
      levelId: 'lv_0',
      quartos: 2,
      suites: 1,
      banheiros: 2,
      cozinhaIntegrada: false,
      lavanderia: true,
      largura: 12,
      profundidade: 9,
      telhado: true,
    });
    // A casa gerada abre as portas externas para fora: inverte uma para provocar o achado.
    const paredesExternas = new Set(
      Object.values(m.projeto.elements)
        .filter((e): e is Wall => e.kind === 'wall' && e.typeId === m.projeto.defaults.wallTypeId)
        .map((w) => w.id),
    );
    for (const porta of Object.values(m.projeto.elements)) {
      if (porta.kind !== 'door' || !paredesExternas.has(porta.hostId)) continue;
      applyCommand(m.projeto, { type: 'updateElements', ids: [porta.id], patch: { flipFacing: !porta.flipFacing } });
    }
    const rel = (await m.rodar('projeto.criticar')) as {
      grave: number;
      achados: Array<{ regraId: string; familia: string; nivel: string; mensagem: string; sugestao: string }>;
    };
    const construtivos = rel.achados.filter((a) => a.familia === 'construtivo');
    expect(construtivos.length).toBeGreaterThan(0);
    expect(construtivos.some((a) => a.regraId === 'constr.porta_externa' && a.nivel === 'grave')).toBe(true);
    expect(rel.grave).toBeGreaterThanOrEqual(1);
    for (const a of construtivos) {
      expect(a.mensagem.length).toBeGreaterThan(10);
      expect(a.sugestao.length).toBeGreaterThan(10);
      expect(`${a.mensagem} ${a.sugestao}`).not.toMatch(/\b(norma|lei|artigo)\b/i);
    }
  });

  it('projeto sem construção reprova no verificador e tem nota zero', async () => {
    const m = new Montagem('vazio');
    const falhas = analisarConstrutivo(m.projeto, criarCacheConstrutivo()).achados ?? [];
    expect(falhas.some((a) => a.regraId === 'constr.sem_construcao' && a.nivel === 'grave')).toBe(true);
    const rel = (await m.rodar('projeto.criticar')) as { notaGeral: number; grave: number };
    expect(rel.notaGeral).toBe(0);
    expect(rel.grave).toBe(1);
  });

  it('projeto grande gerado por ação roda com teto folgado e reutiliza o cache por assinatura', async () => {
    const p = await gerarGrande();
    expect(Object.keys(p.elements).length).toBeGreaterThan(500);

    const cache = criarCacheConstrutivo();
    const t0 = performance.now();
    const r1 = analisarConstrutivo(p, cache);
    const t1 = performance.now();
    expect(r1.checagens.length).toBeGreaterThan(30);
    expect(t1 - t0).toBeLessThan(20_000);
    expect(cache.contagem.recalculosProjeto).toBe(1);
    const recalcs = { ...cache.contagem.recalculosNivel };

    const t2 = performance.now();
    const r2 = analisarConstrutivo(structuredClone(p), cache);
    const t3 = performance.now();
    expect(r2.checagens.map((c) => c.ok)).toEqual(r1.checagens.map((c) => c.ok));
    expect(t3 - t2).toBeLessThan(1_000);
    expect(cache.contagem.recalculosProjeto).toBe(1);
    expect(cache.contagem.recalculosNivel).toEqual(recalcs);

    const p2 = structuredClone(p);
    const parede = Object.values(p2.elements).find((e): e is Wall => e.kind === 'wall' && e.levelId === 'lv_0')!;
    parede.b = { x: parede.a.x + (parede.b.x - parede.a.x) * 0.99, y: parede.a.y + (parede.b.y - parede.a.y) * 0.99 };
    analisarConstrutivo(p2, cache);
    expect(cache.contagem.recalculosNivel.lv_0).toBe((recalcs.lv_0 ?? 0) + 1);
    for (const lv of p.levels.map((l) => l.id).filter((id) => id !== 'lv_0')) {
      expect(cache.contagem.recalculosNivel[lv], lv).toBe(recalcs[lv] ?? 0);
    }
  }, 60_000);
});
