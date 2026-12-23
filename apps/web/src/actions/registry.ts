/**
 * Registro único de ações do aplicativo (docs/ia/PLANO.md §5).
 *
 * A faixa, os diálogos, os suplementos e o agente MCP executam a MESMA definição. O registro não aplica comandos:
 * ele valida os parâmetros e devolve `{ commands?, result? }`; o host ensaia, mostra a prévia e aplica o lote atômico.
 *
 * Integração da frente q1 (PEDIDOS 1–4): consultas registradas, revisão/conflito, captura PNG e diff do ensaio.
 * A seleção vem da sessão (`sessionId === 'ui'` usa a seleção global); o host de sessões fica em `../session/host.ts`.
 */

import {
  ActionError,
  createActionRegistry,
  ownerOfAction,
  type ActionContext,
  type ActionDef,
  type ActionResult,
  type DescribedAction,
  type ProjectSnapshot,
} from '@hestia/action-api';
import { newId } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useUi } from '../editor/state.ts';
import { sessions } from '../session/host.ts';
import { lerCena3D, prepararCena3D } from '../editor/vista3dAoVivo.ts';
import { createCapturePort } from './capture.ts';
import { criarCenaDeReserva, type CenaDeReserva } from './cenaDeReserva.ts';
import { bibliotecaActions } from './biblioteca/index.ts';
import { contentActions } from './content/index.ts';
import { instalacoesActions } from './instalacoes/index.ts';
import { circulationActions } from './circulation/index.ts';
import { docsActions } from './docs/index.ts';
import { libraryActions } from './library/index.ts';
import { fluxoActions } from './model/fluxoPropor.ts';
import { modelActions } from './model/index.ts';
import { previewCommands, type PreviewOptions, type RehearsalDiff } from './preview.ts';
import { projectActions } from './project/index.ts';
import { createQueryActions } from './query/index.ts';
import { RevisionHost } from './rev.ts';
import { siteActions } from './site/index.ts';

/** Revisão monotônica do host (reusa `ProjectStore.contentVersion`: o Salvar não a muda) e ids tocados por lote. */
export const revision = new RevisionHost(editor.store);

/** Cena 3D de reserva (captura 3D com planta/prancha/corte ativos): uma por versão do projeto e descartada ao trocar. */
let reserva3d: { readonly versao: number; readonly cena: CenaDeReserva } | null = null;

function prepararCenaDeReserva(): boolean {
  if (!editor.project) return false;
  const versao = editor.store.version;
  if (reserva3d && reserva3d.versao === versao) return true;
  reserva3d?.cena.modelo.dispose();
  reserva3d = null;
  if (editor.project.levels.length === 0) return false;
  try {
    reserva3d = { versao, cena: criarCenaDeReserva(editor.project) };
    return true;
  } catch {
    return false;
  }
}

function lerCenaDeReserva(): CenaDeReserva['viva'] | null {
  return reserva3d?.versao === editor.store.version ? reserva3d.cena.viva : null;
}

/** Captura PNG determinística (planta, corte, 3D; prancha ainda não ligada). */
export const capture = createCapturePort({
  read: () => editor.project,
  version: () => editor.store.version,
  prepare3d: () => prepararCena3D() || prepararCenaDeReserva(),
  scene3d: () => lerCena3D() ?? lerCenaDeReserva(),
});

const queryActions = createQueryActions({
  selection: (sessionId) => (sessionId === 'ui' ? useUi.getState().selection : sessions.selection(sessionId)),
});

/** Ações do host disponíveis nesta onda (as demais áreas registram aqui quando chegarem). */
export const actions = createActionRegistry([
  ...projectActions,
  ...modelActions,
  ...fluxoActions,
  ...siteActions,
  ...libraryActions,
  ...queryActions,
  ...docsActions,
  ...contentActions,
  ...circulationActions,
  ...instalacoesActions,
  ...bibliotecaActions,
]);

/**
 * Ações CONTRIBUÍDAS por suplementos (ADR 0060, docs/ia/PLANO.md §5.1): id `<pluginId>:<id>`, sem sobrescrever ação do
 * host. O contrato do registro não remove definições, então as contribuídas ficam num registro próprio, recriado a
 * cada mudança; `list`/`describe`/`run` leem os dois. Nada aqui executa código de suplemento: o `run` da definição
 * contribuída é quem chama o handler, pelo carregador.
 */
const contributed = new Map<string, ActionDef>();
let contributedRegistry = createActionRegistry();

/** Registra as ações de um suplemento; devolve a função que as retira (desativar/falhar/desinstalar). */
export function registerContributedActions(defs: readonly ActionDef[]): () => void {
  if (defs.length === 0) return () => undefined;
  createActionRegistry(defs); // valida id/headless/título/grupo (lança ActionError)
  for (const def of defs) {
    if (ownerOfAction(def.id) === null) throw new ActionError('bad_id', `ação contribuída sem namespace: "${def.id}"`);
    if (actions.has(def.id) || contributed.has(def.id)) throw new ActionError('duplicate', `ação duplicada: "${def.id}"`);
  }
  for (const def of defs) contributed.set(def.id, def);
  contributedRegistry = createActionRegistry([...contributed.values()]);
  return () => {
    for (const def of defs) contributed.delete(def.id);
    contributedRegistry = createActionRegistry([...contributed.values()]);
  };
}

export interface RunOptions {
  /** Sessão que chama; a interface humana usa `ui`. */
  readonly sessionId?: string;
  /** Suplemento de origem, ou `null` para a interface humana. */
  readonly pluginId?: string | null;
  /** Emissor de ids quando a chamada vem de um suplemento (o ensaio do lote confere a emissão). */
  readonly newId?: (prefixo: string) => string;
}

/**
 * Contexto real do host. `rev` usa o contador monotônico do histórico (`ProjectStore.version`), que sobe a cada
 * escrita (inclusive desfazer). `read()` entrega uma cópia isolada e `newId` é o mesmo gerador do app.
 */
export function appContext(options: RunOptions = {}): ActionContext {
  return {
    sessionId: options.sessionId ?? 'ui',
    pluginId: options.pluginId ?? null,
    rev: revision.rev(),
    read: () => structuredClone(editor.project) as unknown as ProjectSnapshot,
    newId: options.newId ?? newId,
  };
}

/** Catálogo público, sem a implementação (host + contribuídas). */
export function list(): readonly DescribedAction[] {
  return [...actions.list(), ...contributedRegistry.list()].sort((a, b) => a.id.localeCompare(b.id));
}

/** Forma pública de uma ação, ou `undefined` se o id não existe. */
export function describe(id: string): DescribedAction | undefined {
  return actions.describe(id) ?? contributedRegistry.describe(id);
}

/** Executa a ação com os parâmetros validados pelo registro. Nunca aplica os comandos. */
export function run(id: string, params: unknown = {}, options: RunOptions = {}): Promise<ActionResult> {
  const registro = contributedRegistry.has(id) ? contributedRegistry : actions;
  return registro.run(id, params, appContext(options));
}

/** Ensaio de um lote no projeto vivo, sem gravar: o diff que a prévia mostra. */
export function preview(commands: readonly unknown[], options: PreviewOptions = {}): RehearsalDiff {
  return previewCommands(editor.store, commands, options);
}

/** Confere a revisão de uma chamada antes de aplicar (concorrência otimista). */
export function checkRev(rev: number): number {
  return revision.check(rev);
}
