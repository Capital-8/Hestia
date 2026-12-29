/* eslint-disable max-lines -- integração da plataforma de plugins (portas, jobs, eventos, webview) num módulo puro. */
/**
 * Núcleo de integração dos suplementos (ADR 0057, spec 08 §7): junta instalador, carregador, registro de contribuições,
 * portas do modelo (fase C), Worker de script e executor de ações. Sem React e sem acesso global: tudo entra por
 * `SupplementRuntimeOptions`, por isso roda igual no app e nos testes de integração (vitest, sem navegador).
 *
 * Garantias: instalar NÃO executa nem concede nada; só `approve` (decisão do usuário na tela de revisão) grava
 * concessões e ativa; qualquer erro de suplemento vira log/aviso e o app segue.
 */
import {
  CAPABILITY_REQUIRES_V2,
  type CapabilityV2,
  type ContributionRegistry,
  type GeometryPort,
  type PluginText,
  resolveLimits,
  type ModelPort,
  type OverlayPort,
  type ScriptJobHooks,
  type ScriptLimits,
  type PluginDataPort,
  type WorkerLike,
} from '@hestia/plugin-api';
import type { ZipEntryData } from '@hestia/io';
import type { ActionDef } from '@hestia/action-api';
import type { PluginInfo } from './appModelPort.ts';
import { contributedActionDefs, scriptActionPorts, type PluginActionDeps } from './actionPorts.ts'; // ADR 0060
import { BatchPreview, type BatchOutcome } from './batchPreview.ts'; // SUPLEMENTOS (fase I)
import { IoBridge, type IoBridgeDeps, type IoOutcome } from './ioBridge.ts';
import { Installer, type InstallResult, type PackageStore } from './installer.ts';
import { PluginLoader, type SupState } from './loader.ts';
import { PluginLog } from './pluginLog.ts';
import { dataSpaceInfo, type DataSpaceInfo } from './supManage.ts'; // SUPLEMENTOS: fase J
import type { ContentOffer, ProjectStore } from '@hestia/model'; // SUPLEMENTOS: fase G + eventos (store do modelo)
import { contentOffers } from './contentBridge.ts'; // SUPLEMENTOS: fase G
import { JobManager, setPluginJobManager } from './jobs.ts'; // PLATAFORMA: jobs em segundo plano
import { ModelEventBroker } from './modelEvents.ts'; // PLATAFORMA: eventos do modelo/updaters
import { setWebviewHostProvider } from './webviewBridge.ts'; // PLATAFORMA: painel webview sandbox
import { setPluginActionExecutor, type PluginActionExecutor } from './registry.ts';
import { registrySink, scriptPortsFactory, validateManifestForInstall, type ScriptSceneSource } from './supSink.ts';
import type { FsPort } from '@hestia/plugin-api/src/fsPort.ts';
import { openPluginTool, type ToolBridgeDeps } from './toolBridge.ts'; // SUPLEMENTOS (fase H)
import { blockReason, type CatalogIndex } from './catalog.ts'; // S14: bloqueio ativo do catálogo

/** O que o usuário escolheu instalar. */
export type InstallSource = { kind: 'package'; bytes: Uint8Array } | { kind: 'folder'; files: readonly ZipEntryData[] };

/** Linha do gerenciador (cópia imutável do estado de um suplemento instalado). */
export interface SupplementRow {
  id: string;
  name: string;
  version: string;
  runtime: 'declarative' | 'script' | 'external';
  description?: string;
  /** Permissões pedidas pelo manifesto. */
  requested: string[];
  /** Permissões concedidas pelo usuário. */
  grants: string[];
  enabled: boolean;
  source: 'package' | 'folder';
  state: SupState;
  detail?: string;
  /** Motivo do bloqueio no catálogo (desativado ao iniciar/ativar mesmo sem abrir a aba do catálogo). */
  blockedReason?: string;
  /** Fase J: autor, versão do formato dos dados e instante da instalação (ms desde 1970, UTC). */
  author?: string;
  dataSchema: number;
  installedAt: number;
}

