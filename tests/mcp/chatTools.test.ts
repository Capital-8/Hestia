import { describe, expect, it } from 'vitest';
import { ActionError } from '../../packages/action-api/src/types.ts';
import {
  CHAT_SYSTEM_PROMPT,
  CHAT_TOOLS,
  CHAT_TOOL_RESULT_MAX,
  executeChatTool,
  type ChatToolPorts,
} from '../../tools/hestia-mcp/src/chatTools.ts';
import type { ApplyOptions, ApplyResult } from '../../tools/hestia-mcp/src/host.ts';

function portas(overrides: Partial<ChatToolPorts> = {}): ChatToolPorts {
  return {
    query: async () => undefined,
    listActions: async () => [],
    describeAction: async () => undefined,
    runAction: async () => ({ rev: 0, commands: [] }),
    apply: async () => ({
      ok: true,
      applied: 0,
      rev: 0,
      rehearsal: { created: 0, changed: 0, deleted: 0, errors: [] },
    }),
    capture: async () => ({ kind: 'plan', mime: 'image/png', base64: 'AAAA', width: 1600, height: 1200 }),
    ...overrides,
  };
}

function corpo(valor: unknown): string {
  return JSON.stringify(valor);
}

describe('CHAT_TOOLS', () => {
  it('expõe as cinco ferramentas enxutas no formato OpenAI', () => {
    expect(CHAT_TOOLS.map((tool) => tool.function.name)).toEqual([
      'hestia_query',
      'hestia_schema',
      'hestia_action',
      'hestia_undo',
      'hestia_capture',
      'hestia_busca_referencia',
      'hestia_etapa_movel',
    ]);
    for (const tool of CHAT_TOOLS) {
      expect(tool.type).toBe('function');
      expect(tool.function.parameters).toMatchObject({ type: 'object' });
    }
    const acao = CHAT_TOOLS.find((tool) => tool.function.name === 'hestia_action');
    expect(acao?.function.description).toContain('apply=false');
    expect(acao?.function.description).toContain('apply=true');
  });
});

