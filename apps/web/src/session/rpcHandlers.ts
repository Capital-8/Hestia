/**
 * Métodos do RPC 1.2 que o bridge chama no app (docs/ia/PLANO.md §5.3): catálogo, execução, aplicação atômica,
 * consultas, captura, seleção/cursor da sessão e desfazer (D7).
 *
 * `action` só EXECUTA o registro (devolve `commands`/`result`); `apply` é quem grava. A gravação passa pelo caminho
 * único: revisão otimista (`checkRev`) → ensaio (`preview`, que aplica numa cópia e compara `validateProject`) → uma
 * transação do `ProjectStore` (um passo de desfazer, rótulo do lote). O ensaio e a transação rodam no mesmo tick, então
 * nada se intromete entre os dois; qualquer falha na transação desfaz o que já entrou.
 *
 * O desfazer é do TOPO da pilha (D7). O app não expõe a autoria da entrada do topo, então este módulo lembra a última
 * aplicação de cada sessão (versão do store + dono): se algo foi gravado depois, a sessão recebe `undo_not_mine` — e não
 * desfaz o lote alheio. A recusa é um resultado estruturado (e não um erro do RPC) porque o transporte do bridge
 * transforma erro em `ActionError('internal')` e perderia o `code` que o cliente trata.
 */

import {
  ActionError,
  type ActionResult,
  type CaptureBBox,
  type CaptureCamera,
  type CapturePort,
  type CaptureRequest,
  type CaptureKind,
  type DescribedAction,
  type SessionInfo,
} from '@hestia/action-api';
import { passoDosComandos } from '@hestia/action-api';
import { registrarPasso, rotuloDoPasso } from '../chat/passos.ts';
import type { Command, ProjectStore } from '@hestia/model';
import type { RehearsalDiff } from '../actions/preview.ts';
import { capture, checkRev, describe, list, preview, revision, run } from '../actions/registry.ts';
import { editor } from '../editor/controller.ts';
import { sessions, type RpcHandler, type SessionService } from './host.ts';

/** Parte do `ProjectStore` que a aplicação usa (permite um dublê nos testes). */
export type ApplyStore = Pick<ProjectStore, 'version' | 'canUndo' | 'exec' | 'transaction' | 'undo'> & {
  /** Versão do conteúdo (o Salvar não a muda); o dublê dos testes pode omitir e cair em `version`. */
  readonly contentVersion?: number;
  /** Para dar nome ao passo de desfazer e acompanhar se foi desfeito; os dublês podem omitir. */
  readonly project?: ProjectStore['project'];
  readonly undoLabel?: ProjectStore['undoLabel'];
  readonly subscribe?: ProjectStore['subscribe'];
  readonly situacaoDoPasso?: ProjectStore['situacaoDoPasso'];
};

const versaoDe = (store: ApplyStore): number => store.contentVersion ?? store.version;

/** Portas do app; os testes trocam por dublês. */
export interface RpcPorts {
  readonly sessions: SessionService;
  readonly list: () => readonly DescribedAction[];
  readonly describe: (id: string) => DescribedAction | undefined;
  readonly run: (id: string, params: unknown, options: { readonly sessionId: string }) => Promise<ActionResult>;
  readonly capture: CapturePort;
  readonly preview: (commands: readonly unknown[]) => RehearsalDiff;
  readonly checkRev: (rev: number) => number;
  readonly rev: () => number;
  readonly store: ApplyStore;
}

/** Recusa do desfazer (D7), no formato que o bridge lê (`UndoResult`). */
export type UndoRefusal = { readonly ok: false; readonly code: 'empty' | 'undo_not_mine'; readonly message: string };

export type UndoOutcome = { readonly ok: true; readonly rev: number } | UndoRefusal;

const TIPOS_CAPTURA: readonly CaptureKind[] = ['plan', '3d', 'section', 'sheet', 'movel'];
const MODOS_SELECAO = ['set', 'add', 'remove'] as const;
type ModoSelecao = (typeof MODOS_SELECAO)[number];

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const mensagemDe = (erro: unknown): string => (erro instanceof Error ? erro.message : String(erro)).slice(0, 200);

