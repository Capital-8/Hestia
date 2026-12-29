/**
 * Teste final do Arquiteto: dá um pedido em linguagem natural ao MESMO caminho do chat do app, sem interface.
 *
 * - prompt de sistema e ferramentas vêm de `packages/action-api/src/chatCore`;
 * - as ações são as do registro do app, executadas sobre um `ProjectStore` em memória (projeto vazio com terreno);
 * - o fiscal do crítico roda o `projeto.criticar` (com construtivo) e a conferência visual entra quando há captura;
 * - o fluxograma e a confirmação antes de aplicar são auto-aprovados, e cada auto-aprovação fica registrada;
 * - a conexão lê base, modelo e chave SOMENTE de HESTIA_IA_BASE, HESTIA_IA_MODELO e HESTIA_IA_CHAVE (ambiente);
 *   a chave nunca é impressa nem gravada em transcrição, relatório ou log;
 * - limites configuráveis de rodadas, tokens estimados e tempo abortam com mensagem clara.
 *
 * Uso (vite-node):
 *   npx vite-node tools/arquiteto/rodar-pedido.mts -- --pedido "..." --saida <pasta> [--max-rodadas 24]
 *     [--max-tokens 300000] [--timeout-ms 120000]
 *
 * Saídas na pasta: projeto.hestia.json, transcricao.md, fluxograma.svg e relatorio.md.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ActionError,
  CHAT_SYSTEM_PROMPT,
  CHAT_TOOLS,
  ESTADO_CONSTRUCAO_VISUAL_INICIAL,
  MemoriaDeIds,
  PoliticaDeGravacao,
  aplicacaoEfetiva,
  avaliarConferenciaVisual,
  avaliarPosRespostaFiscal,
  construcaoVisualGrande,
  consumirLinhasSse,
  criarGuardaFluxograma,
  encurtarResultadosAntigos,
  createActionRegistry,
  executarFerramenta,
  executeChatTool,
  linhasSse,
  modeloTemVisao,
  montarMensagens,
  normalizarRelatorioCritico,
  propostaDeFluxograma,
  registrarConstrucaoVisual,
  saidaDoGerador,
  type ActionContext,
  type ActionRunOutput,
  type ApplyOptions,
  type ApplyResult,
  type CaptureRequest,
  type CaptureResult,
  type ChatCriticReport,
  type ChatEvent,
  type ChatToolOutcome,
  type ChatToolPorts,
  type DescribedAction,
  type EstadoConstrucaoVisual,
  type FerramentaAcumulada,
  type JsonValue,
  type ProjectSnapshot,
  type UndoResult,
  type WireBody,
  type WireMessage,
  type WireToolCall,
} from '@hestia/action-api';
import {
  PERFIL_PADRAO,
  ProjectStore,
  applyCommand,
  createEmptyProject,
  makeTerrain,
  newId,
  serializeProject,
  validateProject,
  type Command,
  type Project,
} from '@hestia/model';
import { analisarProjetoResolvido, checagensConstrutivas } from '@hestia/engine';
import { previewCommands } from '../../apps/web/src/actions/preview.ts';
import { projectActions } from '../../apps/web/src/actions/project/index.ts';
import { modelActions } from '../../apps/web/src/actions/model/index.ts';
import {
  ehPropostaFluxograma,
  fluxoActions,
  type PropostaFluxograma,
} from '../../apps/web/src/actions/model/fluxoPropor.ts';
import { renderFluxogramaSvg } from '../../apps/web/src/actions/model/fluxoSvg.ts';
import { siteActions } from '../../apps/web/src/actions/site/index.ts';
import { libraryActions } from '../../apps/web/src/actions/library/index.ts';
import { createQueryActions } from '../../apps/web/src/actions/query/index.ts';
import { docsActions } from '../../apps/web/src/actions/docs/index.ts';
import { contentActions } from '../../apps/web/src/actions/content/index.ts';
import { circulationActions } from '../../apps/web/src/actions/circulation/index.ts';
import { RevisionHost } from '../../apps/web/src/actions/rev.ts';
import { checagensFluxo } from '../vitrine/lib/fluxos.ts';

const SESSAO_DO_TESTE = `hestia-teste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export interface AmbienteIa {
  readonly base: string;
  readonly modelo: string;
  readonly chave: string;
}

export interface AutoAprovacao {
  readonly tipo: 'fluxograma' | 'confirmacao';
  readonly titulo: string;
  readonly resumo: string;
}

export interface OpcoesRodarPedido {
  readonly pedido: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly fetch?: typeof globalThis.fetch;
  readonly pastaSaida?: string;
  readonly maxRodadas?: number;
  readonly maxTokens?: number;
  readonly timeoutMs?: number;
  readonly criticar?: () => Promise<ChatCriticReport | null>;
  readonly capturar?: (request: CaptureRequest) => Promise<CaptureResult>;
  readonly conferirVisualmente?: boolean;
  readonly temVisao?: boolean;
  readonly projetoInicial?: Project;
}

export type StatusPedido = 'ok' | 'erro' | 'limite_rodadas' | 'limite_tokens' | 'timeout';

export interface ResultadoRodarPedido {
  readonly status: StatusPedido;
  readonly mensagem?: string;
  readonly projeto: Project;
  readonly transcricao: string;
  readonly relatorio: string;
  readonly fluxogramaSvg: string;
  readonly rodadas: number;
  readonly tokensEstimados: number;
  readonly autoAprovacoes: readonly AutoAprovacao[];
  readonly criticas: readonly ChatCriticReport[];
  readonly contagemFerramentas: Readonly<Record<string, number>>;
  readonly contagemAcoes: Readonly<Record<string, number>>;
  readonly contagemAcoesAplicadas: Readonly<Record<string, number>>;
  readonly acoesAltoNivel: readonly string[];
  readonly arquivos?: readonly string[];
}

/** Ações de alto nível citadas pelo prompt do Arquiteto. */
export const ACOES_ALTO_NIVEL = [
  'casa.criar',
  'sobrado.criar',
  'ambiente.completo',
  'superficies.ambiente',
  'porta.posicionar',
  'escada.criar',
] as const;

export const LIMITES_PADRAO = {
  maxRodadas: 24,
  maxTokens: 300_000,
  timeoutMs: 120_000,
} as const;

