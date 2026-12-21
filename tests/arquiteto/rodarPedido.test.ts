import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateProject } from '@hestia/model';
import type { ChatCriticReport } from '@hestia/action-api';
import {
  lerAmbienteIa,
  redigirSegredo,
  rodarPedido,
} from '../../tools/arquiteto/rodar-pedido.mts';

const pastas: string[] = [];

afterEach(() => {
  for (const pasta of pastas.splice(0)) rmSync(pasta, { recursive: true, force: true });
});

function pastaTemp(): string {
  const pasta = mkdtempSync(join(tmpdir(), 'hestia-arquiteto-'));
  pastas.push(pasta);
  return pasta;
}

type Passo =
  | { readonly tipo: 'texto'; readonly texto: string }
  | {
      readonly tipo: 'ferramentas';
      readonly texto?: string;
      readonly chamadas: readonly {
        readonly id?: string;
        readonly nome: string;
        readonly argumentos: Record<string, unknown>;
      }[];
    }
  | { readonly tipo: 'http_erro'; readonly status: number; readonly corpo: string };

interface ChamadaCapturada {
  readonly url: string;
  readonly headers: Headers;
  readonly body: Record<string, unknown>;
}

function prepararFetch(passos: readonly Passo[]): {
  fetch: typeof globalThis.fetch;
  chamadas: ChamadaCapturada[];
} {
  const chamadas: ChamadaCapturada[] = [];
  let indice = 0;
  const falso = async (entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const passo = passos[indice];
    indice += 1;
    const url =
      typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.toString() : entrada.url;
    const textoCorpo = typeof init?.body === 'string' ? init.body : '';
    let body: Record<string, unknown> = {};
    try {
      const lido: unknown = JSON.parse(textoCorpo);
      if (typeof lido === 'object' && lido !== null && !Array.isArray(lido)) {
        body = lido as Record<string, unknown>;
      }
    } catch {
      body = {};
    }
    chamadas.push({ url, headers: new Headers(init?.headers), body });
    if (!passo) throw new Error(`roteiro esgotado na chamada ${indice}`);
    if (passo.tipo === 'http_erro') {
      return new Response(passo.corpo, {
        status: passo.status,
        headers: { 'content-type': 'application/json' },
      });
    }
    const delta: Record<string, unknown> = {};
    if (passo.tipo === 'texto') {
      delta.content = passo.texto;
    } else {
      if (passo.texto) delta.content = passo.texto;
      delta.tool_calls = passo.chamadas.map((chamada, i) => ({
        index: i,
        id: chamada.id ?? `call_${indice}_${i}`,
        type: 'function',
        function: { name: chamada.nome, arguments: JSON.stringify(chamada.argumentos) },
      }));
    }
    const sse =
      `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n` +
      'data: [DONE]\n\n';
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  return { fetch: falso as unknown as typeof globalThis.fetch, chamadas };
}

function ambiente(key: string): Record<string, string> {
  return {
    HESTIA_IA_BASE: 'https://exemplo.invalid/v1/',
    HESTIA_IA_MODELO: 'modelo-simulado',
    HESTIA_IA_CHAVE: key,
  };
}

function relatorioCritico(grave: boolean): ChatCriticReport {
  return {
    notaGeral: grave ? 6.5 : 10,
    grave: grave ? 1 : 0,
    importante: 0,
    observacao: 0,
    porPavimento: [
      { pavimentoId: 'lv_0', nome: 'Térreo', nota: grave ? 6.5 : 10, grave: grave ? 1 : 0, importante: 0, observacao: 0 },
    ],
    achados: grave
      ? [
          {
            regraId: 'constr.porta_externa',
            familia: 'construtivo',
            nivel: 'grave',
            pavimentoId: 'lv_0',
            pavimentoNome: 'Térreo',
            titulo: 'Porta externa abrindo para dentro',
            mensagem: 'Porta externa de giro abre para o interior.',
            sugestao: 'Inverter o sentido de abertura.',
            elementoIds: ['o_1'],
          },
        ]
      : [],
  };
}

const PROGRAMA_CASA = {
  levelId: 'lv_0',
  quartos: 1,
  suites: 0,
  banheiros: 1,
  cozinhaIntegrada: false,
  lavanderia: false,
  telhado: false,
  largura: 6.2,
  profundidade: 7.8,
};

describe('rodar-pedido: teste final do Arquiteto com modelo simulado', () => {
  it('aprova automaticamente o fluxograma e a confirmação antes de aplicar', async () => {
    const chave = 'chave-secreta-fluxograma-001';
    const roteiro: Passo[] = [
      {
        tipo: 'ferramentas',
        chamadas: [
          {
            id: 'c1',
            nome: 'hestia_action',
            argumentos: { id: 'fluxo.propor', params: { programa: PROGRAMA_CASA }, apply: false },
          },
        ],
      },
      {
        tipo: 'ferramentas',
        chamadas: [
          {
            id: 'c2',
            nome: 'hestia_action',
            argumentos: { id: 'casa.criar', params: PROGRAMA_CASA, apply: true },
          },
        ],
      },
      { tipo: 'texto', texto: 'Casa criada a partir do programa.' },
    ];
    const { fetch: fetchFalso, chamadas } = prepararFetch(roteiro);
    const pasta = pastaTemp();
    const resultado = await rodarPedido({
      pedido: 'Casa térrea com 1 quarto, 1 banheiro e telhado',
      env: ambiente(chave),
      fetch: fetchFalso,
      pastaSaida: pasta,
      criticar: async () => relatorioCritico(false),
    });

    expect(resultado.status).toBe('ok');
    expect(chamadas).toHaveLength(3);
    expect(chamadas[0]?.url).toBe('https://exemplo.invalid/v1/chat/completions');
    expect(chamadas[0]?.body['model']).toBe('modelo-simulado');
    expect(chamadas[0]?.body['stream']).toBe(true);
    expect(Array.isArray(chamadas[0]?.body['tools'])).toBe(true);
    expect(chamadas[0]?.headers.get('authorization')).toBe(`Bearer ${chave}`);

    expect(resultado.autoAprovacoes.some((a) => a.tipo === 'fluxograma')).toBe(true);
    expect(resultado.autoAprovacoes.some((a) => a.tipo === 'confirmacao')).toBe(true);
    expect(resultado.projeto.elements['tn_0']?.kind).toBe('terrain');
    expect(Object.keys(resultado.projeto.elements).length).toBeGreaterThan(2);
    expect(resultado.acoesAltoNivel).toContain('casa.criar');
    expect(resultado.contagemAcoes['fluxo.propor']).toBe(1);
    expect(resultado.contagemAcoes['casa.criar']).toBe(1);
    expect(resultado.contagemAcoesAplicadas['casa.criar']).toBe(1);

    expect(resultado.transcricao).toContain('Aprovação automática do fluxograma');
    expect(resultado.transcricao).toContain('Aprovação automática da confirmação antes de aplicar');
    expect(resultado.relatorio).toContain('Checagens construtivas');
    expect(resultado.relatorio).toContain('Checagens de fluxo');
    expect(resultado.relatorio).toContain('validateProject');
    expect(resultado.relatorio).toContain('Crítico arquitetônico');
    expect(resultado.relatorio).toContain('Contagem de ferramentas por tipo');
    expect(resultado.relatorio).toContain('Contagem de ações por tipo');
    expect(resultado.relatorio).toContain('Ações de alto nível usadas');
    expect(resultado.relatorio).toContain('casa.criar');

    expect(resultado.fluxogramaSvg.startsWith('<svg')).toBe(true);
    expect(resultado.fluxogramaSvg).toContain('data-fluxograma="casa"');

    for (const nome of ['projeto.hestia.json', 'transcricao.md', 'fluxograma.svg', 'relatorio.md']) {
      expect(existsSync(join(pasta, nome)), nome).toBe(true);
    }
    const projetoSalvo = migrateProject(JSON.parse(readFileSync(join(pasta, 'projeto.hestia.json'), 'utf8')));
    expect(projetoSalvo.elements['tn_0']?.kind).toBe('terrain');
    expect(Object.keys(projetoSalvo.elements).length).toBe(Object.keys(resultado.projeto.elements).length);
    expect(readFileSync(join(pasta, 'transcricao.md'), 'utf8')).not.toContain(chave);
    expect(readFileSync(join(pasta, 'relatorio.md'), 'utf8')).not.toContain(chave);
    expect(readFileSync(join(pasta, 'fluxograma.svg'), 'utf8')).not.toContain(chave);
    expect(JSON.stringify(resultado)).not.toContain(chave);
  });

  it('corrige na rodada seguinte uma falha apontada pelo crítico', async () => {
    const chave = 'chave-secreta-critico-002';
    let chamadasCritico = 0;
    const roteiro: Passo[] = [
      {
        tipo: 'ferramentas',
        chamadas: [
          {
            id: 'c1',
            nome: 'hestia_action',
            argumentos: { id: 'nivel.criar', params: { name: 'Pavimento 3', elevation: 6 }, apply: true },
          },
        ],
      },
      { tipo: 'texto', texto: 'Nível criado.' },
      {
        tipo: 'ferramentas',
        chamadas: [
          {
            id: 'c2',
            nome: 'hestia_action',
            argumentos: { id: 'nivel.criar', params: { name: 'Pavimento 4', elevation: 9 }, apply: true },
          },
        ],
      },
      { tipo: 'texto', texto: 'Correção aplicada.' },
    ];
    const { fetch: fetchFalso, chamadas } = prepararFetch(roteiro);
    const resultado = await rodarPedido({
      pedido: 'Crie os pavimentos superiores',
      env: ambiente(chave),
      fetch: fetchFalso,
      criticar: async () => {
        chamadasCritico += 1;
        return relatorioCritico(chamadasCritico === 1);
      },
    });

    expect(resultado.status).toBe('ok');
    expect(chamadasCritico).toBe(2);
    expect(resultado.criticas).toHaveLength(2);
    expect(resultado.criticas[0]?.grave).toBe(1);
    expect(resultado.criticas[1]?.grave).toBe(0);
    expect(chamadas).toHaveLength(4);
    expect(resultado.transcricao).toContain('Achados do crítico — rodada 1');
    expect(resultado.transcricao).toContain('constr.porta_externa');
    expect(resultado.transcricao).toContain('Revisão automática do fiscal');
    expect(resultado.transcricao).toContain('Achados do crítico — rodada 2');
    expect(resultado.contagemAcoes['nivel.criar']).toBe(2);
    expect(resultado.contagemAcoesAplicadas['nivel.criar']).toBe(2);
    const ultimoCorpo = chamadas[3]?.body;
    const mensagens = ultimoCorpo?.['messages'];
    expect(
      Array.isArray(mensagens) &&
        mensagens.some(
          (m) =>
            typeof m === 'object' &&
            m !== null &&
            'content' in m &&
            typeof (m as { content?: unknown }).content === 'string' &&
            (m as { content: string }).content.includes('Corrija os problemas'),
        ),
    ).toBe(true);
  });

  it('aborta com mensagem clara ao atingir o limite de rodadas', async () => {
    const chave = 'chave-secreta-rodadas-003';
    const roteiro: Passo[] = Array.from({ length: 8 }, (_, i) => ({
      tipo: 'ferramentas' as const,
      chamadas: [
        {
          id: `c${i}`,
          nome: 'hestia_query',
          argumentos: { kind: 'niveis.listar', params: {} },
        },
      ],
    }));
    const { fetch: fetchFalso, chamadas } = prepararFetch(roteiro);
    const resultado = await rodarPedido({
      pedido: 'Pedido que não termina',
      env: ambiente(chave),
      fetch: fetchFalso,
      maxRodadas: 2,
    });

    expect(resultado.status).toBe('limite_rodadas');
    expect(resultado.mensagem).toContain('limite de 2 rodadas');
    expect(chamadas).toHaveLength(2);
    expect(resultado.transcricao).toContain('limite de 2 rodadas');
    expect(resultado.relatorio).toContain('limite de 2 rodadas');
  });

  it('respeita o limite de tokens configurável', async () => {
    const chave = 'chave-secreta-tokens-004';
    const roteiro: Passo[] = [{ tipo: 'texto', texto: 'Resposta que não deve ser buscada.' }];
    const { fetch: fetchFalso, chamadas } = prepararFetch(roteiro);
    const resultado = await rodarPedido({
      pedido: 'Pedido com teto de tokens',
      env: ambiente(chave),
      fetch: fetchFalso,
      maxTokens: 100,
    });

    expect(resultado.status).toBe('limite_tokens');
    expect(resultado.mensagem).toContain('limite de 100 tokens');
    expect(chamadas).toHaveLength(0);
  });

  it('aborta com mensagem clara quando o modelo excede o timeout', async () => {
    const chave = 'chave-secreta-timeout-004b';
    const fetchPendente = async (): Promise<Response> => new Promise<Response>(() => undefined);
    const resultado = await rodarPedido({
      pedido: 'Pedido que aguarda o modelo',
      env: ambiente(chave),
      fetch: fetchPendente as unknown as typeof globalThis.fetch,
      timeoutMs: 20,
    });
    expect(resultado.status).toBe('timeout');
    expect(resultado.mensagem).toContain('tempo limite de 20 ms');
    expect(resultado.transcricao).toContain('tempo limite de 20 ms');
  });

  it('redige a chave em erros, transcrição, relatório e resultado', async () => {
    const chave = 'chave-secreta-redacao-005';
    const pastaErro = pastaTemp();
    const roteiroErro: Passo[] = [
      {
        tipo: 'http_erro',
        status: 400,
        corpo: JSON.stringify({ error: { message: `chave recusada: ${chave}` } }),
      },
    ];
    const erro = await rodarPedido({
      pedido: 'Pedido com erro do provedor',
      env: ambiente(chave),
      fetch: prepararFetch(roteiroErro).fetch,
      pastaSaida: pastaErro,
    });
    expect(erro.status).toBe('erro');
    expect(erro.mensagem).toContain('[chave removida]');
    expect(erro.mensagem).not.toContain(chave);
    expect(JSON.stringify(erro)).not.toContain(chave);
    for (const nome of ['transcricao.md', 'relatorio.md', 'fluxograma.svg']) {
      expect(readFileSync(join(pastaErro, nome), 'utf8'), nome).not.toContain(chave);
    }

    const pastaEco = pastaTemp();
    const roteiroEco: Passo[] = [{ tipo: 'texto', texto: `A chave usada foi ${chave}.` }];
    const eco = await rodarPedido({
      pedido: 'Pedido em que o modelo repete a chave',
      env: ambiente(chave),
      fetch: prepararFetch(roteiroEco).fetch,
      pastaSaida: pastaEco,
    });
    expect(eco.status).toBe('ok');
    expect(eco.transcricao).toContain('[chave removida]');
    expect(eco.transcricao).not.toContain(chave);
    expect(readFileSync(join(pastaEco, 'transcricao.md'), 'utf8')).not.toContain(chave);
    expect(readFileSync(join(pastaEco, 'relatorio.md'), 'utf8')).not.toContain(chave);
    expect(JSON.stringify(eco)).not.toContain(chave);
    expect(redigirSegredo(`valor=${chave}`, chave)).toBe('valor=[chave removida]');
  });

  it('lê base, modelo e chave somente do ambiente e falha claramente quando faltam', () => {
    expect(() => lerAmbienteIa({})).toThrow(/HESTIA_IA_BASE/);
    expect(() => lerAmbienteIa({ HESTIA_IA_BASE: 'https://x.invalid', HESTIA_IA_MODELO: 'm' })).toThrow(
      /HESTIA_IA_CHAVE/,
    );
    expect(lerAmbienteIa(ambiente('k'))).toMatchObject({
      base: 'https://exemplo.invalid/v1',
      modelo: 'modelo-simulado',
      chave: 'k',
    });
  });
});

describe('linha de comando', () => {
  it('pelo vite-node o programa roda de verdade (não sai calado)', async () => {
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync('npx', ['vite-node', 'tools/arquiteto/rodar-pedido.mts', '--', '--ajuda'], { encoding: 'utf8', timeout: 90_000 });
    expect(`${r.stdout}${r.stderr}`).toContain('HESTIA_IA_CHAVE');
  }, 100_000);
});
