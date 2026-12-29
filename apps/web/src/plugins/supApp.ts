/**
 * Ligação do núcleo de suplementos (`supRuntime.ts`) ao app real: registro global, portas do editor, IndexedDB,
 * Worker embutido e avisos na barra de estado. `startSupplements` roda DEPOIS da primeira pintura e nunca lança.
 */
import type { WorkerLike } from '@hestia/plugin-api';
import { pluginRegistry } from './registry.ts';
import { appDataPort, appIdIssuer, appModelPort, setPluginInfoResolver } from './appModelPort.ts';
import { appActionDeps, registerActions } from './appActionPorts.ts';
import { hostPorts } from './appPorts.ts';
import { bytesDaTextura } from './sceneTexturas.ts';
import { pluginLog } from './pluginLog.ts';
import { catalogClient, type CatalogClient, type CatalogIndex } from './catalog.ts';
import { mostrarErroSuplemento } from './supErrors.ts';
import { rememberSaved, setPluginIoProgress, setPluginResult, withSaved } from './pluginResult.ts';
import { createAppPackageStore } from './supStore.ts';
import { SupplementRuntime, type SupNotice } from './supRuntime.ts';
import { useUi } from '../editor/state.ts';
import { entregarArquivo } from '../editor/entregarArquivo.ts';
import { pickFileForImport } from './ioPick.ts';
import { FsBridge, createAppFsBackend, saveWholeFile } from './fsBridge.ts';
import { overlayStore } from './overlayBridge.ts';
import { createGeometryService } from './geometryService.ts';
import type { IoOutcome } from './ioBridge.ts';
import type { BatchOutcome } from './batchPreview.ts';
import { runPluginCheckAction } from './pluginChecks.ts';
import { setCheckHandlerRunner } from './pluginChecksRun.ts';
import { editor } from '../editor/controller.ts';
import { t as translate, useI18n } from '../editor/i18n.ts';
import { txt } from '../ui/ribbon/model.ts';
// O Worker de script vai embutido no arquivo único do app (sem rede, sem DOM; ver `workerRuntime.ts`).
import ScriptWorker from '@hestia/plugin-api/src/scriptWorker.ts?worker&inline';

const AVISO: Record<SupNotice['kind'], 'sup_status_handler_error' | 'sup_status_failed' | 'sup_status_action_unsupported'> = {
  'handler-error': 'sup_status_handler_error',
  failed: 'sup_status_failed',
  unsupported: 'sup_status_action_unsupported',
};

/** Resultado de importar/exportar na barra de estado (frases em `supio_*`). Importação preparada abre o menu Arquivo para a prévia. */
function ioStatus(o: IoOutcome): void {
  const name = o.pluginName;
  switch (o.kind) {
    case 'exported': {
      const lang = useI18n.getState().lang;
      const args = { file: o.fileName };
      setPluginResult({
        pluginId: '', pluginName: name,
        title: translate(lang, 'supio_export_done'),
        message: translate(lang, o.file.downloaded ? 'supio_export_downloaded' : 'supio_export_saved', args),
        saved: o.file,
      });
      useUi.setState({ dialog: 'pluginResult', dialogArg: null, status: { key: o.file.downloaded ? 'supio_export_downloaded' : 'supio_export_saved', args } });
      return;
    }
    case 'prepared': useUi.setState({ fileMenu: true, status: { key: 'supio_status_prepared', args: { name, n: o.created } } }); return;
    case 'imported': useUi.setState({ status: { key: 'supio_status_imported', args: { name, n: o.created } } }); return;
    case 'cancelled': useUi.setState({ status: { key: o.operation === 'export' ? 'supio_export_cancelled' : 'supio_status_cancelled', args: { name } } }); return;
    case 'error':
      useUi.setState({ status: { key: 'supio_status_error', args: { name, detail: o.detail } } });
      mostrarErroSuplemento(name, o.detail);
      return;
  }
}

/** Prévia confirmável (fase I) na barra de estado; a proposta abre o diálogo de prévia. */
function batchStatus(o: BatchOutcome): void {
  const name = o.pluginName;
  switch (o.kind) {
    case 'proposed': useUi.setState({ dialog: 'pluginBatchPreview', dialogArg: null, status: { key: 'supbp_status_proposed', args: { name, commands: o.commands } } }); return;
    case 'applied': useUi.setState({ status: { key: 'supbp_status_applied', args: { name } } }); return;
    case 'cancelled': useUi.setState({ status: { key: 'supbp_status_cancelled', args: { name } } }); return;
    case 'undone': useUi.setState({ status: { key: 'supbp_status_undone', args: { name } } }); return;
    case 'error': useUi.setState({ dialog: null, status: { key: 'supbp_status_error', args: { name, detail: o.detail } } }); return;
  }
}

/**
 * Provedor de bloqueio do catálogo para início/ativação: consulta apenas o índice já aberto na aba Catálogo, sem
 * buscar a rede. A leitura do índice acontece só ao abrir a aba (ou em "Tentar novamente"/"Atualizar").
 */
export function cachedCatalogBlockProvider(client: Pick<CatalogClient, 'indexCache'>): () => Promise<CatalogIndex | null> {
  return () => Promise.resolve(client.indexCache);
}

