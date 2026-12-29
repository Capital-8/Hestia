/**
 * Prova dos exemplos de ação (p1-plugin): os dois manifestos passam no validador REAL do app, os handlers de `main.js`
 * rodam com um `ctx` falso (portas de ação de verdade, com permissões) e o exemplo `cotas-por-lado` publica
 * `com.exemplo:cotas.lado` no catálogo contribuído.
 *
 * O `ctx` falso usa `pluginActionsApi`, o mesmo portão do host: cada `run` confere a concessão e devolve
 * `{ commands? }`. O teste confere as 4 chamadas a `parede.criar`, o lote de cotas vindo de `cotas.automaticas`, a
 * prévia (`{ proposal }`) do comando da faixa e `PermissionDeniedError` quando falta a permissão do grupo.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ActionContext } from '@hestia/action-api';
import {
  PermissionDeniedError,
  pluginActionsApi,
  validateManifestAny,
  type ActionOutcome,
  type ActionPort,
  type ActionSummary,
  type PluginActionsApi,
  type PluginManifestV2,
} from '@hestia/plugin-api';
import { describe, expect, it } from 'vitest';
import { contributedActionDefs } from '../../apps/web/src/plugins/actionPorts.ts';

const RAIZ = path.resolve(import.meta.dirname, '../..');
const EXEMPLOS = path.join(RAIZ, 'plugins-exemplo');

interface Comando {
  readonly type: string;
  readonly [k: string]: unknown;
}

interface Chamada {
  readonly id: string;
  readonly params: Readonly<Record<string, unknown>>;
}

interface ProjetoFake {
  readonly levels: Array<{ id: string }>;
  readonly wallTypes: Record<string, unknown>;
}

interface Contexto {
  readonly pluginId: string;
  readonly log: { info(text: unknown): void; warn(text: unknown): void; error(text: unknown): void };
  readonly model: { read(): Promise<ProjetoFake> };
  readonly actions: PluginActionsApi;
}

type Handler = (ctx: Contexto, params?: Readonly<Record<string, unknown>>) => Promise<unknown>;

interface ModuloAssistente {
  interpretarFrase(frase: string): { largura: number; profundidade: number } | null;
  interpretar: Handler;
}

interface ModuloCotas {
  cotasPorLado: Handler;
  aplicar: Handler;
}

interface Proposta {
  readonly label?: string;
  readonly commands?: readonly Comando[];
  readonly note?: string;
}

/** Lê e valida o manifesto com o MESMO validador do app (`validateManifestAny` cobre o 2.x). */
function manifesto(pasta: string): PluginManifestV2 {
  const bruto: unknown = JSON.parse(readFileSync(path.join(EXEMPLOS, pasta, 'manifest.json'), 'utf8'));
  const r = validateManifestAny(bruto);
  if (!r.ok) throw new Error(`${pasta}: ${JSON.stringify(r.issues)}`);
  return r.manifest;
}

/** Importa o `main.js` do exemplo (o código do suplemento, fora do bundle do app). */
async function importar<T>(pasta: string): Promise<T> {
  const url = pathToFileURL(path.join(EXEMPLOS, pasta, 'main.js')).href;
  return (await import(/* @vite-ignore */ url)) as T;
}

const RESUMOS: Readonly<Record<string, ActionSummary>> = {
  'parede.criar': {
    id: 'parede.criar',
    group: 'model',
    permission: 'actions.model',
    title: { pt: 'Criar parede', en: 'Create wall' },
    mutates: true,
  },
  'cotas.automaticas': {
    id: 'cotas.automaticas',
    group: 'docs',
    permission: 'actions.docs',
    title: { pt: 'Gerar cotas automáticas', en: 'Generate automatic dimensions' },
    mutates: true,
  },
};

/** Comandos determinísticos por parâmetro: o mesmo pedido devolve o mesmo lote (como a prévia espera). */
function comandosDe(id: string, params: Readonly<Record<string, unknown>>): Comando[] {
  if (id === 'parede.criar') {
    const a = params['a'] as { x?: number; y?: number } | undefined;
    return [{ type: 'addWall', wall: { id: `w_${a?.x ?? 0}_${a?.y ?? 0}`, a: params['a'], b: params['b'] } }];
  }
  const lados = String(params['lados'] ?? 'todos');
  return [
    { type: 'addDimension', dimension: { id: `dim_${lados}_0` } },
    { type: 'addDimension', dimension: { id: `dim_${lados}_1` } },
  ];
}

