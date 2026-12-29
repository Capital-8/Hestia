/**
 * Portas de AÇÃO, SESSÃO e CAPTURA do app para suplementos (docs/ia/PLANO.md §5.2, decisão 0060).
 *
 * Este módulo é PURO: recebe o catálogo de ações, o serviço de sessões e a captura por injeção, então roda igual no app
 * e nos testes (sem editor, sem React). A ligação real fica em `appActionPorts.ts`; o Worker do script recebe as portas
 * por `scriptActionPorts` (chamadas assíncronas, uma mensagem por chamada).
 *
 * Garantias: a concessão é conferida a cada chamada (`pluginActionsApi`/`pluginSessionApi`/`pluginCaptureApi`); o
 * suplemento só enxerga as PRÓPRIAS sessões; a ação contribuída é `<pluginId>:<id>` e devolve `{ commands?, result? }`
 * — nunca aplica nada (o host segue ensaio → prévia → apply).
 */

import {
  ActionError,
  type ActionDef,
  type ActionResult,
  type Bilingual,
  type CapturePort as HostCapturePort,
  type CaptureRequest,
  type Cursor,
  type DescribedAction,
  type JsonValue,
  type OpenSessionOptions,
  type ParamSchema,
  type SessionInfo,
} from '@hestia/action-api';
import {
  pluginActionsApi,
  pluginCaptureApi,
  pluginSessionApi,
  type ActionContribution,  type ActionCursor,
  type ActionParams,
  type ActionPort,
  type ActionSessionOpenOptions,
  type ActionSessionView,
  type ActionSummary,
  type CapturePort as PluginCapturePort,
  type PluginText,
  type ScriptPorts,
  type SessionPort,
} from '@hestia/plugin-api';

/** Catálogo de ações do host (o app passa `list`/`describe`/`run` de `actions/registry.ts`). */
export interface ActionCatalog {
  list(): readonly DescribedAction[];
  describe(id: string): DescribedAction | undefined;
  run(id: string, params: unknown, options: { readonly pluginId: string | null }): Promise<ActionResult>;
}

/** Parte do serviço de sessões que a porta usa (`sessions`, de `session/host.ts`). */
export interface SessionCatalog {
  open(options: OpenSessionOptions, meta?: { readonly pluginId?: string | null }): SessionInfo;
  close(id: string): void;
  list(): readonly SessionInfo[];
  info(id: string): SessionInfo;
  setCursor(id: string, patch: Partial<Cursor>): SessionInfo;
  setSelection(id: string, ids: readonly string[]): SessionInfo;
  pluginOf(id: string): string | null;
}

/** Dependências do app (ou dublês, nos testes). */
export interface PluginActionDeps {
  readonly actions: ActionCatalog;
  readonly sessions: SessionCatalog;
  readonly capture: HostCapturePort;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const objeto = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {});
const texto = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const numero = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** `{ pt, en }` a partir do texto do manifesto (string vale para os dois idiomas). */
function bilingue(t: PluginText): Bilingual {
  return typeof t === 'string' ? { pt: t, en: t } : { pt: t.pt, en: t.en };
}

/** Forma pública de uma ação do host para a porta do suplemento (sem a implementação). */
export function actionSummary(d: DescribedAction): ActionSummary {
  return {
    id: d.id,
    group: d.group,
    permission: d.permission,
    title: d.title,
    mutates: d.mutates,
    ...(d.description ? { description: d.description } : {}),
    // `ParamSchema` é JSON puro; a porta usa a forma local para não depender do tipo do contrato congelado.
    ...(d.params ? { params: d.params as ActionParams } : {}),
  };
}

/** Porta de ações sobre o registro do app: executa com o `pluginId` de origem (o contexto da ação). */
export function createActionPort(catalog: ActionCatalog): ActionPort {
  return {
    list: () => catalog.list().map(actionSummary),
    describe(id) {
      const d = catalog.describe(id);
      return d ? actionSummary(d) : undefined;
    },
    async run(id, params, pluginId) {
      const r = await catalog.run(id, params, { pluginId });
      return {
        ...(r.commands !== undefined ? { commands: r.commands } : {}),
        ...(r.result !== undefined ? { result: r.result } : {}),
      };
    },
  };
}