describe('executeChatTool', () => {
  it('consulta o host e devolve resumo curto', async () => {
    const pedidos: Array<{ kind: string; params: unknown }> = [];
    const resultado = await executeChatTool(
      'hestia_query',
      { kind: 'niveis.listar' },
      portas({
        query: async (kind, params) => {
          pedidos.push({ kind, params });
          return { levels: [{ id: 'lv_0' }, { id: 'lv_1' }] };
        },
      }),
    );
    expect(pedidos).toEqual([{ kind: 'niveis.listar', params: {} }]);
    expect(resultado.detail).toBe('2 níveis');
    expect(resultado.result).toEqual({ kind: 'niveis.listar', result: { levels: [{ id: 'lv_0' }, { id: 'lv_1' }] } });
  });

  it('lista o catálogo ou descreve uma ação', async () => {
    const catalogo = await executeChatTool(
      'hestia_schema',
      {},
      portas({
        listActions: async () => [
          {
            id: 'nivel.criar',
            group: 'model',
            permission: 'actions.model',
            title: { pt: 'Criar nível', en: 'Create level' },
            mutates: true,
          },
        ],
      }),
    );
    expect(catalogo.detail).toBe('1 ações');
    expect(catalogo.result).toEqual({ count: 1, actions: { model: 'nivel.criar' } });

    await expect(
      executeChatTool('hestia_schema', { id: 'sumiu' }, portas({ describeAction: async () => undefined })),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('ensaia por padrão e não aplica o lote', async () => {
    const aplicados: ApplyOptions[] = [];
    const resultado = await executeChatTool(
      'hestia_action',
      { id: 'parede.criar', params: { levelId: 'lv_0' } },
      portas({
        runAction: async () => ({ rev: 7, commands: [{ wall: { id: 'w1' } }], result: { id: 'w1' } }),
        apply: async (_id, _commands, options) => {
          aplicados.push(options);
          const resposta: ApplyResult = {
            ok: true,
            applied: 0,
            rev: 7,
            rehearsal: { created: 1, changed: 0, deleted: 0, errors: [] },
          };
          return resposta;
        },
      }),
    );
    expect(aplicados).toEqual([{ baseRev: 7, dryRun: true }]);
    expect(resultado.detail).toContain('ensaio: 1 comandos +1');
    expect(resultado.result).toMatchObject({ dryRun: true, applied: false, diff: { created: 1 } });
  });

  it('apply=true aplica o lote atômico com a revisão da ação', async () => {
    const chamadas: Array<{ id: string; commands: readonly unknown[]; options: ApplyOptions }> = [];
    const resultado = await executeChatTool(
      'hestia_action',
      { id: 'parede.criar', params: {}, apply: true },
      portas({
        runAction: async () => ({ rev: 7, commands: [{ wall: { id: 'w1' } }] }),
        apply: async (id, commands, options) => {
          chamadas.push({ id, commands, options });
          return {
            ok: true,
            applied: 1,
            rev: 8,
            rehearsal: { created: 1, changed: 0, deleted: 0, errors: [] },
          };
        },
      }),
    );
    // Toda gravação é precedida do ensaio do MESMO lote.
    expect(chamadas).toHaveLength(2);
    expect(chamadas[0]?.options).toEqual({ baseRev: 7, dryRun: true });
    expect(chamadas[1]?.id).toBe('parede.criar');
    expect(chamadas[1]?.options).toEqual({ baseRev: 7 });
    expect(resultado.detail).toBe('aplicado: 1 (rev 8)');
    expect(resultado.result).toMatchObject({ dryRun: false, applied: true, appliedCommands: 1, rev: 8 });
  });

  it('captura devolve só metadados, sem base64', async () => {
    const resultado = await executeChatTool(
      'hestia_capture',
      { kind: 'plan', levelId: 'lv_0', width: 800, height: 600 },
      portas({
        capture: async (request) => ({
          kind: request.kind,
          mime: 'image/png',
          base64: 'x'.repeat(4_000_000),
          width: request.width ?? 1600,
          height: request.height ?? 1200,
        }),
      }),
    );
    expect(resultado.detail).toBe('png 800x600');
    expect(resultado.result).toEqual({ kind: 'plan', mime: 'image/png', width: 800, height: 600 });
    expect(corpo(resultado.result)).not.toContain('xxxx');
  });

  it('recusa argumentos inválidos e nome desconhecido', async () => {
    const casos: Array<[string, unknown]> = [
      ['hestia_query', {}],
      ['hestia_query', { kind: 7 }],
      ['hestia_query', { kind: 'x', params: 'nao-objeto' }],
      ['hestia_action', { id: '' }],
      ['hestia_action', { id: 'x', apply: 'sim' }],
      ['hestia_capture', { kind: 'planta' }],
      ['hestia_capture', { kind: 'plan', width: 10 }],
      ['hestia_desconhecida', {}],
    ];
    for (const [name, args] of casos) {
      const erro = await executeChatTool(name, args, portas()).then(
        () => undefined,
        (motivo: unknown) => motivo,
      );
      expect(erro).toBeInstanceOf(ActionError);
      expect((erro as ActionError).code).toBe('invalid_params');
    }
  });

  it('encurta resultado gigante antes de voltar ao modelo', async () => {
    const resultado = await executeChatTool(
      'hestia_query',
      { kind: 'elementos.listar' },
      portas({ query: async () => ({ items: Array.from({ length: 600 }, (_, i) => `elemento-${i}-${'x'.repeat(12)}`) }) }),
    );
    expect(corpo(resultado.result).length).toBeLessThanOrEqual(CHAT_TOOL_RESULT_MAX);
    expect(resultado.result).toMatchObject({ truncated: true });
  });
});


describe('política de gravação do chat', () => {
  const comando = { wall: { id: 'w1' } };
  const aplicarPortas = (extra: Partial<ChatToolPorts>, chamadas: ApplyOptions[]): ChatToolPorts =>
    portas({
      runAction: async () => ({ rev: 7, commands: [comando] }),
      apply: async (_id, _c, options) => {
        chamadas.push(options);
        return { ok: true, applied: options.dryRun ? 0 : 1, rev: 8, rehearsal: { created: 1, changed: 0, deleted: 0, errors: [] } };
      },
      ...extra,
    });

  it('cartão recusado: ensaia, não grava e avisa o modelo (discarded)', async () => {
    const chamadas: ApplyOptions[] = [];
    const perguntas: string[] = [];
    const r = await executeChatTool(
      'hestia_action',
      { id: 'parede.criar', apply: true },
      aplicarPortas(
        { contexto: { group: 'g1', permitir: async (p) => { perguntas.push(p.summary); return false; }, aoAplicar: () => { throw new Error('não deveria'); } } },
        chamadas,
      ),
    );
    expect(chamadas).toEqual([{ baseRev: 7, dryRun: true }]);
    expect(perguntas).toEqual(['1 comandos +1']);
    expect(r.result).toMatchObject({ applied: false, discarded: true });
  });

  it('cartão aceito: grava com o mesmo group e avisa o lote aplicado', async () => {
    const chamadas: ApplyOptions[] = [];
    let avisos = 0;
    await executeChatTool(
      'hestia_action',
      { id: 'parede.criar', apply: true },
      aplicarPortas({ contexto: { group: 'g1', permitir: async () => true, aoAplicar: () => { avisos += 1; } } }, chamadas),
    );
    expect(chamadas).toEqual([{ baseRev: 7, dryRun: true }, { baseRev: 7, group: 'g1' }]);
    expect(avisos).toBe(1);
  });

  it('apply=false só ensaia e nunca pergunta', async () => {
    const chamadas: ApplyOptions[] = [];
    await executeChatTool(
      'hestia_action',
      { id: 'parede.criar' },
      aplicarPortas({ contexto: { group: 'g1', permitir: async () => { throw new Error('não deveria'); }, aoAplicar: () => undefined } }, chamadas),
    );
    expect(chamadas).toEqual([{ baseRev: 7, dryRun: true }]);
  });

  it('hestia_undo usa a porta de desfazer e devolve a recusa como resultado', async () => {
    const ok = await executeChatTool('hestia_undo', {}, portas({ undo: async () => ({ ok: true, rev: 3 }) }));
    expect(ok.result).toEqual({ undone: true, rev: 3 });
    const recusa = await executeChatTool(
      'hestia_undo',
      {},
      portas({ undo: async () => ({ ok: false, code: 'undo_not_mine', message: 'o topo não é seu' }) }),
    );
    expect(recusa.result).toMatchObject({ undone: false, code: 'undo_not_mine' });
    await expect(executeChatTool('hestia_undo', {}, portas())).rejects.toBeInstanceOf(ActionError);
  });
});

describe('prompt de modelagem', () => {
  it('manda laje/telhado pela face externa e piso/forro pela face interna, nunca pelo eixo', () => {
    expect(CHAT_SYSTEM_PROMPT).toMatch(/NUNCA use o eixo/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/laje\.criar[\s\S]{0,60}modo:"perimetro"/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/piso\.criar[\s\S]{0,60}modo:"ambiente"/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/ambienteId/);
  });

  it('manda agir em paralelo, com os parâmetros no prompt, para caber no teto de rodadas', () => {
    expect(CHAT_SYSTEM_PROMPT).toMatch(/em paralelo/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/parede\.criar[^{]*\{a:/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/abertura\.criar \{hostId/);
  });

  it('manda prender o topo das paredes ao telhado', () => {
    expect(CHAT_SYSTEM_PROMPT).toMatch(/attachTopToRoof:true/);
  });

  it('não limita a uma consulta só (alterar o que existe exige ler antes)', () => {
    expect(CHAT_SYSTEM_PROMPT).not.toMatch(/UMA consulta/);
    expect(CHAT_SYSTEM_PROMPT).toMatch(/elementos\.listar/);
  });
});