/** Resultado que um handler devolveu para mostrar ao usuário. */
export interface HandlerResult {
  pluginId: string;
  pluginName: string;
  title?: PluginText;
  message: PluginText;
  /** Relógio do host no início da ação, em ms (liga o resultado ao arquivo que ela gravou). */
  startedAt?: number;
}

/** Avisos para a barra de estado (a interface traduz pelo dicionário). */
export interface SupNotice {
  kind: 'handler-error' | 'failed' | 'unsupported';
  pluginName?: string;
  /** Motivo completo da falha (mostrado no aviso do kit); a barra de estado continua com a frase curta. */
  detail?: string;
}

export interface SupplementRuntimeOptions {
  store: PackageStore;
  createWorker: () => WorkerLike;
  registry: ContributionRegistry;
  /** Portas da fase C (modelo e dados do suplemento). */
  model: ModelPort;
  data: PluginDataPort;
  /**
   * Plataforma (docs/plugins/11): fonte da cena tesselada para `ctx.scene` (`scene.read`) e para o input `scene` do
   * exportador. Ausente = `ctx.scene` não existe e o exportador não recebe `scene`.
   */
  scene?: ScriptSceneSource;
  /**
   * Plataforma (docs/plugins/11): porta de arquivos mediados pelo usuário (`ctx.fs`, `io.file`). Ausente = `ctx.fs`
   * não existe e `fs.*` fica `unavailable`.
   */
  fs?: FsPort;
  /**
   * Plataforma (docs/plugins/11): porta de geometria/consultas espaciais e kernel 2D (`ctx.geometry`).
   * Ausente = `ctx.geometry` não existe no Worker.
   */
  geometry?: GeometryPort;
  /** ADR 0060: portas de ação, sessão e captura do script (`ctx.actions/session/capture`). Ausente = sem elas. */
  actionDeps?: PluginActionDeps;
  /** ADR 0060: publica as ações contribuídas no catálogo do host. Ausente = só as contribuições de interface. */
  registerActions?: (defs: readonly ActionDef[]) => () => void;
  log?: PluginLog;
  /** Liga o resolvedor de nome e `dataSchema` das portas (padrão do app: `setPluginInfoResolver`). */
  setInfoResolver?: (fn: (pluginId: string) => PluginInfo) => void;
  /** Agenda `loadAll` fora do caminho crítico (padrão do carregador: `setTimeout` de 0 ms). */
  defer?: (fn: () => void) => void;
  showResult?: (r: HandlerResult) => void;
  notify?: (n: SupNotice) => void;
  /** Fase F: entrega o arquivo exportado (`null` = destino cancelado). Ausente = exportar falha. */
  deliver?: IoBridgeDeps['deliver'];
  /** Fase F: seletor de arquivo da interface, para a ação `importer` (faixa/busca). */
  pickFile?: (extensions: readonly string[]) => Promise<{ name: string; bytes: Uint8Array } | null>;
  /** Fase F: resultado de cada importação/exportação (barra de estado). */
  onIo?: (o: IoOutcome) => void;
  /** Importação/exportação em andamento, para a janela com Cancelar. */
  onIoProgress?: IoBridgeDeps['onProgress'];
  /** Ação `check` (fase E): reavalia a verificação e avisa o resultado. Ligado pelo app (`supApp.ts`). */
  runCheck?: (pluginId: string, checkId: string) => void;
  /** Fase H: liga as ferramentas interativas ao editor e traduz os textos delas. Ausente = ferramenta vira `unsupported`. */
  tools?: Pick<ToolBridgeDeps, 'start' | 'text' | 'message'>;
  /** Fase I: prévia confirmável de lotes propostos por handlers (`{ proposal }`). Ausente = a proposta cai no resultado comum. */
  batch?: { version: () => number; undo: () => void; onOutcome?: (o: BatchOutcome) => void };
  /**
   * Plataforma (docs/plugins/11): store do modelo para o broker de eventos (`ctx.events` / `events.model`).
   * Sem ele `ctx.events` fica `unavailable`. O app passa `editor.store`.
   */
  eventStore?: ProjectStore;
  /** Emissor de ids do host (o mesmo do `ModelPort`) para validar ids novos nas reações de eventos. */
  modelIssuer?: { has(pluginId: string, id: string): boolean };
  /** Porta de sobreposição efêmera `view.overlay` (`ctx.overlay`); o app injeta `overlayStore`. */
  overlays?: OverlayPort;
  /** Releitura do índice do catálogo para bloqueio ativo (tempo curto; `null` sem rede). */
  catalogBlockProvider?: () => Promise<CatalogIndex | null>;
}