const MAX_TOOL_DETALHE = 600;
const MAX_RESULTADO_TRANSCRICAO = 900;
const PALAVRA_CHAVE_REMOVIDA = '[chave removida]';

function ehObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function mensagemDeErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/** Substitui qualquer ocorrência do segredo por um marcador fixo (usado em tudo que sai para log/arquivo). */
export function redigirSegredo(texto: string, segredo: string): string {
  if (!segredo) return texto;
  let saida = texto.split(segredo).join(PALAVRA_CHAVE_REMOVIDA);
  const codificada = encodeURIComponent(segredo);
  if (codificada !== segredo) saida = saida.split(codificada).join(PALAVRA_CHAVE_REMOVIDA);
  return saida;
}

/** Lê base/modelo/chave exclusivamente do ambiente recebido; arquivos de configuração não são consultados. */
export function lerAmbienteIa(env: Readonly<Record<string, string | undefined>> = process.env): AmbienteIa {
  const base = (env['HESTIA_IA_BASE'] ?? '').trim().replace(/\/+$/, '');
  const modelo = (env['HESTIA_IA_MODELO'] ?? '').trim();
  const chave = (env['HESTIA_IA_CHAVE'] ?? '').trim();
  const faltando: string[] = [];
  if (!base) faltando.push('HESTIA_IA_BASE');
  if (!modelo) faltando.push('HESTIA_IA_MODELO');
  if (!chave) faltando.push('HESTIA_IA_CHAVE');
  if (faltando.length > 0) {
    throw new Error(
      `variáveis de ambiente ausentes: ${faltando.join(', ')} (base, modelo e chave são lidos só do ambiente)`,
    );
  }
  return { base, modelo, chave };
}