/** Porta de ações em memória: registra cada chamada e devolve comandos, sem aplicar nada. */
function portaDeAcoes(chamadas: Chamada[]): ActionPort {
  return {
    list: () => Object.values(RESUMOS),
    describe: (id) => RESUMOS[id],
    run: async (id, params) => {
      chamadas.push({ id, params });
      return { commands: comandosDe(id, params) } satisfies ActionOutcome;
    },
  };
}

/** `ctx` falso com o portão REAL de permissões (`pluginActionsApi`) em volta da porta em memória. */
function contexto(grants: readonly string[]): { ctx: Contexto; chamadas: Chamada[]; logs: string[] } {
  const chamadas: Chamada[] = [];
  const logs: string[] = [];
  const anotar = (text: unknown): void => void logs.push(String(text));
  const ctx: Contexto = {
    pluginId: 'teste.plugins',
    log: { info: anotar, warn: anotar, error: anotar },
    model: { read: async () => ({ levels: [{ id: 'lv_0' }], wallTypes: { wt_alv14: {} } }) },
    actions: pluginActionsApi(portaDeAcoes(chamadas), 'teste.plugins', () => grants),
  };
  return { ctx, chamadas, logs };
}

describe('manifestos dos exemplos de ação', () => {
  it('assistente-ia: pede model.read + actions.model e mantém comando, faixa e diálogo', () => {
    const m = manifesto('assistente-ia');
    expect(m.runtime).toBe('script');
    expect(m.capabilities).toEqual(
      expect.arrayContaining(['model.read', 'actions.model', 'ui.commands', 'ui.ribbon', 'ui.dialogs']),
    );
    expect(m.capabilities).toHaveLength(6);
    // O lote proposto é aplicado pelo host na prévia; o caminho de ensaio/aplicação exige `model.write`.
    expect(m.capabilities).toContain('model.write');
    expect(m.contributes.commands?.map((c) => c.id)).toEqual(['abrir']);
    expect(m.contributes.dialogs?.[0]?.id).toBe('pedido');
  });

  it('cotas-por-lado: publica cotas.lado (docs) e pede as permissões do fluxo', () => {
    const m = manifesto('cotas-por-lado');
    expect(m.id).toBe('com.exemplo');
    expect(m.capabilities).toEqual(
      expect.arrayContaining([
        'model.read',
        'model.write',
        'actions.docs',
        'actions.contribute',
        'ui.commands',
        'ui.ribbon',
        'ui.dialogs',
      ]),
    );
    expect(m.capabilities).toHaveLength(7);
    const acao = m.contributes.actions?.[0];
    expect(acao).toMatchObject({ id: 'cotas.lado', group: 'docs', mutates: true, handler: 'cotasPorLado' });
    // O catálogo do host usa `<pluginId>:<id>` — o nome dourado do plano, com a gramática de ação.
    expect(`${m.id}:${acao?.id}`).toBe('com.exemplo:cotas.lado');
    // O comando da faixa abre o diálogo; o botão do diálogo chama o handler que devolve `{ proposal }`.
    expect(m.contributes.commands?.[0]?.run).toEqual({ type: 'dialog', ref: 'parametros' });
    expect(m.contributes.dialogs?.[0]?.actions[0]?.run).toEqual({ type: 'handler', ref: 'aplicar' });
  });

  it('cotas-por-lado: a definição contribuída sai com o id de catálogo e chama o handler real', async () => {
    const m = manifesto('cotas-por-lado');
    const mod = await importar<ModuloCotas>('cotas-por-lado');
    const { ctx, chamadas } = contexto(['model.read', 'actions.docs']);
    const acoes = m.contributes.actions ?? [];
    const defs = contributedActionDefs(m.id, acoes, async (handler, params) => {
      if (handler !== 'cotasPorLado') throw new Error(`handler desconhecido: ${handler}`);
      return mod.cotasPorLado(ctx, params);
    });
    expect(defs.map((d) => d.id)).toEqual(['com.exemplo:cotas.lado']);
    const def = defs[0];
    if (!def) throw new Error('ação contribuída ausente');
    const saida = await def.run({} as ActionContext, { levelId: 'lv_0', lados: 'norte' });
    expect(saida.commands).toEqual(comandosDe('cotas.automaticas', { lados: 'norte' }));
    expect(chamadas).toEqual([{ id: 'cotas.automaticas', params: { levelId: 'lv_0', lados: 'norte' } }]);
  });
});