/** Gravação mediada pelo usuário: a mesma para `ctx.fs` e para os exportadores do menu Arquivo. */
const gravacao = createAppFsBackend({
  deliver: async (file) => {
    const entrega = await entregarArquivo({ nome: file.name, conteudo: file.bytes });
    if (entrega === 'falhou') throw new Error('falha ao entregar o arquivo');
    return entrega;
  },
});

let runtime: SupplementRuntime | null = null;

/** Núcleo único do app (criado na primeira vez que a abertura do app ou a tela de suplementos o pedir). */
export function supplementRuntime(): SupplementRuntime {
  runtime ??= new SupplementRuntime({
    store: createAppPackageStore((reason) => pluginLog.append('hestia', 'warn', reason)),
    // `Worker` real cumpre `WorkerLike` em tempo de execução; só os tipos de evento do DOM são mais largos.
    createWorker: () => new ScriptWorker() as unknown as WorkerLike,
    registry: pluginRegistry,
    model: appModelPort,
    data: appDataPort,
    // Plataforma (docs/plugins/11): eventos/updaters do modelo (store com subscribeChanges e o mesmo emissor de ids).
    eventStore: editor.store,
    modelIssuer: appIdIssuer,
    // Plataforma: sobreposição efêmera de resultado (`ctx.overlay`, view.overlay) consumida pelo viewport.
    overlays: overlayStore,
    // S14: bloqueio do catálogo na ativação e no início do app usa só o índice já aberto na aba Catálogo; nunca busca
    // a rede fora da aba (abrir a aba, "Tentar novamente" ou "Atualizar").
    catalogBlockProvider: cachedCatalogBlockProvider(catalogClient),
    // Plataforma (docs/plugins/11): cena tesselada sob demanda (`ctx.scene` e input `scene` do exportador).
    scene: {
      read: () => ({ projectId: hostPorts.scene.projectId(), ...hostPorts.scene.read() }),
      texture: async (id) => {
        const chave = typeof id === 'string' ? id : '';
        if (!chave) return null;
        const cena = hostPorts.scene.read();
        const texture = cena.textures.find((t) => t.id === chave);
        if (!texture) return null;
        // Hoje o catálogo entrega `uri` https do bucket; bytes baixados pelo app, com teto e timeout.
        return bytesDaTextura(texture);
      },
    },
    actionDeps: appActionDeps,
    registerActions,
    // Plataforma (docs/plugins/11): `ctx.geometry` (`geometry.query`/`geometry.kernel`). Lê a cena tesselada sob
    // demanda e o projeto atual (faces paramétricas); o kernel 2D é o de `@hestia/geom`.
    geometry: createGeometryService({
      getScene: () => hostPorts.scene.read(),
      getProject: () => editor.project,
    }),
    log: pluginLog,
    setInfoResolver: setPluginInfoResolver,
    // Fora do caminho crítico: espera a primeira pintura e um intervalo ocioso (no máximo 2000 ms).
    defer: (fn) => {
      const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) ric(fn, { timeout: 2000 });
      else setTimeout(fn, 200);
    },
    showResult: (r) => {
      setPluginResult(withSaved(r));
      useUi.setState({ dialog: 'pluginResult', dialogArg: null });
    },
    deliver: (fileName, bytes, mime, pluginName) => saveWholeFile(gravacao, fileName, bytes, mime, pluginName),
    pickFile: pickFileForImport,
    // Plataforma (docs/plugins/11): `ctx.fs` (`io.file`). Navegador usa File System Access ou download (fallback em
    // memória); desktop usa os comandos Rust `fs_salvar_*` (`.part` + rename atômico).
    fs: new FsBridge({
      backend: gravacao,
      onSaved: rememberSaved,
      // O diálogo nativo de salvar mostra o nome do suplemento instalado (nunca um texto vindo do script).
      pluginName: (id) => runtime?.snapshot().find((r) => r.id === id)?.name,
    }),
    onIo: ioStatus,
    onIoProgress: setPluginIoProgress,
    batch: { version: () => editor.store.version, undo: () => editor.store.undo(), onOutcome: batchStatus },
    runCheck: runPluginCheckAction,
    // Ferramentas interativas (fase H): o editor ativa `PluginTool`; textos no idioma da interface.
    tools: {
      start: (spec, bridge) => void editor.startPluginTool(spec, bridge),
      text: (t) => txt(t, useI18n.getState().lang),
      message: (key, args) => translate(useI18n.getState().lang, key, args),
    },
    notify: (n) => {
      useUi.setState({ status: { key: AVISO[n.kind], args: { name: n.pluginName ?? '' } } });
      if (n.kind === 'handler-error' && n.detail) mostrarErroSuplemento(n.pluginName ?? '', n.detail);
    },
  });
  return runtime;
}

let started = false;

/** Abertura do app: liga o executor de ações e carrega os suplementos habilitados (cada um com try/catch). */
export function startSupplements(): void {
  if (started) return;
  started = true;
  try {
    const rt = supplementRuntime();
    rt.attachExecutor();
    setCheckHandlerRunner((id, handler) => rt.loader.call(id, handler, []));
    void rt.boot().catch((e) => pluginLog.append('hestia', 'error', `carga dos suplementos falhou: ${e instanceof Error ? e.message : String(e)}`));
  } catch (e) {
    pluginLog.append('hestia', 'error', `suplementos indisponíveis: ${e instanceof Error ? e.message : String(e)}`);
  }
}