function urlDoModelo(base: string): string {
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

function truncar(texto: string, max: number): string {
  return texto.length > max ? `${texto.slice(0, Math.max(0, max - 1))}…` : texto;
}

/** Resumo legível de um valor JSON (usado em argumentos e resultados da transcrição). */
function resumirValor(valor: unknown, nivel = 0): unknown {
  if (typeof valor === 'string') return truncar(valor, 160);
  if (typeof valor === 'number' || typeof valor === 'boolean' || valor === null) return valor;
  if (Array.isArray(valor)) {
    const limite = nivel >= 3 ? 2 : 3;
    const itens = valor.slice(0, limite).map((item) => resumirValor(item, nivel + 1));
    if (valor.length > limite) itens.push(`… +${valor.length - limite} item(ns)`);
    return itens;
  }
  if (!ehObjeto(valor)) return truncar(String(valor), 160);
  if (nivel >= 4) return '[objeto]';
  const chaves = Object.keys(valor);
  const limite = 12;
  const saida: Record<string, unknown> = {};
  for (const chave of chaves.slice(0, limite)) saida[chave] = resumirValor(valor[chave], nivel + 1);
  if (chaves.length > limite) saida['…'] = `+${chaves.length - limite} campo(s)`;
  return saida;
}

function resumirJson(bruto: string, max: number): string {
  const texto = bruto.trim();
  if (!texto) return '{}';
  try {
    const lido: unknown = JSON.parse(texto);
    return truncar(JSON.stringify(resumirValor(lido)), max);
  } catch {
    return truncar(texto, max);
  }
}

function resumirArgumentos(bruto: string): string {
  return resumirJson(bruto, MAX_TOOL_DETALHE);
}

function resumirResultado(saida: ChatToolOutcome): string {
  const detalhe = truncar(saida.detail || 'ok', 180);
  const resultado = truncar(JSON.stringify(resumirValor(saida.result)), MAX_RESULTADO_TRANSCRICAO);
  return `${detalhe} — ${resultado}`;
}

function resumirPropostaFluxo(proposta: PropostaFluxograma): string {
  const conflitos = proposta.conflitos.length;
  return `${proposta.tipo}: ${proposta.grafo.ambientes.length} ambiente(s), ${proposta.grafo.ligacoes.length} ligação(ões), ${conflitos} conflito(s)`;
}

function idDaAcao(args: unknown): string | undefined {
  if (!ehObjeto(args)) return undefined;
  return typeof args['id'] === 'string' ? args['id'] : undefined;
}

/** Projeto inicial vazio, com um terreno plano e sem edificações. */
function criarProjetoComTerreno(): Project {
  const p = createEmptyProject('Teste final do Arquiteto', 'pt');
  applyCommand(p, {
    type: 'addTerrain',
    terrain: makeTerrain({
      id: 'tn_0',
      levelId: 'lv_0',
      name: 'Terreno',
      materialId: 'mat_grama',
      pontos: [0, 0, 0, 20, 0, 0, 20, 30, 0, 0, 30, 0],
      borda: [0, 0, 20, 0, 20, 30, 0, 30],
    }),
  });
  return p;
}

function criarRegistroDoApp() {
  return createActionRegistry([
    ...projectActions,
    ...modelActions,
    ...fluxoActions,
    ...siteActions,
    ...libraryActions,
    ...createQueryActions({ selection: () => [] }),
    ...docsActions,
    ...contentActions,
    ...circulationActions,
  ]);
}

interface ServicosEmMemoria {
  readonly store: ProjectStore;
  readonly ports: Omit<ChatToolPorts, 'contexto'>;
}

function criarServicosEmMemoria(opcoes: OpcoesRodarPedido): ServicosEmMemoria {
  const store = new ProjectStore(opcoes.projetoInicial ?? criarProjetoComTerreno());
  const registro = criarRegistroDoApp();
  const revisao = new RevisionHost(store);
  const grupos = new Map<string, object>();
  let ultimoAplicado: number | null = null;

  const contextoDe = (): ActionContext => ({
    sessionId: 'arquiteto-sem-interface',
    pluginId: null,
    rev: revisao.rev(),
    read: () => structuredClone(store.project) as unknown as ProjectSnapshot,
    newId: (prefixo) => newId(prefixo),
  });

  const executarAcao = async (
    id: string,
    params: Readonly<Record<string, JsonValue>>,
  ): Promise<ActionRunOutput> => {
    const rev = revisao.rev();
    const saida = await registro.run(id, params, contextoDe());
    return {
      rev,
      commands: saida.commands ?? [],
      ...(saida.result !== undefined ? { result: saida.result as JsonValue } : {}),
    };
  };

  const consultar = async (
    kind: string,
    params: Readonly<Record<string, JsonValue>>,
  ): Promise<JsonValue | undefined> => {
    const descrita = registro.describe(kind);
    if (!descrita) throw new ActionError('not_found', `consulta desconhecida: "${kind}"`, { kind });
    if (descrita.group !== 'query') {
      throw new ActionError('invalid_params', `"${kind}" não é consulta (grupo "${descrita.group}")`, { kind });
    }
    const saida = await registro.run(kind, params, contextoDe());
    return saida.result as JsonValue | undefined;
  };

  const aplicar = async (id: string, commands: readonly unknown[], options: ApplyOptions): Promise<ApplyResult> => {
    const atual = revisao.rev();
    if (options.baseRev !== undefined && options.baseRev !== atual) {
      return {
        ok: false,
        code: 'conflict',
        message: `revisão ${options.baseRev} vencida (atual ${atual})`,
        rev: atual,
      };
    }
    const diff = previewCommands(store, commands);
    const rehearsal = {
      created: diff.created,
      changed: diff.changed,
      deleted: diff.deleted,
      errors: diff.errors,
    };
    if (!diff.ok) {
      return {
        ok: false,
        code: 'invalid_params',
        message: diff.details[0]?.message ?? diff.errors[0] ?? 'o lote deixaria o projeto inválido',
        rev: atual,
      };
    }
    if (options.dryRun) return { ok: true, applied: 0, rev: atual, rehearsal };
    const antes = store.version;
    let aplicados = 0;
    let sessao: object | undefined;
    if (options.group) {
      sessao = grupos.get(options.group);
      if (!sessao) {
        sessao = {};
        grupos.set(options.group, sessao);
      }
    }
    try {
      store.transaction(
        id.trim() || 'lote',
        () => {
          for (const comando of commands) {
            store.exec(comando as Command);
            aplicados += 1;
          }
        },
        sessao,
      );
    } catch (erro) {
      if (store.version !== antes) store.undo();
      return {
        ok: false,
        code: 'internal',
        message: `falha ao aplicar o lote: ${mensagemDeErro(erro)}`,
        rev: revisao.rev(),
      };
    }
    if (store.version !== antes) ultimoAplicado = store.contentVersion;
    return { ok: true, applied: aplicados, rev: revisao.rev(), rehearsal };
  };

  const desfazer = async (): Promise<UndoResult> => {
    if (!store.canUndo) return { ok: false, code: 'empty', message: 'não há nada para desfazer no projeto' };
    if (ultimoAplicado === null || ultimoAplicado !== store.contentVersion) {
      return {
        ok: false,
        code: 'undo_not_mine',
        message: 'o topo do histórico não é um lote deste pedido; aplique um lote corretivo em vez de desfazer',
      };
    }
    store.undo();
    ultimoAplicado = null;
    return { ok: true, rev: revisao.rev() };
  };

  const portas: Omit<ChatToolPorts, 'contexto'> = {
    query: consultar,
    listActions: async (): Promise<readonly DescribedAction[]> => registro.list(),
    describeAction: async (id: string): Promise<DescribedAction | undefined> => registro.describe(id),
    runAction: executarAcao,
    apply: aplicar,
    capture:
      opcoes.capturar ??
      (async (): Promise<CaptureResult> => {
        throw new ActionError('internal', 'captura de imagem indisponível no modo sem interface');
      }),
    undo: desfazer,
    criticar:
      opcoes.criticar ??
      (async (): Promise<ChatCriticReport | null> => {
        try {
          return normalizarRelatorioCritico(await consultar('projeto.criticar', {}));
        } catch {
          return null;
        }
      }),
  };

  return { store, ports: portas };
}

interface Checagem {
  readonly checagem: string;
  readonly ok: boolean;
  readonly evidencia: string;
}

function formatarCritica(rel: ChatCriticReport, indice: number): string {
  const linhas: string[] = [
    `- Nota: ${rel.notaGeral}/10 — grave: ${rel.grave}, importante: ${rel.importante}, observação: ${rel.observacao}`,
  ];
  if (rel.achados.length === 0) {
    linhas.push('- Nenhum achado.');
  } else {
    for (const achado of rel.achados) {
      const pav = achado.pavimentoNome ? `[${achado.pavimentoNome}] ` : '';
      const ids = achado.elementoIds.length > 0 ? ` (elementos: ${achado.elementoIds.join(', ')})` : '';
      linhas.push(
        `- (${achado.nivel}) ${pav}${achado.regraId} — ${achado.familia}: ${achado.titulo}: ${achado.mensagem}${ids}.` +
          (achado.sugestao ? ` Sugestão: ${achado.sugestao}` : ''),
      );
    }
  }
  return `### Achados do crítico — rodada ${indice}\n\n${linhas.join('\n')}`;
}

function formatarChecagens(lista: readonly Checagem[]): string {
  if (lista.length === 0) return '- Nenhuma checagem aplicável.';
  return lista.map((c) => `- [${c.ok ? 'OK' : 'FALHA'}] ${c.checagem}: ${c.evidencia}`).join('\n');
}

function resumoChecagens(lista: readonly Checagem[]): string {
  const ok = lista.filter((c) => c.ok).length;
  return `${ok}/${lista.length} OK`;
}

function formatarContagem(contagem: Readonly<Record<string, number>>, sufixo?: (chave: string) => string): string {
  const entradas = Object.entries(contagem).sort(([a], [b]) => a.localeCompare(b));
  if (entradas.length === 0) return '- Nenhuma.';
  return entradas.map(([chave, n]) => `- \`${chave}\`: ${n}${sufixo ? sufixo(chave) : ''}`).join('\n');
}

function incrementar(mapa: Record<string, number>, chave: string): void {
  mapa[chave] = (mapa[chave] ?? 0) + 1;
}

function svgSemFluxograma(): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="120" viewBox="0 0 420 120" role="img">' +
    '<rect width="100%" height="100%" fill="#fbfaf7"/>' +
    '<text x="20" y="64" font-size="14" fill="#333">Nenhum fluxograma foi proposto neste pedido.</text>' +
    '</svg>'
  );
}