export type ApproveResult = { ok: true; state: SupState } | { ok: false; code: 'unknown' | 'missing_dependency' | 'not_requested' | 'activation_failed' | 'blocked'; detail?: string };

const isTxt = (v: unknown): v is PluginText =>
  typeof v === 'string' || (typeof v === 'object' && v !== null && typeof (v as { pt?: unknown }).pt === 'string' && typeof (v as { en?: unknown }).en === 'string');

const clip = (t: PluginText): PluginText => (typeof t === 'string' ? t.slice(0, 4000) : { pt: t.pt.slice(0, 4000), en: t.en.slice(0, 4000) });

/**
 * Convenção do resultado de um handler (spec 08 §6.1): texto, `{ title?, message }` com `PluginText`, ou qualquer JSON
 * (mostrado como texto). `null`/`undefined` = nada a mostrar. O resultado é dado não confiável: só vira texto simples.
 */
export function formatHandlerResult(v: unknown): { title?: PluginText; message: PluginText } | null {
  if (v === null || v === undefined) return null;
  if (isTxt(v)) return { message: clip(v) };
  if (typeof v === 'object' && isTxt((v as { message?: unknown }).message)) {
    const o = v as { title?: unknown; message: PluginText };
    return { ...(isTxt(o.title) ? { title: clip(o.title) } : {}), message: clip(o.message) };
  }
  try {
    return { message: (JSON.stringify(v, null, 2) ?? String(v)).slice(0, 4000) };
  } catch {
    return { message: String(v).slice(0, 4000) };
  }
}

/** Recusa a concessão de algo que o manifesto não pede, ou sem as permissões que ela exige (spec 08 §3 regra 2). */
function checkGrants(requested: readonly string[], set: ReadonlySet<string>): Extract<ApproveResult, { ok: false }> | null {
  for (const g of set) {
    if (!requested.includes(g)) return { ok: false, code: 'not_requested', detail: g };
    for (const dep of CAPABILITY_REQUIRES_V2[g as keyof typeof CAPABILITY_REQUIRES_V2] ?? []) {
      if (!set.has(dep)) return { ok: false, code: 'missing_dependency', detail: `${g} -> ${dep}` };
    }
  }
  return null;
}

export class SupplementRuntime {
  readonly log: PluginLog;
  readonly loader: PluginLoader;
  readonly installer: Installer;
  /** Importar e exportar de suplementos (fase F). */
  readonly io: IoBridge;
  /** Plataforma: gerenciador de jobs em segundo plano (`jobs.run`). */
  readonly jobs: JobManager;
  /** Plataforma: broker de eventos/updaters do modelo (`events.model`); null sem `eventStore`. */
  readonly events: ModelEventBroker | null;
  /** Prévia confirmável de lotes propostos por suplementos de IA (fase I); null se o app não ligou o desfazer. */
  readonly batch: BatchPreview | null;
  private rows: SupplementRow[] = [];
  private readonly subs = new Set<() => void>();
  private readonly infos = new Map<string, PluginInfo>();
  private readonly details = new Map<string, string>();
  private readonly blocked = new Map<string, string>();
  private readonly pending = new Set<Promise<unknown>>();