/** A única sessão do suplemento (para `close()` sem id). */
function unicaDoPlugin(service: SessionCatalog, pluginId: string): string {
  const minhas = service.list().filter((s) => service.pluginOf(s.id) === pluginId);
  const primeira = minhas[0];
  if (minhas.length === 0 || primeira === undefined) throw new ActionError('not_found', 'nenhuma sessão do suplemento');
  if (minhas.length > 1) throw new ActionError('forbidden', 'mais de uma sessão do suplemento; informe o id');
  return primeira.id;
}

/** Porta de sessões: toda chamada confere que a sessão foi aberta PELO suplemento (D4, `session.own`). */
export function createSessionPort(service: SessionCatalog): SessionPort {
  const own = (id: string, pluginId: string): SessionInfo => {
    if (service.pluginOf(id) !== pluginId) throw new ActionError('forbidden', `sessão "${id}" não pertence a "${pluginId}"`);
    return service.info(id);
  };
  return {
    open: (options, pluginId) => service.open(options, { pluginId }),
    close(id, pluginId) {
      const alvo = id ?? unicaDoPlugin(service, pluginId);
      own(alvo, pluginId);
      service.close(alvo);
    },
    list: (pluginId) => service.list().filter((s) => service.pluginOf(s.id) === pluginId),
    info: (id, pluginId) => own(id, pluginId),
    setCursor(id, patch, pluginId) {
      own(id, pluginId);
      return service.setCursor(id, patch);
    },
    setSelection(id, ids, pluginId) {
      own(id, pluginId);
      return service.setSelection(id, ids);
    },
  };
}

/** Porta de captura: o host desenha; a porta só transporta bytes e a permissão é conferida no portão. */
export function createCapturePort(source: HostCapturePort): PluginCapturePort {
  // Os suplementos não pedem a captura `movel`: o resultado é sempre de um dos tipos do contrato deles.
  return { capture: (request) => source.capture(request) as ReturnType<PluginCapturePort['capture']> };
}

/** Dados vindos do Worker: valida a forma mínima antes de entregar ao serviço (o serviço valida o resto). */
function aberturaDe(v: unknown): ActionSessionOpenOptions {
  const o = objeto(v);
  const view = objeto(o['view']);
  const cursor = objeto(o['cursor']);
  const kind = view['kind'];
  return {
    name: typeof o['name'] === 'string' ? o['name'] : '',
    ...(texto(o['color']) ? { color: texto(o['color']) } : {}),
    ...(typeof o['agent'] === 'string' || o['agent'] === null ? { agent: o['agent'] as string | null } : {}),
    ...(kind === 'plan' || kind === '3d' || kind === 'section'
      ? {
          view: {
            kind,
            ...(texto(view['levelId']) ? { levelId: texto(view['levelId']) } : {}),
            ...(texto(view['sectionId']) ? { sectionId: texto(view['sectionId']) } : {}),
            ...(numero(view['zoom']) !== undefined ? { zoom: numero(view['zoom']) } : {}),
          } satisfies ActionSessionView,
        }
      : {}),
    ...(Object.keys(cursor).length > 0
      ? {
          cursor: {
            ...(numero(cursor['x']) !== undefined ? { x: numero(cursor['x']) } : {}),
            ...(numero(cursor['y']) !== undefined ? { y: numero(cursor['y']) } : {}),
            ...(texto(cursor['label']) ? { label: texto(cursor['label']) } : {}),
            ...(typeof cursor['visible'] === 'boolean' ? { visible: cursor['visible'] } : {}),
          } satisfies Partial<ActionCursor>,
        }
      : {}),
  };
}

function cursorPatchDe(v: unknown): Partial<ActionCursor> {
  const o = objeto(v);
  return {
    ...(numero(o['x']) !== undefined ? { x: numero(o['x']) } : {}),
    ...(numero(o['y']) !== undefined ? { y: numero(o['y']) } : {}),
    ...(texto(o['label']) !== undefined ? { label: texto(o['label']) } : {}),
    ...(typeof o['visible'] === 'boolean' ? { visible: o['visible'] } : {}),
  };
}

const CAPTURE_KINDS = ['plan', '3d', 'section', 'sheet'] as const;