function validarLimites(opcoes: OpcoesRodarPedido): { maxRodadas: number; maxTokens: number; timeoutMs: number } {
  const maxRodadas = opcoes.maxRodadas ?? LIMITES_PADRAO.maxRodadas;
  const maxTokens = opcoes.maxTokens ?? LIMITES_PADRAO.maxTokens;
  const timeoutMs = opcoes.timeoutMs ?? LIMITES_PADRAO.timeoutMs;
  if (!Number.isInteger(maxRodadas) || maxRodadas < 1) {
    throw new Error(`"maxRodadas" deve ser um inteiro positivo (recebido: ${String(maxRodadas)})`);
  }
  if (!Number.isInteger(maxTokens) || maxTokens < 1) {
    throw new Error(`"maxTokens" deve ser um inteiro positivo (recebido: ${String(maxTokens)})`);
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error(`"timeoutMs" deve ser um inteiro positivo (recebido: ${String(timeoutMs)})`);
  }
  return { maxRodadas, maxTokens, timeoutMs };
}

interface RespostaModelo {
  readonly tipo: 'ok' | 'parado' | 'erro';
  readonly texto?: string;
  readonly chamadas?: readonly FerramentaAcumulada[];
  readonly paralelo?: boolean;
  readonly mensagem?: string;
  readonly codigo?: 'timeout' | 'tokens';
}

function consumirJsonDoProvedor(textoBruto: string, paralelo: boolean): RespostaModelo {
  let json: unknown;
  try {
    json = JSON.parse(textoBruto);
  } catch {
    return { tipo: 'erro', mensagem: 'resposta JSON inválida do provedor' };
  }
  if (!ehObjeto(json)) return { tipo: 'erro', mensagem: 'resposta JSON inesperada do provedor' };
  if (ehObjeto(json['error']) && typeof json['error']['message'] === 'string') {
    return { tipo: 'erro', mensagem: json['error']['message'] };
  }
  const escolhas = json['choices'];
  const primeira = Array.isArray(escolhas) ? escolhas[0] : undefined;
  const mensagem = ehObjeto(primeira) && ehObjeto(primeira['message']) ? primeira['message'] : undefined;
  if (!mensagem) return { tipo: 'erro', mensagem: 'resposta sem choices[0].message' };
  const texto = typeof mensagem['content'] === 'string' ? mensagem['content'] : '';
  const chamadasBrutas = Array.isArray(mensagem['tool_calls']) ? mensagem['tool_calls'] : [];
  const chamadas: FerramentaAcumulada[] = [];
  chamadasBrutas.forEach((item, indice) => {
    if (!ehObjeto(item)) return;
    const funcao = item['function'];
    if (!ehObjeto(funcao)) return;
    const id = typeof item['id'] === 'string' && item['id'] ? item['id'] : `call_${indice}`;
    const nome = typeof funcao['name'] === 'string' ? funcao['name'] : 'desconhecida';
    const argumentos = typeof funcao['arguments'] === 'string' ? funcao['arguments'] : '';
    chamadas.push({ id, nome, argumentos });
  });
  return { tipo: 'ok', texto, chamadas, paralelo };
}