describe('assistente-ia: regra fixa consumindo parede.criar', () => {
  it('chama parede.criar 4 vezes e concatena os comandos na proposta', async () => {
    const mod = await importar<ModuloAssistente>('assistente-ia');
    const { ctx, chamadas } = contexto(['model.read', 'actions.model']);

    expect(mod.interpretarFrase('sala 3,5 x 4')).toEqual({ largura: 3.5, profundidade: 4 });
    const saida = (await mod.interpretar(ctx, { frase: 'sala 4x5' })) as { proposal?: Proposta };

    expect(chamadas.map((c) => c.id)).toEqual(['parede.criar', 'parede.criar', 'parede.criar', 'parede.criar']);
    expect(chamadas.map((c) => c.params)).toEqual([
      { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, levelId: 'lv_0', typeId: 'wt_alv14', height: 2.8 },
      { a: { x: 4, y: 0 }, b: { x: 4, y: 5 }, levelId: 'lv_0', typeId: 'wt_alv14', height: 2.8 },
      { a: { x: 4, y: 5 }, b: { x: 0, y: 5 }, levelId: 'lv_0', typeId: 'wt_alv14', height: 2.8 },
      { a: { x: 0, y: 5 }, b: { x: 0, y: 0 }, levelId: 'lv_0', typeId: 'wt_alv14', height: 2.8 },
    ]);
    expect(saida.proposal?.label).toBe('Sala 4 x 5 m');
    expect(saida.proposal?.commands).toHaveLength(4);
    expect(saida.proposal?.commands?.every((c) => c.type === 'addWall')).toBe(true);
  });

  it('frase fora da regra devolve mensagem, não proposta, e não chama o host', async () => {
    const mod = await importar<ModuloAssistente>('assistente-ia');
    const { ctx, chamadas } = contexto(['model.read', 'actions.model']);
    const saida = (await mod.interpretar(ctx, { frase: 'uma casa bonita' })) as {
      proposal?: unknown;
      message?: { pt: string };
    };
    expect(saida.proposal).toBeUndefined();
    expect(saida.message?.pt).toContain('Não entendi');
    expect(chamadas).toEqual([]);
  });
});

describe('cotas-por-lado: ação do host, prévia da faixa e permissões', () => {
  it('cotasPorLado devolve os comandos de cotas.automaticas e registra o resumo no log', async () => {
    const mod = await importar<ModuloCotas>('cotas-por-lado');
    const { ctx, chamadas, logs } = contexto(['model.read', 'actions.docs']);
    const saida = (await mod.cotasPorLado(ctx, { levelId: 'lv_0', lados: 'sul', offset: 1.5 })) as {
      commands?: readonly Comando[];
    };
    expect(chamadas).toEqual([
      { id: 'cotas.automaticas', params: { levelId: 'lv_0', lados: 'sul', offset: 1.5 } },
    ]);
    expect(saida.commands).toEqual(comandosDe('cotas.automaticas', { lados: 'sul' }));
    expect(logs.join('\n')).toContain('2 cota(s)');
  });

  it('o comando da faixa devolve o MESMO lote em `proposal` (prévia obrigatória)', async () => {
    const mod = await importar<ModuloCotas>('cotas-por-lado');
    const direto = contexto(['model.read', 'actions.docs']);
    const diretoSaida = (await mod.cotasPorLado(direto.ctx, { levelId: 'lv_0', lados: 'norte' })) as {
      commands?: readonly Comando[];
    };

    const pelaFaixa = contexto(['model.read', 'actions.docs']);
    const saida = (await mod.aplicar(pelaFaixa.ctx, { lado: 'norte', offset: 1 })) as { proposal?: Proposta };
    expect(pelaFaixa.chamadas).toEqual([
      { id: 'cotas.automaticas', params: { levelId: 'lv_0', lados: 'norte', offset: 1 } },
    ]);
    expect(saida.proposal?.label).toBe('Cotas automáticas (norte)');
    expect(saida.proposal?.commands).toEqual(diretoSaida.commands);
  });

  it('sem a permissão do grupo, o portão real recusa com PermissionDeniedError', async () => {
    const assistente = await importar<ModuloAssistente>('assistente-ia');
    const semModelo = contexto(['model.read']); // falta actions.model
    await expect(assistente.interpretar(semModelo.ctx, { frase: 'sala 4x5' })).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(assistente.interpretar(semModelo.ctx, { frase: 'sala 4x5' })).rejects.toMatchObject({
      capability: 'actions.model',
    });
    expect(semModelo.chamadas).toEqual([]);

    const cotas = await importar<ModuloCotas>('cotas-por-lado');
    const semDocs = contexto(['model.read']); // falta actions.docs
    await expect(cotas.cotasPorLado(semDocs.ctx, { levelId: 'lv_0' })).rejects.toMatchObject({
      name: 'PermissionDeniedError',
      capability: 'actions.docs',
    });
  });
});