function capturaDe(v: unknown): CaptureRequest & { kind: Exclude<CaptureRequest['kind'], 'movel'> } {
  const o = objeto(v);
  const kind = (CAPTURE_KINDS as readonly unknown[]).includes(o['kind']) ? (o['kind'] as Exclude<CaptureRequest['kind'], 'movel'>) : undefined;
  if (!kind) throw new ActionError('invalid_params', '"kind" da captura inválido');
  return {
    kind,
    ...(texto(o['levelId']) ? { levelId: texto(o['levelId']) } : {}),
    ...(texto(o['sectionId']) ? { sectionId: texto(o['sectionId']) } : {}),
    ...(texto(o['sheetId']) ? { sheetId: texto(o['sheetId']) } : {}),
    ...(numero(o['width']) !== undefined ? { width: numero(o['width']) } : {}),
    ...(numero(o['height']) !== undefined ? { height: numero(o['height']) } : {}),
    ...(isRecord(o['camera']) ? { camera: o['camera'] as unknown as CaptureRequest['camera'] } : {}),
    ...(isRecord(o['bbox']) ? { bbox: o['bbox'] as unknown as CaptureRequest['bbox'] } : {}),
  };
}

/**
 * Portas do Worker do script: cada método é uma chamada ao host. Os portões (`pluginActionsApi` etc.) fixam o
 * `pluginId` e conferem a concessão de novo; aqui só se normaliza o dado que chega do Worker (não confiável).
 */
export function scriptActionPorts(deps: PluginActionDeps, pluginId: string, grants: readonly string[]): ScriptPorts {
  const granted = (): readonly string[] => grants;
  const actions = pluginActionsApi(createActionPort(deps.actions), pluginId, granted);
  const session = pluginSessionApi(createSessionPort(deps.sessions), pluginId, granted);
  const capture = pluginCaptureApi(createCapturePort(deps.capture), granted);
  return {
    actionsList: () => actions.list(),
    actionsDescribe: (id) => actions.describe(id),
    actionsRun: (id, params) => actions.run(id, objeto(params)),
    sessionOpen: (options) => session.open(aberturaDe(options)),
    sessionClose: (id) => session.close(id ?? undefined),
    sessionList: () => session.list(),
    sessionInfo: (id) => session.info(id),
    sessionCursor: (id, patch) => (patch === null || patch === undefined ? session.cursor(id) : session.cursor(id, cursorPatchDe(patch))),
    sessionSelection: (id, ids) => (ids === null || ids === undefined ? session.selection(id) : session.selection(id, listaDeIds(ids))),
    capture: (request) => capture.capture(capturaDe(request)),
  };
}

function listaDeIds(v: unknown): readonly string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** JSON Schema do manifesto (opaco); o registro do host valida os parâmetros de verdade. */
function schemaDe(v: JsonValue | undefined): ParamSchema | undefined {
  return isRecord(v) ? (v as ParamSchema) : undefined;
}

/**
 * Resultado do handler da ação contribuída: `{ commands?, result? }` passa direto (o host ensaia/aplica);
 * qualquer outro valor vira `result`. `commands` acima do teto é recusado (nada é aplicado).
 */
export function actionOutcome(v: unknown, maxCommands?: number): ActionResult {
  if (isRecord(v) && Array.isArray(v['commands'])) {
    const commands = v['commands'];
    if (maxCommands !== undefined && commands.length > maxCommands) {
      throw new ActionError('forbidden', `resultado acima de ${maxCommands} comandos`);
    }
    const result = v['result'];
    return { commands, ...(result !== undefined ? { result: result as JsonValue } : {}) };
  }
  return { result: v === undefined ? null : (v as JsonValue) };
}

/**
 * Definições das ações contribuídas (`<pluginId>:<id>`) para o registro do host. `call` é o carregador do suplemento
 * (`loader.call(pluginId, handler, [params])`); a definição NÃO aplica comandos.
 */
export function contributedActionDefs(
  pluginId: string,
  actions: readonly ActionContribution[],
  call: (handler: string, params: ActionParams) => Promise<unknown>,
  maxCommands?: number,
): ActionDef[] {
  return actions.map((c) => {
    const params = schemaDe(c.params);
    return {
      id: `${pluginId}:${c.id}`,
      group: c.group,
      title: bilingue(c.title),
      ...(params ? { params } : {}),
      headless: true,
      mutates: c.mutates,
      run: async (_ctx, values) => actionOutcome(await call(c.handler, values), maxCommands),
    };
  });
}
