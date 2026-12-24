/**
 * Conexão fácil do assistente local (MCP) pelo app.
 *
 * O app gera o código 1.1 sozinho, só em loopback, monta a configuração pronta para copiar no assistente e guarda a
 * conexão na `sessionStorage` desta aba: sobrevive à recarga sem parear de novo e nunca vai para log nem para arquivo
 * do projeto. Enquanto o assistente (que sobe a ponte com o mesmo código) não abre o WS, o app tenta de
 * novo em segundo plano.
 */

import { create } from 'zustand';
import { AGENT_DEFAULT_PORT, normalizeAgentToken } from './wsClient.ts';
import { agentClient, connectAgent, disconnectAgent, useAgentUi } from './store.ts';
import { bindChatAgent } from '../chat/store.ts';
import {
  carregarHistoricoAssistente,
  esquecerHistoricoAssistente,
  registrarConexaoAssistente,
} from './historicoAssistente.ts';

export interface ConexaoAssistente {
  readonly port: number;
  readonly token: string;
}

export interface AssistenteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const ASSISTENTE_CONEXAO_KEY = 'hestia.assistente.conexao';
export const ASSISTENTE_RETRY_MS = 1500;
const RETRY_MS = ASSISTENTE_RETRY_MS;
const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'tauri.localhost']);
const PORTA_MIN = 1024;
const PORTA_MAX = 65535;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Host de loopback (ou a casca instalada, que também fala só com 127.0.0.1). */
export function hostLocalAssistente(host: string): boolean {
  return HOSTS_LOCAIS.has(host.trim().toLowerCase());
}

function localizacaoAtual(): { readonly hostname?: string; readonly protocol?: string; readonly origin?: string } | undefined {
  if (typeof window !== 'undefined' && window.location) {
    return { hostname: window.location.hostname, protocol: window.location.protocol, origin: window.location.origin };
  }
  if (typeof location !== 'undefined') {
    return { hostname: location.hostname, protocol: location.protocol, origin: location.origin };
  }
  return undefined;
}

export function enderecoLocalAssistente(
  loc: { readonly hostname?: string; readonly protocol?: string; readonly origin?: string } | undefined = localizacaoAtual(),
): boolean {
  if (!loc) return true;
  if (loc.protocol === 'tauri:' || loc.origin === 'tauri://localhost' || loc.origin === 'http://tauri.localhost') {
    return true;
  }
  return hostLocalAssistente(loc.hostname ?? '');
}

/**
 * Onde o código fica guardado. No programa instalado, no armazenamento do próprio app: o assistente tem o código
 * gravado na configuração dele, então precisa continuar valendo depois de fechar e abrir o programa (só "Desligar"
 * apaga). No navegador, só nesta aba: sobrevive à recarga e some ao fechar a aba.
 */