  constructor(private readonly o: SupplementRuntimeOptions) {
    this.log = o.log ?? new PluginLog();
    o.setInfoResolver?.((id) => this.infos.get(id) ?? { name: id, dataSchema: 1, version: '' });
    // Plataforma: jobs em segundo plano (`jobs.run`). O JobManager chama `cancelJob` no Worker do plugin;
    // `start`/progresso/resultado do Worker chegam pelos ganchos do ScriptHost (ver `jobHooks`).
    this.jobs = new JobManager({
      sendCancel: (pluginId, jobId) => {
        if (!this.loader.cancelJob(pluginId, jobId)) this.jobs.finish(jobId, false, undefined);
      },
      log: (level, text) => this.log.append('hestia', level, text),
    });
    try {
      setPluginJobManager(this.jobs);
    } catch {
      /* UI é opcional em testes/nódulo */
    }
    // Plataforma: broker de eventos do modelo (`events.model`). O `deliver` entrega ao Worker do plugin e devolve
    // a reação; o broker valida e aplica como um passo de desfazer.
    this.events = o.eventStore
      ? new ModelEventBroker({
          store: o.eventStore,
          deliver: (pluginId, event, payload) => this.loader.dispatchEvent(pluginId, event, payload),
          hasWrite: (pluginId) => o.registry.isGranted(pluginId, 'model.write') && o.registry.isGranted(pluginId, 'model.read'),
          ...(o.modelIssuer ? { issuer: o.modelIssuer } : {}),
          pluginInfo: (pluginId) => {
            const info = this.infos.get(pluginId);
            return info ? { name: info.name, dataSchema: info.dataSchema, version: info.version } : { name: pluginId };
          },
          log: (level, text) => this.log.append('hestia', level, text),
        })
      : null;
    this.loader = new PluginLoader({
      store: o.store,
      log: this.log,
      createWorker: o.createWorker,
      jobs: (pluginId) => this.jobHooks(pluginId),
      onPluginStop: (pluginId) => {
        this.events?.clearPlugin(pluginId);
        this.o.overlays?.clearPlugin(pluginId);
        this.jobs.failAllOfPlugin(pluginId, 'suplemento encerrado');
      },
      contributions: registrySink(
        o.registry,
        (id, info) => {
          if (info) this.infos.set(id, info);
          else this.infos.delete(id);
        },
        // ADR 0060: `<pluginId>:<id>` entra no catálogo do host; o `run` chama o handler pelo carregador (nunca aplica).
        (id, actions) => {
          const registrar = o.registerActions;
          if (!registrar) return () => undefined;
          return registrar(contributedActionDefs(id, actions, (handler, params) => this.loader.call(id, handler, [params])));
        },
      ),
      ports: (id, grants) => {
        const extras = {
          ...(o.scene ? { scene: o.scene } : {}),
          ...(o.fs ? { fs: o.fs } : {}),
          ...(o.geometry ? { geometry: o.geometry } : {}),
          ...(this.events ? { events: this.events } : {}),
          ...(o.overlays ? { overlays: o.overlays } : {}),
        };
        const base = scriptPortsFactory(o.model, o.data, extras)(id, grants);
        return o.actionDeps ? { ...base, ...scriptActionPorts(o.actionDeps, id, grants) } : base;
      },
      ...(o.defer ? { defer: o.defer } : {}),
      onChange: (id, state, detail) => this.onState(id, state, detail),
    });
    this.io = new IoBridge({
      registry: o.registry,
      call: (id, handler, args, opts) => this.loader.call(id, handler, args, opts),
      model: o.model,
      ...(o.scene ? { scene: () => o.scene!.read() } : {}),
      deliver: o.deliver ?? (() => Promise.reject(new Error('entrega de arquivo indisponível'))),
      nameOf: (id) => this.infos.get(id)?.name ?? id,
      log: (id, level, text) => this.log.append(id, level, text),
      ...(o.onIo ? { onOutcome: o.onIo } : {}),
      ...(o.onIoProgress ? { onProgress: o.onIoProgress } : {}),
      onHandlerError: (id, detail) => this.o.notify?.({ kind: 'handler-error', pluginName: this.infos.get(id)?.name ?? id, ...(detail ? { detail } : {}) }),
    });
    const b = o.batch;
    this.batch = b ? new BatchPreview({
      model: o.model,
      canWrite: (id) => o.registry.isGranted(id, 'model.write') && o.registry.isGranted(id, 'model.read'),
      version: b.version,
      undo: b.undo,
      log: (id, level, text) => this.log.append(id, level, text),
      ...(b.onOutcome ? { onOutcome: b.onOutcome } : {}),
    }) : null;
    this.installer = new Installer({ store: o.store, validateManifest: validateManifestForInstall });
    // Plataforma: registra o provedor do painel webview sandbox (docs/plugins/11). O iframe só fala com este
    // mediador, que confere capability e encaminha aos métodos permitidos (nunca ao editor/Tauri).
    try {
      setWebviewHostProvider({
        files: async (pluginId) => (await o.store.get(pluginId))?.files ?? null,
        methods: (pluginId) => ({
          'model.read': () => o.model.read(),
          'model.apply': (params) => o.model.apply(pluginId, params.label || 'webview', params.commands),
          'jobs.list': () => this.jobs.list(pluginId),
          'jobs.cancel': (params) => {
            const id = params && typeof params === 'object' && !Array.isArray(params) && typeof (params as { id?: unknown }).id === 'string'
              ? (params as { id: string }).id
              : '';
            // Só cancela job do PRÓPRIO suplemento: o painel de um plugin não derruba tarefas de outro.
            return id && this.jobs.list(pluginId).some((j) => j.id === id) ? this.jobs.cancel(id) : false;
          },
          'plugin.call': (params) => this.loader.call(pluginId, params.handler, params.args ?? []),
        }),
        isGranted: (pluginId, capability) => o.registry.isGranted(pluginId, capability as CapabilityV2),
        log: (pluginId, level, text) => this.log.append(pluginId, level, text),
      });
    } catch {
      /* provedor de webview é opcional; nunca derruba o runtime */
    }
  }