function texto(params: Readonly<Record<string, unknown>>, chave: string, max: number): string {
  const v = params[chave];
  if (typeof v !== 'string' || !v.trim() || v.length > max) {
    throw new ActionError('invalid_params', `"${chave}" precisa ser texto de 1..${max} caracteres`);
  }
  return v;
}

function numerico(valor: unknown, chave: string): number {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    throw new ActionError('invalid_params', `"${chave}" precisa ser número finito`);
  }
  return valor;
}

function idsDe(valor: unknown): readonly string[] {
  if (!Array.isArray(valor)) throw new ActionError('invalid_params', '"ids" precisa ser lista');
  return valor.map((item) => {
    if (typeof item !== 'string' || !item.trim()) {
      throw new ActionError('invalid_params', '"ids" precisa de textos não vazios');
    }
    return item;
  });
}

/** Sessão do pedido: explícita em `sessionId` ou a única aberta (a do bridge). */
function sessaoDe(portas: RpcPorts, params: Readonly<Record<string, unknown>>): string {
  const bruto = params.sessionId;
  if (bruto !== undefined) {
    if (typeof bruto !== 'string' || !bruto.trim() || bruto.length > 64) {
      throw new ActionError('invalid_params', '"sessionId" inválido');
    }
    portas.sessions.info(bruto);
    return bruto;
  }
  const abertas = portas.sessions.list();
  const unica = abertas.length === 1 ? abertas[0] : undefined;
  if (unica) return unica.id;
  if (abertas.length === 0) throw new ActionError('not_found', 'nenhuma sessão aberta: chame "session.open" antes');
  throw new ActionError('invalid_params', `"sessionId" é obrigatório (${abertas.length} sessões abertas)`);
}

/** Um passo de desfazer gravado por RPC: versão depois do lote, versão antes e a sessão dona. */
interface Passo {
  versao: number;
  readonly base: number;
  readonly dono: string;
  readonly grupo?: object;
}

interface Lembrete {
  passos: Passo[];
}

/** Chaves de agrupamento (`group`): lotes da mesma sessão e do mesmo grupo viram um único passo de desfazer. */
type Grupos = Map<string, object>;
const GRUPOS_MAX = 32;

function chaveDoGrupo(grupos: Grupos, sessaoId: string, params: Readonly<Record<string, unknown>>): object | undefined {
  const bruto = params.group;
  if (bruto === undefined) return undefined;
  if (typeof bruto !== 'string' || !bruto.trim() || bruto.length > 64) {
    throw new ActionError('invalid_params', '"group" precisa ser texto de 1..64 caracteres');
  }
  const id = `${sessaoId}:${bruto}`;
  let chave = grupos.get(id);
  if (!chave) {
    chave = {};
    grupos.set(id, chave);
    if (grupos.size > GRUPOS_MAX) {
      const primeiro = grupos.keys().next().value;
      if (primeiro !== undefined) grupos.delete(primeiro);
    }
  }
  return chave;
}

function esquecerSessao(lembrete: Lembrete, sessaoId: string): void {
  lembrete.passos = lembrete.passos.filter((passo) => passo.dono !== sessaoId);
}