export function armazenamentoSessao(): AssistenteStorage | null {
  try {
    if (emAppInstaladoAssistente() && typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
    if (typeof sessionStorage !== 'undefined') return sessionStorage;
  } catch {
    // Modo privado/armazenamento bloqueado: a conexão funciona em memória, só não sobrevive à recarga.
  }
  return null;
}

/** Código 1.1 aleatório (48 caracteres hex) gerado no próprio app. */
export function gerarCodigoAssistente(): string {
  const c = globalThis.crypto;
  if (!c?.getRandomValues) throw new Error('Este ambiente não tem gerador aleatório: o código não pode ser gerado.');
  const bytes = new Uint8Array(24);
  c.getRandomValues(bytes);
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  const token = normalizeAgentToken(hex);
  if (!token) throw new Error('Não foi possível gerar um código válido.');
  return token;
}

function portaValida(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= PORTA_MIN && valor <= PORTA_MAX;
}

/** Lê a conexão lembrada; entrada corrompida ou código inválido vira `null`. */
export function lerConexaoAssistente(storage: AssistenteStorage | null): ConexaoAssistente | null {
  if (!storage) return null;
  try {
    const bruto = storage.getItem(ASSISTENTE_CONEXAO_KEY);
    if (!bruto) return null;
    const valor: unknown = JSON.parse(bruto);
    if (!isRecord(valor) || !portaValida(valor.port) || typeof valor.token !== 'string') return null;
    const token = normalizeAgentToken(valor.token);
    return token ? { port: valor.port, token } : null;
  } catch {
    return null;
  }
}

export function salvarConexaoAssistente(storage: AssistenteStorage | null, conexao: ConexaoAssistente): void {
  if (!storage) return;
  if (!portaValida(conexao.port)) throw new Error('Porta do assistente inválida.');
  const token = normalizeAgentToken(conexao.token);
  if (!token) throw new Error('Código do assistente inválido.');
  try {
    storage.setItem(ASSISTENTE_CONEXAO_KEY, JSON.stringify({ port: conexao.port, token }));
  } catch {
    // Sem armazenamento a conexão vale só nesta abertura; o segredo não vai para nenhum outro lugar.
  }
}

export function apagarConexaoAssistente(storage: AssistenteStorage | null): void {
  try {
    storage?.removeItem(ASSISTENTE_CONEXAO_KEY);
  } catch {
    // Nada a limpar.
  }
}

export interface ConfigAssistenteOpcoes {
  readonly comando?: string;
  readonly args?: readonly string[];
}

export interface ComandoAssistente {
  readonly comando: string;
  readonly args: readonly string[];
}

/** Comando de desenvolvimento: roda a ponte direto do repositório (cwd na raiz), sem executável empacotado. */
export const MCP_DEV_COMANDO = 'node';
export const MCP_DEV_ARGS = ['node_modules/vite-node/vite-node.mjs', 'tools/hestia-mcp/src/main.ts'] as const;
const MCP_COMANDO_TAURI = 'assistente_caminho_mcp';

/** Comando de desenvolvimento que funciona a partir da raiz do repositório. */
export function comandoDesenvolvimentoAssistente(): ComandoAssistente {
  return { comando: MCP_DEV_COMANDO, args: [...MCP_DEV_ARGS] };
}

type InvokeTauri = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

function invokeTauriAssistente(): InvokeTauri | null {
  const w = globalThis as {
    __TAURI__?: { core?: { invoke?: InvokeTauri } };
    __TAURI_INTERNALS__?: { invoke?: InvokeTauri };
  };
  const invoke = w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

/** `true` quando a página roda dentro do app instalado (há o `invoke` do Tauri). */
export function emAppInstaladoAssistente(): boolean {
  return invokeTauriAssistente() !== null;
}

/** Caminho absoluto real do executável único da ponte no app instalado (`externalBin`). */
export async function caminhoExecutavelAssistente(): Promise<string> {
  const invoke = invokeTauriAssistente();
  if (!invoke) throw new Error('O caminho do executável só existe no app instalado.');
  const bruto = await invoke(MCP_COMANDO_TAURI);
  if (typeof bruto !== 'string' || !bruto.trim()) {
    throw new Error('O app não devolveu o caminho do executável da ponte.');
  }
  return bruto.trim();
}

/**
 * Comando a colar no assistente: no app instalado, o caminho absoluto do executável único da ponte; no
 * navegador/desenvolvimento, o comando que sobe a ponte a partir do repositório.
 */
export async function comandoAssistente(): Promise<ComandoAssistente> {
  if (emAppInstaladoAssistente()) {
    return { comando: await caminhoExecutavelAssistente(), args: [] };
  }
  return comandoDesenvolvimentoAssistente();
}

/** Texto JSON pronto para colar na configuração do assistente (só endereço loopback). */
export function configuracaoAssistente(conexao: ConexaoAssistente, opcoes: ConfigAssistenteOpcoes = {}): string {
  const informado = opcoes.comando?.trim();
  const comando = informado || MCP_DEV_COMANDO;
  const argsPadrao: readonly string[] = informado ? [] : MCP_DEV_ARGS;
  const args = [...(opcoes.args ?? argsPadrao)];
  return JSON.stringify(
    {
      mcpServers: {
        hestia: {
          command: comando,
          args,
          env: {
            HESTIA_TRANSPORT: 'ws',
            HESTIA_AGENT_BIND: '127.0.0.1',
            HESTIA_AGENT_PORT: String(conexao.port),
            HESTIA_AGENT_TOKEN: conexao.token,
          },
        },
      },
    },
    null,
    2,
  );
}

export interface AssistenteLocalState {
  readonly ativo: boolean;
  readonly conexao: ConexaoAssistente | null;
  readonly erro: string | null;
  readonly copiado: boolean;
}

function estadoInicial(): AssistenteLocalState {
  const conexao = lerConexaoAssistente(armazenamentoSessao());
  return { ativo: conexao !== null, conexao, erro: null, copiado: false };
}

export const useAssistenteLocal = create<AssistenteLocalState>(() => estadoInicial());

let timer: ReturnType<typeof setTimeout> | null = null;
let tentando = false;
let geracao = 0;
let desinscrever: (() => void) | null = null;

function ativo(): boolean {
  return useAssistenteLocal.getState().ativo;
}

function limparTimer(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

function agendar(ms = RETRY_MS): void {
  if (!ativo() || timer !== null) return;
  const g = geracao;
  timer = setTimeout(() => {
    timer = null;
    if (g !== geracao) return;
    void tentarConectar(g);
  }, ms);
}

function vigiar(): void {
  if (desinscrever) return;
  desinscrever = useAgentUi.subscribe((estado, anterior) => {
    if (!ativo() || estado.client === anterior.client) return;
    if (estado.client.status === 'ready') {
      limparTimer();
      registrarConexaoAssistente();
      useAssistenteLocal.setState({ erro: null });
    } else if ((estado.client.status === 'closed' || estado.client.status === 'error') && !tentando) {
      agendar();
    }
  });
}

function statusAtual(): string {
  return agentClient()?.state.status ?? useAgentUi.getState().client.status;
}

async function tentarConectar(g: number): Promise<void> {
  if (g !== geracao || !ativo() || tentando) return;
  const conexao = useAssistenteLocal.getState().conexao;
  if (!conexao) return;
  if (statusAtual() === 'ready') {
    limparTimer();
    return;
  }
  tentando = true;
  try {
    await connectAgent(conexao.port, conexao.token);
    if (g !== geracao || !ativo()) return;
    useAssistenteLocal.setState({ erro: null });
  } catch (erro) {
    if (g !== geracao || !ativo()) return;
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    useAssistenteLocal.setState({ erro: mensagem.slice(0, 300) });
    agendar();
  } finally {
    tentando = false;
  }
}

/** Gera o código, guarda na sessão e começa a tentar conectar (reconecta sozinho quando a ponte subir). */
export function iniciarAssistenteLocal(porta: number = AGENT_DEFAULT_PORT): ConexaoAssistente {
  if (typeof window !== 'undefined' && !enderecoLocalAssistente()) {
    throw new Error('A conexão com o assistente só funciona nesta máquina (loopback).');
  }
  if (!portaValida(porta)) throw new Error('Porta do assistente inválida (1024..65535).');
  const conexao: ConexaoAssistente = { port: porta, token: gerarCodigoAssistente() };
  // Troca de código: não deixa o cliente antigo disputar a vaga do WS com o novo pareamento.
  const cliente = agentClient();
  if (cliente && cliente.state.status !== 'error' && cliente.state.status !== 'closed' && cliente.state.status !== 'idle') {
    disconnectAgent('Trocar a conexão do assistente.');
    bindChatAgent(null);
  }
  const g = ++geracao;
  limparTimer();
  salvarConexaoAssistente(armazenamentoSessao(), conexao);
  carregarHistoricoAssistente(armazenamentoSessao());
  esquecerHistoricoAssistente();
  useAssistenteLocal.setState({ ativo: true, conexao, erro: null, copiado: false });
  vigiar();
  void tentarConectar(g);
  return conexao;
}

/** Relê a conexão da sessão (recarga): volta a tentar sem parear de novo. */
export function restaurarAssistenteLocal(): ConexaoAssistente | null {
  const conexao = lerConexaoAssistente(armazenamentoSessao());
  if (!conexao) return null;
  carregarHistoricoAssistente(armazenamentoSessao());
  const atual = useAssistenteLocal.getState();
  const mesma = atual.ativo && atual.conexao?.port === conexao.port && atual.conexao?.token === conexao.token;
  const status = statusAtual();
  if (mesma && (tentando || status === 'connecting' || status === 'pairing' || status === 'ready')) {
    vigiar();
    return conexao;
  }
  const g = mesma ? geracao : ++geracao;
  limparTimer();
  if (!mesma) useAssistenteLocal.setState({ ativo: true, conexao, erro: null, copiado: false });
  vigiar();
  void tentarConectar(g);
  return conexao;
}

export function conexaoAssistenteAtiva(): ConexaoAssistente | null {
  const estado = useAssistenteLocal.getState();
  return estado.ativo ? estado.conexao : null;
}

/** Desliga o assistente: apaga o código da sessão e fecha a conexão WS. */
export function desligarAssistenteLocal(): void {
  geracao += 1;
  limparTimer();
  desinscrever?.();
  desinscrever = null;
  apagarConexaoAssistente(armazenamentoSessao());
  esquecerHistoricoAssistente();
  useAssistenteLocal.setState({ ativo: false, conexao: null, erro: null, copiado: false });
  if (agentClient() || useAgentUi.getState().client.status === 'ready') {
    disconnectAgent('Assistente desconectado.');
    bindChatAgent(null);
  }
}

/** Copia a configuração atual para a área de transferência; devolve `false` sem Web API. */
export async function copiarConfiguracaoAssistente(): Promise<boolean> {
  const estado = useAssistenteLocal.getState();
  if (!estado.ativo || !estado.conexao) return false;
  let texto: string;
  try {
    texto = configuracaoAssistente(estado.conexao, await comandoAssistente());
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    useAssistenteLocal.setState({ erro: mensagem.slice(0, 300) });
    return false;
  }
  try {
    const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clip?.writeText) return false;
    await clip.writeText(texto);
    useAssistenteLocal.setState({ copiado: true, erro: null });
    return true;
  } catch {
    return false;
  }
}