/** Executa o pedido completo. Sem `pastaSaida`, nada é escrito em disco. */
export async function rodarPedido(opcoes: OpcoesRodarPedido): Promise<ResultadoRodarPedido> {
  const pedido = opcoes.pedido.trim();
  if (!pedido) throw new Error('"pedido" não pode ser vazio');
  const ambiente = lerAmbienteIa(opcoes.env ?? process.env);
  const limites = validarLimites(opcoes);
  const fetchImpl = opcoes.fetch ?? ((entrada, init) => globalThis.fetch(entrada, init));
  const url = urlDoModelo(ambiente.base);

  const { store, ports } = criarServicosEmMemoria(opcoes);
  const threadId = 'arquiteto_teste_final';
  const politica = new PoliticaDeGravacao();
  const memoria = new MemoriaDeIds();
  const guardaFluxograma = criarGuardaFluxograma();
  let podeConstruir = guardaFluxograma.iniciarTurno(threadId);
  let estadoConstrucao: EstadoConstrucaoVisual = ESTADO_CONSTRUCAO_VISUAL_INICIAL;
  let aplicouDesdeCritico = false;
  let soDoGerador = false;
  let rodadaCritico = 0;
  let rodadaVisual = 0;
  const controller = new AbortController();
  const total = { chars: 0 };
  const criticas: ChatCriticReport[] = [];
  const autoAprovacoes: AutoAprovacao[] = [];
  const contagemFerramentas: Record<string, number> = {};
  const contagemAcoes: Record<string, number> = {};
  const contagemAcoesAplicadas: Record<string, number> = {};
  const blocos: string[] = [];
  let ultimaProposta: PropostaFluxograma | null = null;
  let propostasFluxo = 0;
  let ultimasCapturas: readonly string[] = [];
  let capturasVisuais = 0;
  let tokensUsados = 0;
  let rodadasFeitas = 0;
  let status: StatusPedido = 'erro';
  let mensagemFinal: string | undefined;
  let interrompido = false;

  const anotar = (texto: string): void => {
    blocos.push(texto);
  };

  const emitir = (evento: ChatEvent): void => {
    if (evento.type === 'proposal') {
      autoAprovacoes.push({ tipo: 'confirmacao', titulo: evento.title, resumo: evento.summary });
      anotar(
        `**Aprovação automática da confirmação antes de aplicar:** ${evento.title} — ${evento.summary} ` +
          '(auto-aprovada pelo modo sem interface).',
      );
      politica.decidir(evento.proposalId, true);
      return;
    }
    if (evento.type === 'critic') {
      criticas.push(evento.report);
      anotar(formatarCritica(evento.report, criticas.length));
      return;
    }
    if (evento.type === 'visual') {
      ultimasCapturas = evento.captures.map((captura) => `${captura.kind}:${captura.label}`);
      capturasVisuais += evento.captures.length;
      anotar(
        `**Conferência visual automática:** ${evento.captures.length} captura(s) — ${ultimasCapturas.join(', ')}.`,
      );
      return;
    }
  };

  const contexto = politica.contexto(threadId, emitir, controller.signal);
  const montado = montarMensagens([
    { role: 'system', text: CHAT_SYSTEM_PROMPT + memoria.lembrete(threadId) },
    { role: 'user', text: pedido },
  ]);
  if ('error' in montado) throw new Error(montado.error);
  let mensagens: readonly WireMessage[] = montado.messages;
  let paralelo = true;

  const pedirRodada = async (): Promise<RespostaModelo> => {
    const corpo: WireBody = {
      model: ambiente.modelo,
      messages: encurtarResultadosAntigos(mensagens),
      stream: true,
      tools: CHAT_TOOLS,
      tool_choice: 'auto',
      ...(paralelo ? { parallel_tool_calls: true } : {}),
    };
    const tokensDaRequisicao = Math.ceil(JSON.stringify(corpo).length / 4);
    if (tokensUsados + tokensDaRequisicao > limites.maxTokens) {
      return {
        tipo: 'erro',
        codigo: 'tokens',
        mensagem:
          `limite de ${limites.maxTokens} tokens por pedido atingido antes da próxima rodada ` +
          `(usados ${tokensUsados}, estimativa desta rodada ${tokensDaRequisicao})`,
      };
    }
    tokensUsados += tokensDaRequisicao;

    let tempoEsgotado = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const executarRequisicao = async (): Promise<RespostaModelo> => {
      const resposta = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${ambiente.chave}`,
          // Identificação própria do teste e sessão estável por execução (alguns provedores exigem).
          'user-agent': 'hestia-arquiteto-teste/1.0',
          'x-opencode-session': SESSAO_DO_TESTE,
        },
        body: JSON.stringify(corpo),
        signal: controller.signal,
      });
      if (!resposta.ok) {
        let corpoErro = '';
        try {
          corpoErro = truncar(await resposta.text(), 500);
        } catch {
          corpoErro = '';
        }
        return {
          tipo: 'erro',
          mensagem: `o provedor recusou (HTTP ${resposta.status})${corpoErro ? `: ${corpoErro}` : ''}`,
        };
      }
      const tipoConteudo = resposta.headers.get('content-type') ?? '';
      if (tipoConteudo.includes('application/json')) {
        let textoBruto = '';
        try {
          textoBruto = await resposta.text();
        } catch (erro) {
          return { tipo: 'erro', mensagem: mensagemDeErro(erro) };
        }
        return consumirJsonDoProvedor(textoBruto, paralelo);
      }
      if (!resposta.body) return { tipo: 'erro', mensagem: 'resposta sem corpo do provedor' };
      const sessaoTurno = { threadId, controller, emit: emitir, total };
      const rodada = await consumirLinhasSse(linhasSse(resposta.body), sessaoTurno, paralelo);
      return rodada;
    };

    const prazo = new Promise<RespostaModelo>((resolverPrazo) => {
      timer = setTimeout(() => {
        tempoEsgotado = true;
        controller.abort();
        resolverPrazo({
          tipo: 'erro',
          codigo: 'timeout',
          mensagem: `tempo limite de ${limites.timeoutMs} ms excedido ao aguardar o modelo`,
        });
      }, limites.timeoutMs);
    });

    let resultado: RespostaModelo;
    try {
      const execucao = executarRequisicao();
      execucao.catch(() => undefined);
      resultado = await Promise.race([execucao, prazo]);
    } catch (erro) {
      if (tempoEsgotado) {
        resultado = {
          tipo: 'erro',
          codigo: 'timeout',
          mensagem: `tempo limite de ${limites.timeoutMs} ms excedido ao aguardar o modelo`,
        };
      } else {
        resultado = { tipo: 'erro', mensagem: redigirSegredo(mensagemDeErro(erro), ambiente.chave) };
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (tempoEsgotado) {
      return {
        tipo: 'erro',
        codigo: 'timeout',
        mensagem: `tempo limite de ${limites.timeoutMs} ms excedido ao aguardar o modelo`,
      };
    }
    if (resultado.tipo === 'erro') {
      return { ...resultado, mensagem: redigirSegredo(resultado.mensagem ?? 'erro do provedor', ambiente.chave) };
    }
    if (resultado.tipo === 'ok') {
      const saida = resultado.texto ?? '';
      const chamadas = resultado.chamadas ?? [];
      const caracteresSaida =
        saida.length + chamadas.reduce((soma, c) => soma + c.nome.length + c.argumentos.length, 0);
      tokensUsados += Math.ceil(caracteresSaida / 4);
      if (tokensUsados > limites.maxTokens) {
        return {
          tipo: 'erro',
          codigo: 'tokens',
          mensagem: `limite de ${limites.maxTokens} tokens por pedido atingido (estimados ${tokensUsados})`,
        };
      }
      return { tipo: 'ok', texto: saida, chamadas, paralelo: resultado.paralelo ?? paralelo };
    }
    return resultado;
  };

  const executor = async (nome: string, args: unknown): Promise<ChatToolOutcome> => {
    const acaoId = nome === 'hestia_action' ? idDaAcao(args) : undefined;
    if (acaoId) incrementar(contagemAcoes, acaoId);
    try {
      const bloqueio = guardaFluxograma.validar(nome, args, podeConstruir);
      if (bloqueio) throw new ActionError('invalid_params', bloqueio);
      const saida = await executeChatTool(nome, args, { ...ports, contexto });
      anotar(`  - Resultado: ${resumirResultado(saida)}`);
      if (propostaDeFluxograma(nome, args, saida)) {
        guardaFluxograma.registrarProposta(threadId);
        const aprovado = guardaFluxograma.iniciarTurno(threadId);
        podeConstruir = aprovado;
        propostasFluxo += 1;
        const proposta = propostaDeFluxograma(nome, args, saida);
        if (proposta && ehPropostaFluxograma(proposta)) {
          ultimaProposta = proposta;
          const resumo = resumirPropostaFluxo(proposta);
          autoAprovacoes.push({ tipo: 'fluxograma', titulo: 'Fluxograma proposto', resumo });
          anotar(
            `**Aprovação automática do fluxograma:** ${resumo} (auto-aprovado pelo modo sem interface; ` +
              'a construção fica liberada).',
          );
        }
      } else if (nome === 'hestia_action' && ehObjeto(saida.result) && saida.result['id'] === 'fluxo.propor') {
        // Resultado de fluxo.propor sem grafo válido: mantém a guarda fechada.
        podeConstruir = false;
      }
      memoria.registrar(threadId, nome, saida);
      estadoConstrucao = registrarConstrucaoVisual(estadoConstrucao, nome, saida);
      if (aplicacaoEfetiva(nome, saida)) {
        aplicouDesdeCritico = true;
        soDoGerador = saidaDoGerador(saida);
        if (acaoId) incrementar(contagemAcoesAplicadas, acaoId);
      }
      return saida;
    } catch (erro) {
      anotar(`  - Erro: ${mensagemDeErro(erro)}`);
      throw erro;
    }
  };

  anotar(`## Prompt de sistema\n\n\`\`\`\n${CHAT_SYSTEM_PROMPT}\n\`\`\``);
  anotar(`## Pedido do usuário\n\n${pedido}`);

  let aprovacaoEnviada = false;

  try {
    for (let rodada = 0; rodada < limites.maxRodadas; rodada++) {
      rodadasFeitas = rodada + 1;
      anotar(`## Rodada ${rodada + 1}`);
      const resposta = await pedirRodada();
      if (resposta.tipo === 'erro') {
        status = resposta.codigo === 'timeout' ? 'timeout' : resposta.codigo === 'tokens' ? 'limite_tokens' : 'erro';
        mensagemFinal = resposta.mensagem ?? 'erro do modelo';
        anotar(`**Erro:** ${mensagemFinal}`);
        break;
      }
      if (resposta.tipo === 'parado') {
        status = 'erro';
        mensagemFinal = 'pedido interrompido antes de concluir';
        anotar(`**Erro:** ${mensagemFinal}`);
        break;
      }
      paralelo = resposta.paralelo ?? paralelo;
      const texto = resposta.texto ?? '';
      const chamadas = resposta.chamadas ?? [];
      if (texto.trim()) anotar(`**Arquiteto:** ${texto}`);
      if (chamadas.length === 0) {
        // No app, o fluxograma espera o botão «Aprovar e construir»: sem tela, o teste responde uma vez por ele.
        const construiu = Boolean(contagemAcoesAplicadas['casa.criar'] || contagemAcoesAplicadas['sobrado.criar']);
        if (ultimaProposta && !construiu && !aprovacaoEnviada && rodada < limites.maxRodadas - 1) {
          aprovacaoEnviada = true;
          anotar('**Usuário (automático):** Aprovar e construir.');
          mensagens = [...mensagens, { role: 'assistant', content: texto || null }, { role: 'user', content: 'Aprovar e construir.' }];
          continue;
        }
        const fiscal = await avaliarPosRespostaFiscal({
          criticar: ports.criticar,
          aplicouDesdeCritico,
          rodadaCritico,
          stopped: () => controller.signal.aborted,
          emitCritic: (report) => emitir({ type: 'critic', threadId, report }),
          assistantText: texto,
          somenteGraves: soDoGerador,
        });
        if (fiscal.acao === 'parado') {
          status = 'erro';
          mensagemFinal = 'pedido interrompido antes de concluir';
          anotar(`**Erro:** ${mensagemFinal}`);
          break;
        }
        if (fiscal.acao === 'corrigir' && rodada < limites.maxRodadas - 1) {
          rodadaCritico = fiscal.rodadaCritico;
          aplicouDesdeCritico = false;
          const mensagemFiscal = fiscal.extraMessages.find((m) => m.role === 'user')?.content;
          anotar(
            `**Revisão automática do fiscal (rodada ${rodadaCritico}/${limites.maxRodadas}):** ` +
              `${typeof mensagemFiscal === 'string' ? mensagemFiscal : 'corrigir achados graves/importantes'}`,
          );
          mensagens = [...mensagens, ...fiscal.extraMessages];
          continue;
        }
        const visual = await avaliarConferenciaVisual({
          consultar: ports.query,
          capturar: opcoes.capturar,
          conferirVisualmente: opcoes.conferirVisualmente ?? true,
          temVisao: opcoes.temVisao ?? modeloTemVisao(ambiente.modelo),
          construcaoGrande: construcaoVisualGrande(estadoConstrucao),
          rodadaVisual,
          stopped: () => controller.signal.aborted,
          emitirCapturas: (captures) => emitir({ type: 'visual', threadId, captures }),
          assistantText: texto,
        });
        if (visual.acao === 'parado') {
          status = 'erro';
          mensagemFinal = 'pedido interrompido antes de concluir';
          anotar(`**Erro:** ${mensagemFinal}`);
          break;
        }
        if (visual.acao === 'conferir' && rodada < limites.maxRodadas - 1) {
          rodadaVisual = visual.rodadaVisual;
          aplicouDesdeCritico = false;
          mensagens = [...mensagens, ...visual.extraMessages];
          continue;
        }
        status = 'ok';
        break;
      }
      if (rodada === limites.maxRodadas - 1) {
        status = 'limite_rodadas';
        mensagemFinal = `limite de ${limites.maxRodadas} rodadas de ferramentas atingido: o modelo não concluiu`;
        anotar(`**Erro:** ${mensagemFinal}`);
        break;
      }
      const toolCalls: WireToolCall[] = chamadas.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.nome, arguments: c.argumentos },
      }));
      mensagens = [...mensagens, { role: 'assistant', content: texto || null, tool_calls: toolCalls }];
      for (const chamada of chamadas) {
        incrementar(contagemFerramentas, chamada.nome);
        anotar(`- Chamada de ferramenta: \`${chamada.nome}\` — argumentos: \`${resumirArgumentos(chamada.argumentos)}\``);
        const sessaoTurno = { threadId, controller, emit: emitir, total };
        const conteudo = await executarFerramenta(executor, chamada, sessaoTurno);
        if (controller.signal.aborted) {
          status = 'erro';
          mensagemFinal = 'pedido interrompido antes de concluir';
          anotar(`**Erro:** ${mensagemFinal}`);
          interrompido = true;
          break;
        }
        mensagens = [...mensagens, { role: 'tool', tool_call_id: chamada.id, content: conteudo }];
      }
      if (interrompido) break;
    }
  } catch (erro) {
    status = 'erro';
    mensagemFinal = redigirSegredo(mensagemDeErro(erro), ambiente.chave);
    anotar(`**Erro:** ${mensagemFinal}`);
  }

  const projetoFinal = store.project;
  const propostaFinal = ultimaProposta as PropostaFluxograma | null;
  const fluxogramaSvg = propostaFinal ? renderFluxogramaSvg(propostaFinal) : svgSemFluxograma();

  let construtivas: readonly Checagem[] = [];
  let fluxos: readonly Checagem[] = [];
  let validacao: ReturnType<typeof validateProject> = [];
  let analiseFinal: ReturnType<typeof analisarProjetoResolvido> | null = null;
  let erroChecagens: string | undefined;
  try {
    construtivas = checagensConstrutivas(projetoFinal);
    fluxos = checagensFluxo(projetoFinal);
    validacao = validateProject(projetoFinal);
    analiseFinal = analisarProjetoResolvido(projetoFinal, PERFIL_PADRAO, projetoFinal.lang, { construtivo: true });
  } catch (erro) {
    erroChecagens = mensagemDeErro(erro);
  }

  const acoesAltoNivel = (ACOES_ALTO_NIVEL as readonly string[]).filter(
    (id) => (contagemAcoes[id] ?? 0) > 0,
  );
  const linhasRelatorio: string[] = [
    '# Relatório do pedido ao Arquiteto',
    '',
    `- Pedido: ${pedido}`,
    `- Modelo: ${ambiente.modelo}`,
    `- Status: ${status}${mensagemFinal ? ` — ${mensagemFinal}` : ''}`,
    `- Rodadas: ${rodadasFeitas} (máximo ${limites.maxRodadas})`,
    `- Tokens estimados: ${tokensUsados} (máximo ${limites.maxTokens})`,
    `- Timeout por resposta: ${limites.timeoutMs} ms`,
    `- Elementos no projeto: ${Object.keys(projetoFinal.elements).length}`,
    '',
    '## Aprovações automáticas',
    '',
    autoAprovacoes.length === 0
      ? '- Nenhuma aprovação automática foi acionada.'
      : autoAprovacoes
          .map((a) => `- ${a.tipo === 'fluxograma' ? 'Fluxograma' : 'Confirmação antes de aplicar'} — ${a.titulo}: ${a.resumo} (auto-aprovada)`)
          .join('\n'),
    '',
    '## Contagem de ferramentas por tipo',
    '',
    formatarContagem(contagemFerramentas),
    '',
    '## Contagem de ações por tipo (`hestia_action`)',
    '',
    formatarContagem(contagemAcoes, (id) => ` (aplicadas: ${contagemAcoesAplicadas[id] ?? 0})`),
    '',
    '## Ações de alto nível usadas',
    '',
    acoesAltoNivel.length === 0
      ? '- Nenhuma ação de alto nível foi usada.'
      : acoesAltoNivel
          .map((id) => `- \`${id}\`: ${contagemAcoes[id] ?? 0} chamada(s), ${contagemAcoesAplicadas[id] ?? 0} aplicada(s)`)
          .join('\n'),
    '',
    '## Fluxograma',
    '',
    `- Propostas recebidas: ${propostasFluxo}`,
    `- Conflitos na última proposta: ${propostaFinal ? propostaFinal.conflitos.length : 'sem proposta'}`,
    `- Auto-aprovado: ${autoAprovacoes.some((a) => a.tipo === 'fluxograma') ? 'sim' : 'não'}`,
    '',
    '## Autoconferência visual',
    '',
    `- Captura de imagem neste modo: ${opcoes.capturar ? 'disponível' : 'indisponível (sem interface)'}`,
    `- Rodadas visuais: ${rodadaVisual}; capturas recebidas: ${capturasVisuais}`,
    '',
    '## Checagens construtivas (ficha arq-prova-casas / arq-verificador-app)',
    '',
    erroChecagens ? `- Erro ao rodar checagens: ${erroChecagens}` : formatarChecagens(construtivas),
    '',
    `Resumo construtivo: ${erroChecagens ? 'indisponível' : resumoChecagens(construtivas)}`,
    '',
    '## Checagens de fluxo',
    '',
    erroChecagens ? `- Erro ao rodar checagens: ${erroChecagens}` : formatarChecagens(fluxos),
    '',
    `Resumo de fluxo: ${erroChecagens ? 'indisponível' : resumoChecagens(fluxos)}`,
    '',
    '## validateProject',
    '',
    validacao.length === 0
      ? '- Nenhum problema apontado por `validateProject`.'
      : validacao
          .map(
            (i) =>
              `- [${i.severity}] ${i.code}: ${i.message}${i.elementId ? ` (elemento: ${i.elementId})` : ''}`,
          )
          .join('\n'),
    '',
    `Resumo validateProject: ${validacao.filter((i) => i.severity === 'error').length} erro(s), ` +
      `${validacao.filter((i) => i.severity === 'warning').length} aviso(s), ` +
      `${validacao.filter((i) => i.severity !== 'error' && i.severity !== 'warning').length} info(s).`,
    '',
    '## Crítico arquitetônico (final, com construtivo)',
    '',
  ];
  if (!analiseFinal) {
    linhasRelatorio.push(`- Análise indisponível${erroChecagens ? `: ${erroChecagens}` : ''}.`);
  } else {
    const graves = analiseFinal.problemas.filter((p) => p.nivel === 'grave').length;
    const importantes = analiseFinal.problemas.filter((p) => p.nivel === 'importante').length;
    const observacoes = analiseFinal.problemas.filter((p) => p.nivel === 'observacao').length;
    linhasRelatorio.push(
      `- Nota geral: ${analiseFinal.notaGeral}/10 — grave: ${graves}, importante: ${importantes}, observação: ${observacoes}`,
    );
    if (analiseFinal.problemas.length === 0) {
      linhasRelatorio.push('- Nenhum achado do crítico.');
    } else {
      for (const problema of analiseFinal.problemas) {
        const pav = problema.pavimentoNome ? `[${problema.pavimentoNome}] ` : '';
        linhasRelatorio.push(
          `- (${problema.nivel}) ${pav}${problema.regraId} — ${problema.familia}: ${problema.mensagem}` +
            (problema.sugestao ? ` Sugestão: ${problema.sugestao}` : ''),
        );
      }
    }
  }

  const transcricao = redigirSegredo(
    [
      '# Transcrição do pedido ao Arquiteto',
      '',
      `- Modelo: ${ambiente.modelo}`,
      `- Status: ${status}${mensagemFinal ? ` — ${mensagemFinal}` : ''}`,
      `- Rodadas: ${rodadasFeitas}`,
      `- Tokens estimados: ${tokensUsados}`,
      '',
      ...blocos,
      '',
    ].join('\n\n'),
    ambiente.chave,
  );
  const relatorio = redigirSegredo(linhasRelatorio.join('\n'), ambiente.chave);
  const fluxogramaRedigido = redigirSegredo(fluxogramaSvg, ambiente.chave);
  const mensagemRedigida = mensagemFinal === undefined ? undefined : redigirSegredo(mensagemFinal, ambiente.chave);

  let arquivos: string[] | undefined;
  if (opcoes.pastaSaida) {
    const pasta = resolve(opcoes.pastaSaida);
    mkdirSync(pasta, { recursive: true });
    const caminhos = {
      projeto: join(pasta, 'projeto.hestia.json'),
      transcricao: join(pasta, 'transcricao.md'),
      fluxograma: join(pasta, 'fluxograma.svg'),
      relatorio: join(pasta, 'relatorio.md'),
    };
    writeFileSync(caminhos.projeto, serializeProject(projetoFinal), 'utf8');
    writeFileSync(caminhos.transcricao, transcricao, 'utf8');
    writeFileSync(caminhos.fluxograma, fluxogramaRedigido, 'utf8');
    writeFileSync(caminhos.relatorio, relatorio, 'utf8');
    arquivos = Object.values(caminhos);
  }

  return {
    status,
    ...(mensagemRedigida === undefined ? {} : { mensagem: mensagemRedigida }),
    projeto: projetoFinal,
    transcricao,
    relatorio,
    fluxogramaSvg: fluxogramaRedigido,
    rodadas: rodadasFeitas,
    tokensEstimados: tokensUsados,
    autoAprovacoes,
    criticas,
    contagemFerramentas,
    contagemAcoes,
    contagemAcoesAplicadas,
    acoesAltoNivel,
    ...(arquivos === undefined ? {} : { arquivos }),
  };
}