function aplicar(
  portas: RpcPorts,
  params: Readonly<Record<string, unknown>>,
  lembrete: Lembrete,
  grupos: Grupos,
): { ok: true; applied: number; rev: number; diff: RehearsalDiff } {
  const sessaoId = sessaoDe(portas, params);
  const rotulo = texto(params, 'label', 120);
  const bruto = params.commands;
  if (!Array.isArray(bruto)) throw new ActionError('invalid_params', '"commands" precisa ser lista');
  const comandos: readonly unknown[] = bruto;
  const rev = params.rev;
  if (typeof rev !== 'number' || !Number.isInteger(rev) || rev < 0) {
    throw new ActionError('invalid_params', '"rev" precisa ser inteiro >= 0');
  }
  const dryRun = params.dryRun === true;
  let atual: number;
  try {
    atual = portas.checkRev(rev);
  } catch (erro) {
    if (!dryRun) esquecerSessao(lembrete, sessaoId);
    throw erro;
  }
  const diff = portas.preview(comandos);
  if (!diff.ok) {
    if (!dryRun) esquecerSessao(lembrete, sessaoId);
    const primeiro = diff.details[0]?.message ?? 'o lote deixaria o projeto inválido';
    throw new ActionError('invalid_params', primeiro, { rev: atual, errors: diff.errors });
  }
  // Ensaio pedido pelo cliente (prévia do agente/suplemento): devolve o diff sem tocar no histórico.
  if (dryRun) {
    return { ok: true, applied: 0, rev: atual, diff };
  }
  const store = portas.store;
  const antes = versaoDe(store);
  const grupo = chaveDoGrupo(grupos, sessaoId, params);
  // O assistente manda o nome interno da ação; o Desfazer precisa dizer o que foi feito. Suplemento traz o próprio rótulo.
  const doAssistente = !portas.sessions.pluginOf(sessaoId);
  const familiaDe = ({ id, familyId }: { id?: string; familyId?: string }): string | undefined => {
    const elemento = id ? store.project?.elements[id] : undefined;
    const familia = familyId ?? (elemento && 'familyId' in elemento ? elemento.familyId : undefined);
    if (!familia) return undefined;
    const doLote = (comandos as readonly { type?: string; family?: { id?: string; nome?: string } }[]).find(
      (c) => c.type === 'upsertFamily' && c.family?.id === familia,
    );
    return store.project?.componentFamilies?.[familia]?.nome ?? doLote?.family?.nome;
  };
  const resumo = doAssistente ? passoDosComandos(comandos, (id) => store.project?.elements[id]?.kind, familiaDe) : null;
  // Sem resumo, um rótulo escrito em linguagem comum vale mais que o nome geral; o nome de uma ação, não.
  const interno = /^(mutate|[a-z]+(\.[a-zA-Z]+)+)$/.test(rotulo);
  const passo = doAssistente && (resumo || interno) ? rotuloDoPasso(resumo) : rotulo;
  let aplicados = 0;
  try {
    store.transaction(
      passo,
      () => {
        for (const comando of comandos) {
          store.exec(comando as Command);
          aplicados += 1;
        }
      },
      grupo,
    );
  } catch (erro) {
    // A transação já pode ter gravado patches antes de falhar: desfaz para manter "tudo ou nada".
    if (versaoDe(store) !== antes) store.undo();
    esquecerSessao(lembrete, sessaoId);
    throw new ActionError('internal', `falha ao aplicar o lote: ${mensagemDe(erro)}`, { rev: portas.rev() });
  }
  const depois = versaoDe(store);
  if (depois === antes) {
    // Chamada que não mudou nada não vira passo de desfazer nem deixa o desfazer alcançar um lote anterior.
    esquecerSessao(lembrete, sessaoId);
    portas.sessions.audit.record({
      sessionId: sessaoId,
      pluginId: portas.sessions.pluginOf(sessaoId),
      action: 'apply',
      ok: true,
      detail: rotulo,
    });
    return { ok: true, applied: 0, rev: portas.rev(), diff };
  }
  if (doAssistente && store.undoLabel) registrarPasso(store, store.undoLabel);
  const passos = lembrete.passos;
  const topo = passos[passos.length - 1];
  if (grupo && topo && topo.dono === sessaoId && topo.grupo === grupo && topo.versao === antes) {
    topo.versao = depois;
  } else {
    passos.push({ versao: depois, base: antes, dono: sessaoId, ...(grupo ? { grupo } : {}) });
  }
  portas.sessions.audit.record({
    sessionId: sessaoId,
    pluginId: portas.sessions.pluginOf(sessaoId),
    action: 'apply',
    ok: true,
    detail: rotulo,
  });
  return { ok: true, applied: aplicados, rev: portas.rev(), diff };
}