  /** Ganchos de `ctx.jobs` para o ScriptHost do plugin: cria/atualiza/conclui no JobManager. */
  private jobHooks(pluginId: string): ScriptJobHooks {
    return {
      start: (name, timeoutMs, started) => {
        try {
          const r = this.jobs.create(pluginId, name, {
            ...(timeoutMs !== undefined ? { timeoutMs } : {}),
            onStarted: (jobId) => started(jobId),
          });
          return r.ok ? { ok: true } : { ok: false, error: r.error };
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
      },
      progress: (jobId, progress) => {
        this.jobs.updateProgress(jobId, progress);
      },
      finish: (jobId, ok, value, error) => {
        this.jobs.finish(jobId, ok, ok ? value : error ?? 'falha');
      },
    };
  }

  // ---- estado observável (useSyncExternalStore da tela) ----

  subscribe = (cb: () => void): (() => void) => {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  };

  /** Foto estável: só muda de referência quando `refresh` roda. */
  snapshot = (): readonly SupplementRow[] => this.rows;

  private emit(): void {
    for (const cb of [...this.subs]) {
      try {
        cb();
      } catch {
        /* um assinante com defeito não derruba os demais */
      }
    }
  }

  /** Relê o armazenamento e republica a lista. Nunca lança. */
  async refresh(): Promise<void> {
    try {
      const all = await this.o.store.list();
      this.rows = all
        .filter((p) => typeof p?.manifest?.id === 'string')
        .map((p): SupplementRow => {
          const m = p.manifest;
          const desc = typeof m.raw.description === 'string' ? m.raw.description.slice(0, 400) : undefined;
          const detail = this.details.get(m.id);
          const author = typeof m.raw.author === 'string' ? m.raw.author.slice(0, 120) : undefined;
          return {
            dataSchema: typeof m.raw.dataSchema === 'number' ? m.raw.dataSchema : 1, installedAt: p.installedAt, ...(author ? { author } : {}),
            id: m.id, name: m.name, version: m.version, runtime: m.runtime, requested: [...m.capabilities], grants: [...p.grants],
            enabled: p.enabled, source: p.source, state: this.loader.state(m.id) ?? (p.enabled ? 'installed' : 'disabled'),
            ...(desc ? { description: desc } : {}), ...(detail ? { detail } : {}),
            ...(this.blocked.has(m.id) ? { blockedReason: this.blocked.get(m.id)! } : {}),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (e) {
      this.log.append('hestia', 'error', `não foi possível listar suplementos: ${e instanceof Error ? e.message : String(e)}`);
    }
    this.emit();
  }

  private onState(id: string, state: SupState, detail?: string): void {
    if (detail) this.details.set(id, detail);
    else this.details.delete(id);
    if (state === 'failed') this.o.notify?.({ kind: 'failed', pluginName: this.infos.get(id)?.name ?? id });
    void this.refresh();
  }

  // ---- bloqueio ativo do catálogo (S14) ----

  /** Releitura do índice com guarda de tempo: nunca lança e devolve `null` sem rede. */
  private async catalogIndexForBlock(): Promise<CatalogIndex | null> {
    const provider = this.o.catalogBlockProvider;
    if (!provider) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 3500);
      });
      const index = await Promise.race([
        Promise.resolve().then(provider).catch(() => null),
        timeout,
      ]);
      return index;
    } catch {
      return null;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /** Confere o bloqueio ao ativar: se bloqueado, desativa/guarda desativado, avisa no log e devolve o motivo. */
  private async guardActivation(id: string, version: string): Promise<string | null> {
    const index = await this.catalogIndexForBlock();
    const reason = index ? blockReason(index, id, version) : null;
    if (reason === null) {
      this.blocked.delete(id);
      return null;
    }
    this.blocked.set(id, reason);
    try {
      const pkg = await this.o.store.get(id);
      if (pkg?.enabled) await this.o.store.put(id, { ...pkg, enabled: false });
    } catch {
      /* armazenamento indisponível: segue desativando em memória */
    }
    const st = this.loader.state(id);
    if (st === 'active' || st === 'needs-grant') await this.loader.deactivate(id);
    this.log.append(id, 'warn', `bloqueado no catálogo: ${reason}; ativação recusada`);
    await this.refresh();
    return reason;
  }

  /** No início do app, relê o índice (curto) e desativa os bloqueados antes de carregar os Workers. */
  private async applyCatalogBlocksAtBoot(): Promise<void> {
    const index = await this.catalogIndexForBlock();
    if (!index) return; // sem rede: nada muda
    let all: Awaited<ReturnType<PackageStore['list']>> = [];
    try {
      all = await this.o.store.list();
    } catch {
      return;
    }
    for (const pkg of all) {
      const id = pkg?.manifest?.id;
      if (typeof id !== 'string') continue;
      const reason = blockReason(index, id, pkg.manifest.version);
      if (reason === null) {
        this.blocked.delete(id);
        continue;
      }
      this.blocked.set(id, reason);
      if (pkg.enabled) {
        try {
          await this.o.store.put(id, { ...pkg, enabled: false });
        } catch {
          /* armazenamento indisponível: o loadAll confere de novo? mantém estado em memória */
        }
      }
      this.log.append(id, 'warn', `bloqueado no catálogo: ${reason}; plugin desativado ao iniciar`);
    }
  }

  // ---- ciclo de vida ----

  /** Abertura do app: aplica bloqueios do catálogo e carrega os habilitados DEPOIS da primeira pintura. */
  async boot(): Promise<void> {
    if (this.o.catalogBlockProvider) await this.applyCatalogBlocksAtBoot();
    await this.loader.loadAll();
    await this.refresh();
  }

  /** Instala (valida e guarda). NÃO ativa, NÃO concede e NÃO executa nada. `expectId` recusa pacote de outro suplemento. */
  async install(src: InstallSource, expectId?: string): Promise<InstallResult> {
    const r = src.kind === 'package' ? await this.installer.installBytes(src.bytes, expectId) : await this.installer.installFolder(src.files, expectId);
    if (r.ok) this.log.append(r.id, 'info', 'instalado (aguardando revisão de permissões)');
    await this.refresh();
    return r;
  }

  /**
   * Decisão do usuário na tela de revisão: grava as permissões marcadas e ativa. Recusa o que ele não pediu e a
   * concessão sem as permissões exigidas (spec 08 §3 regra 2). Nunca lança.
   */
  async approve(id: string, grants: readonly string[]): Promise<ApproveResult> {
    try {
      const pkg = await this.o.store.get(id);
      if (!pkg) return { ok: false, code: 'unknown' };
      const set = new Set(grants);
      const bad = checkGrants(pkg.manifest.capabilities, set);
      if (bad) return bad;
      const bloqueio = await this.guardActivation(id, pkg.manifest.version);
      if (bloqueio !== null) return { ok: false, code: 'blocked', detail: bloqueio };
      await this.loader.setGrants(id, [...set]);
      const state = this.loader.state(id) === 'active' ? 'active' : await this.loader.activate(id);
      await this.refresh();
      return state === 'failed' ? { ok: false, code: 'activation_failed', detail: this.details.get(id) } : { ok: true, state };
    } catch (e) {
      return { ok: false, code: 'activation_failed', detail: e instanceof Error ? e.message : String(e) };
    }
  }

  /**
   * Fase J: concede ou revoga permissões DEPOIS da instalação (substitui o conjunto). Mesmas regras de `approve`, mas
   * não ativa um suplemento desativado; um suplemento ativo reinicia com o novo conjunto (spec 08 §3 regra 3).
   */
  async setGrants(id: string, grants: readonly string[]): Promise<ApproveResult> {
    try {
      const pkg = await this.o.store.get(id);
      if (!pkg) return { ok: false, code: 'unknown' };
      const set = new Set(grants);
      const bad = checkGrants(pkg.manifest.capabilities, set);
      if (bad) return bad;
      const ativavel = pkg.enabled || this.loader.state(id) === 'active' || this.loader.state(id) === 'needs-grant';
      if (ativavel) {
        const bloqueio = await this.guardActivation(id, pkg.manifest.version);
        if (bloqueio !== null) return { ok: false, code: 'blocked', detail: bloqueio };
      }
      const state = await this.loader.setGrants(id, [...set]);
      await this.refresh();
      this.log.append(id, 'info', `permissões atualizadas: ${[...set].join(', ') || 'nenhuma'}`);
      return state === 'failed' ? { ok: false, code: 'activation_failed', detail: this.details.get(id) } : { ok: true, state: state ?? 'disabled' };
    } catch (e) {
      return { ok: false, code: 'activation_failed', detail: e instanceof Error ? e.message : String(e) };
    }
  }

  /**
   * Fase J: instala uma nova versão DO MESMO suplemento (recusa pacote de outro `id`). Concessões já dadas continuam;
   * só as permissões novas aguardam decisão (`needsGrant`). Se o suplemento estava habilitado, reinicia com o código novo.
   */
  async update(id: string, src: InstallSource): Promise<InstallResult> {
    const was = (await this.o.store.get(id))?.enabled ?? false;
    const r = src.kind === 'package' ? await this.installer.installBytes(src.bytes, id) : await this.installer.installFolder(src.files, id);
    if (r.ok) {
      const atualizado = await this.o.store.get(id);
      this.log.append(id, 'info', `atualizado de ${r.previousVersion ?? '?'} para ${atualizado?.manifest.version ?? '?'}`);
      if (was) {
        const bloqueio = atualizado ? await this.guardActivation(id, atualizado.manifest.version) : null;
        if (bloqueio === null) await this.loader.activate(id);
      }
    }
    await this.refresh();
    return r;
  }

  /** Fase J: espaço de dados do suplemento no projeto (somente leitura: tamanho, chaves e prévia). */
  dataSpace(id: string): DataSpaceInfo {
    return dataSpaceInfo(this.o.data, id);
  }

  /** Conteúdo (famílias e materiais) que os suplementos ativos oferecem (fase G); só é carregado por ação do usuário. */
  contentOffers(): Promise<ContentOffer[]> {
    return contentOffers(this.o.store);
  }

  /** Porta de escrita do modelo (a mesma das ações de suplemento), para carregar e remover conteúdo. */
  get modelPort(): ModelPort {
    return this.o.model;
  }

  async setEnabled(id: string, on: boolean): Promise<void> {
    if (on) {
      const pkg = await this.o.store.get(id);
      const bloqueio = pkg ? await this.guardActivation(id, pkg.manifest.version) : null;
      if (bloqueio === null) await this.loader.activate(id);
    } else {
      await this.loader.deactivate(id);
    }
    await this.refresh();
  }

  async uninstall(id: string): Promise<void> {
    await this.loader.uninstall(id);
    this.details.delete(id);
    this.blocked.delete(id);
    await this.refresh();
  }

  // ---- ações (botões, comandos e botões de diálogo) ----

  /** Chama o handler do script. Nunca lança: falha vira aviso e log, e o app segue. */
  async runHandler(pluginId: string, handler: string, values?: Record<string, unknown>): Promise<{ ok: true; value: unknown } | { ok: false; code: string; message: string }> {
    const name = this.infos.get(pluginId)?.name ?? pluginId;
    const startedAt = Date.now();
    try {
      const value = await this.loader.call(pluginId, handler, values ? [values] : []);
      // Proposta de lote (suplemento de IA): vira prévia confirmável; nada é aplicado sem o clique do usuário.
      if (this.batch?.offer(pluginId, name, value)) return { ok: true, value };
      const res = formatHandlerResult(value);
      if (res) this.o.showResult?.({ pluginId, pluginName: name, startedAt, ...res });
      return { ok: true, value };
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'error';
      const message = e instanceof Error ? e.message : String(e);
      this.log.append(pluginId, 'error', `ação "${handler}" falhou: ${message}`);
      this.o.notify?.({ kind: 'handler-error', pluginName: name, ...(message ? { detail: message } : {}) });
      void this.refresh();
      return { ok: false, code, message };
    }
  }

  /** Ferramenta interativa (fase H): ativa `PluginTool` no editor; os eventos vão ao handler `onCommit`. Nunca lança. */
  private async openTool(pluginId: string, toolId: string, values?: Record<string, unknown>): Promise<void> {
    const tools = this.o.tools;
    const name = this.infos.get(pluginId)?.name ?? pluginId;
    try {
      const pkg = await this.o.store.get(pluginId);
      const r = tools && openPluginTool({
        registry: this.o.registry, call: (id, h, a) => this.loader.call(id, h, a), model: this.o.model, pluginName: (id) => this.infos.get(id)?.name ?? id,
        log: this.log, ...tools,
        onFailure: () => { this.o.notify?.({ kind: 'handler-error', pluginName: name }); void this.refresh(); },
      }, pluginId, toolId, values, resolveLimits(pkg?.manifest.limits as Partial<ScriptLimits> | undefined).maxCommandsPerAction);
      if (!r?.ok) this.o.notify?.({ kind: 'unsupported', pluginName: name });
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      this.log.append(pluginId, 'error', `ferramenta "${toolId}" não abriu: ${detail}`);
      this.o.notify?.({ kind: 'handler-error', pluginName: name, ...(detail ? { detail } : {}) });
    }
  }

  /** Executor registrado em `setPluginActionExecutor`: só `handler` roda aqui; as demais ações são das fases E a H. */
  readonly executor: PluginActionExecutor = ({ pluginId, action, values }) => {
    if (action.type === 'exporter' || action.type === 'importer') {
      const p = this.io.run(pluginId, action, this.o.pickFile);
      this.pending.add(p);
      void p.finally(() => this.pending.delete(p));
      return;
    }
    if (action.type === 'tool' && this.o.tools) {
      const p = this.openTool(pluginId, action.ref, values);
      this.pending.add(p);
      void p.finally(() => this.pending.delete(p));
      return;
    }
    if (action.type === 'check' && this.o.runCheck) {
      this.o.runCheck(pluginId, action.ref);
      return;
    }
    if (action.type !== 'handler') {
      this.o.notify?.({ kind: 'unsupported', pluginName: this.infos.get(pluginId)?.name ?? pluginId });
      return;
    }
    const p = this.runHandler(pluginId, action.ref, values);
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  };

  /** Liga o executor ao registro do app. Devolve a função que desfaz (e restaura o executor anterior). */
  attachExecutor(): () => void {
    const antes = setPluginActionExecutor(this.executor);
    return () => void setPluginActionExecutor(antes);
  }

  /** Espera as ações em andamento terminarem (testes e encerramento). */
  async settled(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled([...this.pending]);
  }
}