interface ArgumentosCli {
  readonly pedido: string;
  readonly pastaSaida: string;
  readonly maxRodadas?: number;
  readonly maxTokens?: number;
  readonly timeoutMs?: number;
}

const AJUDA =
  'Uso: vite-node tools/arquiteto/rodar-pedido.mts -- --pedido "<texto>" --saida <pasta> ' +
  '[--max-rodadas <n>] [--max-tokens <n>] [--timeout-ms <n>]\n' +
  'Ambiente obrigatório: HESTIA_IA_BASE, HESTIA_IA_MODELO, HESTIA_IA_CHAVE (a chave nunca é impressa).';

function inteiroCli(valor: string | undefined, nome: string): number | undefined {
  if (valor === undefined) return undefined;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1) throw new Error(`"${nome}" deve ser um inteiro positivo`);
  return n;
}

function lerArgumentosCli(argv: readonly string[]): ArgumentosCli | null {
  let pedido = '';
  let pastaSaida = '';
  let maxRodadas: number | undefined;
  let maxTokens: number | undefined;
  let timeoutMs: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === '--') continue;
    if (arg === '--ajuda' || arg === '--help') return null;
    if (arg === '--pedido') {
      pedido = argv[++i] ?? '';
      continue;
    }
    if (arg === '--saida') {
      pastaSaida = argv[++i] ?? '';
      continue;
    }
    if (arg === '--max-rodadas') {
      maxRodadas = inteiroCli(argv[++i], 'max-rodadas');
      continue;
    }
    if (arg === '--max-tokens') {
      maxTokens = inteiroCli(argv[++i], 'max-tokens');
      continue;
    }
    if (arg === '--timeout-ms') {
      timeoutMs = inteiroCli(argv[++i], 'timeout-ms');
      continue;
    }
    throw new Error(`argumento desconhecido: "${arg}"`);
  }
  if (!pedido.trim()) throw new Error('informe o pedido com --pedido "<texto>"');
  if (!pastaSaida.trim()) throw new Error('informe a pasta de saída com --saida <pasta>');
  return {
    pedido,
    pastaSaida,
    ...(maxRodadas === undefined ? {} : { maxRodadas }),
    ...(maxTokens === undefined ? {} : { maxTokens }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
}

async function executarCli(argv: readonly string[]): Promise<void> {
  const args = lerArgumentosCli(argv);
  if (!args) {
    process.stdout.write(`${AJUDA}\n`);
    return;
  }
  let ambiente: AmbienteIa;
  try {
    ambiente = lerAmbienteIa(process.env);
  } catch (erro) {
    process.stderr.write(`${redigirSegredo(mensagemDeErro(erro), process.env['HESTIA_IA_CHAVE'] ?? '')}\n`);
    process.exitCode = 1;
    return;
  }
  const resultado = await rodarPedido({
    pedido: args.pedido,
    pastaSaida: args.pastaSaida,
    ...(args.maxRodadas === undefined ? {} : { maxRodadas: args.maxRodadas }),
    ...(args.maxTokens === undefined ? {} : { maxTokens: args.maxTokens }),
    ...(args.timeoutMs === undefined ? {} : { timeoutMs: args.timeoutMs }),
  });
  const resumo =
    `status=${resultado.status} rodadas=${resultado.rodadas} tokens=${resultado.tokensEstimados} ` +
    `elementos=${Object.keys(resultado.projeto.elements).length} saida=${args.pastaSaida}`;
  const linha = redigirSegredo(`${resumo}${resultado.mensagem ? ` — ${resultado.mensagem}` : ''}\n`, ambiente.chave);
  process.stdout.write(linha);
  if (resultado.status !== 'ok') process.exitCode = 1;
}

// O vite-node tira o nome do script de `process.argv`: nesse caso vale a presença dos argumentos do próprio CLI.
const executadoDireto =
  (() => {
    try {
      if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) return true;
    } catch {
      return false;
    }
    return /[\\/]vite-node(\.mjs)?$/.test(process.argv[1] ?? '') && process.argv.some((a) => a === '--pedido' || a === '--ajuda' || a === '--help');
  })();

if (executadoDireto) {
  executarCli(process.argv.slice(2)).catch((erro: unknown) => {
    const chave = process.env['HESTIA_IA_CHAVE'] ?? '';
    process.stderr.write(`${redigirSegredo(mensagemDeErro(erro), chave)}\n`);
    process.exitCode = 1;
  });
}