function desfazer(
  portas: RpcPorts,
  params: Readonly<Record<string, unknown>>,
  lembrete: Lembrete,
): UndoOutcome {
  const sessaoId = sessaoDe(portas, params);
  const store = portas.store;
  if (!store.canUndo) {
    return { ok: false, code: 'empty', message: 'não há nada para desfazer no projeto' };
  }
  const passos = lembrete.passos;
  const topo = passos[passos.length - 1];
  if (!topo || topo.dono !== sessaoId || topo.versao !== versaoDe(store)) {
    return {
      ok: false,
      code: 'undo_not_mine',
      message: 'o topo do histórico não é um lote desta sessão; aplique um lote corretivo em vez de desfazer',
    };
  }
  store.undo();
  passos.pop();
  const agora = versaoDe(store);
  if (passos.length > 0) {
    const anterior = passos[passos.length - 1]!;
    // Só continua desfazendo os passos contíguos da sessão; edição manual no meio interrompe a corrente.
    if (anterior.versao === topo.base) anterior.versao = agora;
    else passos.length = 0;
  }
  const rev = portas.rev();
  portas.sessions.audit.record({
    sessionId: sessaoId,
    pluginId: portas.sessions.pluginOf(sessaoId),
    action: 'undo',
    ok: true,
    detail: `rev ${rev}`,
  });
  return { ok: true, rev };
}

function selecao(portas: RpcPorts, params: Readonly<Record<string, unknown>>): SessionInfo {
  const sessaoId = sessaoDe(portas, params);
  const modo = params.mode ?? 'set';
  if (typeof modo !== 'string' || !MODOS_SELECAO.includes(modo as ModoSelecao)) {
    throw new ActionError('invalid_params', `"mode" inválido: "${String(modo).slice(0, 16)}"`);
  }
  if (params.ids === undefined) return portas.sessions.info(sessaoId);
  const ids = idsDe(params.ids);
  const atual = portas.sessions.info(sessaoId).selection;
  const proximos =
    modo === 'set' ? ids : modo === 'add' ? [...atual, ...ids] : atual.filter((id) => !ids.includes(id));
  return portas.sessions.setSelection(sessaoId, proximos);
}

function cursor(portas: RpcPorts, params: Readonly<Record<string, unknown>>): SessionInfo {
  const sessaoId = sessaoDe(portas, params);
  const patch: { x?: number; y?: number; label?: string; visible?: boolean } = {};
  if (params.x !== undefined) patch.x = numerico(params.x, 'x');
  if (params.y !== undefined) patch.y = numerico(params.y, 'y');
  if (params.label !== undefined) {
    if (typeof params.label !== 'string' || params.label.length > 40) {
      throw new ActionError('invalid_params', '"label" precisa ser texto de até 40 caracteres');
    }
    patch.label = params.label;
  }
  if (params.visible !== undefined) {
    if (typeof params.visible !== 'boolean') throw new ActionError('invalid_params', '"visible" precisa ser booleano');
    patch.visible = params.visible;
  }
  if (Object.keys(patch).length === 0) return portas.sessions.info(sessaoId);
  return portas.sessions.setCursor(sessaoId, patch);
}

function pedidoDeCaptura(params: Readonly<Record<string, unknown>>): CaptureRequest {
  const kind = params.kind;
  if (typeof kind !== 'string' || !TIPOS_CAPTURA.includes(kind as CaptureKind)) {
    throw new ActionError('invalid_params', `tipo de captura inválido: "${String(kind).slice(0, 16)}"`);
  }
  const idOpcional = (chave: 'levelId' | 'sectionId' | 'sheetId' | 'familiaId' | 'vista'): string | undefined => {
    const valor = params[chave];
    if (valor === undefined) return undefined;
    if (typeof valor !== 'string' || !valor.trim() || valor.length > 200) {
      throw new ActionError('invalid_params', `"${chave}" inválido`);
    }
    return valor;
  };
  const levelId = idOpcional('levelId');
  const sectionId = idOpcional('sectionId');
  const sheetId = idOpcional('sheetId');
  const familiaId = idOpcional('familiaId');
  const vista = idOpcional('vista') as CaptureRequest['vista'];
  const lado = (chave: 'width' | 'height'): number | undefined => {
    if (params[chave] === undefined) return undefined;
    const n = numerico(params[chave], chave);
    if (!Number.isInteger(n)) throw new ActionError('invalid_params', `"${chave}" precisa ser inteiro`);
    return n;
  };
  const width = lado('width');
  const height = lado('height');
  const camera = params.camera === undefined ? undefined : (params.camera as unknown as CaptureCamera);
  const bbox = params.bbox === undefined ? undefined : (params.bbox as unknown as CaptureBBox);
  return {
    kind: kind as CaptureKind,
    ...(levelId === undefined ? {} : { levelId }),
    ...(sectionId === undefined ? {} : { sectionId }),
    ...(sheetId === undefined ? {} : { sheetId }),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(camera === undefined ? {} : { camera }),
    ...(bbox === undefined ? {} : { bbox }),
    ...(familiaId === undefined ? {} : { familiaId }),
    ...(vista === undefined ? {} : { vista }),
  };
}

