/**
 * Ponte entre o serviço de sessões (`host.ts`), a vista do humano (`useUi`/`editor`) e a UI do agente.
 *
 * É AQUI que "Seguir" toca no `useUi` — e só a vista: a seleção do humano nunca é copiada nem sobrescrita (D4). O
 * resto do app lê o estado por `useAgentUi`; nada é montado sem a flag `?agent=1` (`AgentLayer`).
 */

import { create } from 'zustand';
import type { SessionInfo, SessionView } from '@hestia/action-api';
import { agentAudit, type AuditEntry } from './audit.ts';
import { configureSessions, sessions } from './host.ts';
import { createBridgeGuard, type BridgeGuard } from './bridgeGuard.ts';
import { installRpcHandlers } from './rpcHandlers.ts';
import { registrarPedidoAssistente } from './historicoAssistente.ts';
import {
  agentUrl,
  createAgentClient,
  type AgentClient,
  type AgentClientState,
} from './wsClient.ts';
import { useUi } from '../editor/state.ts';
import { editor } from '../editor/controller.ts';
import { actions } from '../actions/registry.ts';

export interface AgentUiState {
  readonly sessions: readonly SessionInfo[];
  readonly lock: string | null;
  readonly follow: string | null;
  readonly audit: readonly AuditEntry[];
  readonly client: AgentClientState;
}

const CLIENTE_INICIAL: AgentClientState = { status: 'idle', message: 'Desconectado.', url: null };

export const useAgentUi = create<AgentUiState>(() => ({
  sessions: [],
  lock: null,
  follow: null,
  audit: agentAudit.list(),
  client: CLIENTE_INICIAL,
}));

/** `?agent=1` liga o painel e os cursores; sem a flag, nada é montado e nada é concedido. */
export function agentUiEnabled(): boolean {
  if (typeof location === 'undefined') return false;
  const valor = new URLSearchParams(location.search).get('agent');
  return valor !== null && valor !== '0' && valor !== 'false';
}

/** Vista da sessão seguida aplicada na vista do humano. Só lê a seleção; nunca a reescreve. */
function aplicarVistaDaSessao(view: SessionView): void {
  const atual = useUi.getState();
  if (view.kind === 'section' && !(view.sectionId ?? atual.sectionId)) return;
  useUi.setState({
    view: view.kind,
    ...(view.levelId ? { levelId: view.levelId } : {}),
    ...(view.kind === 'section' && view.sectionId ? { sectionId: view.sectionId } : {}),
    ...(view.kind === 'plan' ? { planKind: 'floor' as const, areaPlanId: null } : {}),
  });
  if (view.kind !== 'plan' || view.zoom === undefined) return;
  const chave = {
    view: 'plan' as const,
    levelId: view.levelId ?? useUi.getState().levelId,
    sectionId: null,
    planKind: 'floor' as const,
    areaPlanId: null,
  };
  const viewport = editor.viewport(chave);
  if (viewport) editor.setViewport({ ...viewport, zoom: Math.max(2, Math.min(4000, view.zoom)) }, chave);
}

let instalado = false;

/** Liga eventos, auditoria e as pontas do app uma vez (idempotente). */
export function installAgentUi(): void {
  if (instalado) return;
  instalado = true;
  configureSessions({
    rev: () => editor.store.contentVersion,
    applyView: aplicarVistaDaSessao,
    info: () => ({
      levels: editor.project.levels.map((nivel) => ({ id: nivel.id, name: nivel.name, elevation: nivel.elevation })),
      elements: Object.keys(editor.project.elements).length,
      actions: actions.list().length,
      capture: { kinds: ['plan', '3d', 'section', 'sheet'] },
    }),
  });
  installRpcHandlers();
  const sincronizar = (): void => {
    useAgentUi.setState({ sessions: sessions.list(), lock: sessions.lockHolder(), follow: sessions.following() });
  };
  sessions.subscribe(sincronizar);
  agentAudit.subscribe((audit) => useAgentUi.setState({ audit }));
  sincronizar();
}

let cliente: AgentClient | null = null;
let guarda: BridgeGuard | null = null;

/** Cliente WS ativo (o painel usa para mostrar o estado; o teste injeta o seu). */
export function agentClient(): AgentClient | null {
  return cliente;
}

/** Conecta como cliente ao bridge em loopback (pareamento 1.1 → RPC 1.2). Sem reconexão automática. */
export async function connectAgent(port: number, token: string): Promise<void> {
  // O chat pode conectar sem `?agent=1`; as portas de RPC (action/query/capture/...) precisam existir mesmo assim.
  installAgentUi();
  const status = cliente?.state.status;
  if (status === 'connecting' || status === 'pairing' || status === 'ready') {
    throw new Error('Já existe uma conexão com o bridge; desconecte antes de tentar de novo.');
  }
  const minhaGuarda = createBridgeGuard(sessions);
  guarda?.closeAll();
  guarda = minhaGuarda;
  const novo = createAgentClient({
    token,
    port,
    url: agentUrl(port),
    serve: (method, params) => {
      registrarPedidoAssistente();
      return minhaGuarda.serve(method, params);
    },
    onState: (client) => {
      useAgentUi.setState({ client });
      // Queda/erro/desconexão: as sessões abertas por esta conexão não sobrevivem a ela (sem sessão-fantasma).
      if (client.status === 'closed' || client.status === 'error') minhaGuarda.closeAll();
    },
  });
  cliente = novo;
  await novo.connect();
}

/** Fecha a conexão do bridge (o kill switch também chama isto). */
export function disconnectAgent(reason = 'Desconectado do bridge.'): void {
  cliente?.disconnect(reason);
  cliente = null;
  guarda?.closeAll();
  guarda = null;
}

/** Kill switch: derruba o agente (sessões de agente fechadas, lock solto, bridge desconectado). */
export function stopAgents(): readonly string[] {
  disconnectAgent('Kill switch: o agente foi parado pelo humano.');
  return sessions.killSwitch();
}