/** Constrói os handlers com as portas dadas; cada instância tem o próprio lembrete de desfazer. */
export function createRpcHandlers(portas: RpcPorts): Readonly<Record<string, RpcHandler>> {
  const lembrete: Lembrete = { passos: [] };
  const grupos: Grupos = new Map();
  return {
    'schema.list': () => ({ actions: portas.list() }),
    'schema.describe': (params) => {
      const id = texto(params, 'id', 200);
      const descrita = portas.describe(id);
      if (!descrita) throw new ActionError('not_found', `ação desconhecida: "${id}"`, { id });
      return descrita;
    },
    action: async (params) => {
      const id = texto(params, 'id', 200);
      const sessaoId = sessaoDe(portas, params);
      const pedido = params.params === undefined ? {} : params.params;
      if (!isRecord(pedido)) throw new ActionError('invalid_params', '"params" precisa ser objeto');
      const saida = await portas.run(id, pedido, { sessionId: sessaoId });
      return {
        ...(saida.commands === undefined ? {} : { commands: [...saida.commands] }),
        ...(saida.result === undefined ? {} : { result: saida.result }),
      };
    },
    apply: (params) => aplicar(portas, params, lembrete, grupos),
    query: async (params) => {
      const kind = texto(params, 'kind', 200);
      const descrita = portas.describe(kind);
      if (!descrita) throw new ActionError('not_found', `consulta desconhecida: "${kind}"`, { kind });
      if (descrita.group !== 'query') {
        throw new ActionError('invalid_params', `"${kind}" não é consulta (grupo "${descrita.group}")`, { kind });
      }
      const pedido = params.params === undefined ? {} : params.params;
      if (!isRecord(pedido)) throw new ActionError('invalid_params', '"params" precisa ser objeto');
      const sessaoId = sessaoDe(portas, params);
      const saida = await portas.run(kind, pedido, { sessionId: sessaoId });
      return { result: saida.result ?? null };
    },
    capture: (params) => portas.capture.capture(pedidoDeCaptura(params)),
    selection: (params) => selecao(portas, params),
    cursor: (params) => cursor(portas, params),
    undo: (params) => desfazer(portas, params, lembrete),
  };
}

/** Portas reais do app (registro, captura e projeto vivos). */
export function portasDoApp(sessoes: SessionService = sessions): RpcPorts {
  return {
    sessions: sessoes,
    list,
    describe,
    run,
    capture,
    preview: (commands) => preview(commands),
    checkRev,
    rev: () => revision.rev(),
    store: editor.store,
  };
}

let instalado = false;

/** Registra os métodos no serviço de sessões uma vez (idempotente). */
export function installRpcHandlers(portas: RpcPorts = portasDoApp()): void {
  if (instalado) return;
  const handlers = createRpcHandlers(portas);
  const desregistrar: Array<() => void> = [];
  try {
    for (const [metodo, handler] of Object.entries(handlers)) {
      desregistrar.push(portas.sessions.registerRpc(metodo, handler));
    }
  } catch (erro) {
    for (const cancelar of desregistrar) cancelar();
    throw erro;
  }
  instalado = true;
}
