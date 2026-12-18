/**
 * Ponte host da sobreposição efêmera de resultado por plugin (`view.overlay` + `model.read`, docs/plugins/11).
 *
 * Estado por plugin em memória, fora do projeto/documento: `set` valida e guarda uma cópia defensiva, `clear`
 * tira só a do plugin, `clearPlugin` limpa tudo do plugin (desativar/instalar/falha) e `subscribe` avisa o render/UI.
 * Nada aqui executa código de plugin nem toca no modelo; `overlayStore` é o registro global que o `ViewportCanvas`
 * consulta e o `combinedOverlays` junta todas as camadas/legendas para o render.
 */
import {
  OVERLAY_LIMITS,
  normalizePluginOverlay,
  type NormalizedOverlay,
  type OverlayEntry,
  type OverlayLegend,
  type OverlayLayer,
  type OverlayPort,
  type PluginOverlay,
} from '@hestia/plugin-api/src/overlay.ts';

/** Máximo de plugins com sobreposição simultânea (alinhado ao contrato `OVERLAY_LIMITS.maxPlugins`). */
export const MAX_OVERLAY_PLUGINS = OVERLAY_LIMITS.maxPlugins;

interface Stored {
  overlay: NormalizedOverlay;
  rev: number;
}

function validPluginId(pluginId: unknown): string {
  if (typeof pluginId !== 'string') throw new Error('id do plugin inválido para sobreposição.');
  const id = pluginId.trim();
  if (id.length === 0 || id.length > OVERLAY_LIMITS.maxIdChars) throw new Error('id do plugin inválido para sobreposição.');
  return id;
}

/** Cópia profunda defensiva de um valor já normalizado (sem referências compartilhadas com o chamador). */
function cloneOverlay(overlay: NormalizedOverlay): NormalizedOverlay {
  return structuredClone(overlay);
}

export class OverlayStore implements OverlayPort {
  private readonly plugins = new Map<string, Stored>();
  private revision = 0;
  private currentEntries: readonly OverlayEntry[] = Object.freeze([]);
  private readonly listeners = new Set<() => void>();
  private readonly maxPlugins: number;

  constructor(opcoes: { maxPlugins?: number } = {}) {
    const max = opcoes.maxPlugins;
    this.maxPlugins =
      typeof max === 'number' && Number.isFinite(max) && max >= 1
        ? Math.min(Math.floor(max), MAX_OVERLAY_PLUGINS)
        : MAX_OVERLAY_PLUGINS;
  }

  /** Substitui a sobreposição do plugin. Lança `OverlayValidationError` sem alterar o estado atual. */
  set(pluginId: string, overlay: PluginOverlay): number {
    const id = validPluginId(pluginId);
    const existing = this.plugins.get(id);
    if (!existing && this.plugins.size >= this.maxPlugins) {
      throw new Error(`passa do limite de ${this.maxPlugins} plugins com sobreposição.`);
    }
    // Normaliza primeiro (valida estrito) e clona de novo: o objeto guardado não compartilha nada com o chamador.
    const normalized = normalizePluginOverlay(overlay);
    const stored = cloneOverlay(normalized);
    this.revision += 1;
    this.plugins.set(id, { overlay: stored, rev: this.revision });
    this.rebuild();
    this.notify();
    return this.revision;
  }

  /** Remove a sobreposição do plugin (idempotente; só incrementa a revisão quando havia algo). */
  clear(pluginId: string): void {
    if (typeof pluginId !== 'string') return;
    if (!this.plugins.delete(pluginId)) return;
    this.revision += 1;
    this.rebuild();
    this.notify();
  }

  /** Remove tudo do plugin (mesmo efeito de `clear`, para o gancho de desativação/falha). */
  clearPlugin(pluginId: string): void {
    this.clear(pluginId);
  }

  /** Cópia defensiva da sobreposição do plugin, ou `null`. */
  get(pluginId: string): NormalizedOverlay | null {
    if (typeof pluginId !== 'string') return null;
    const s = this.plugins.get(pluginId);
    return s ? cloneOverlay(s.overlay) : null;
  }

  /** Lista estável (mesma referência até a próxima mudança) das sobreposições ativas. */
  entries(): readonly OverlayEntry[] {
    return this.currentEntries;
  }

  version(): number {
    return this.revision;
  }

  subscribe(cb: () => void): () => void {
    if (typeof cb !== 'function') return () => undefined;
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Quantidade de plugins com sobreposição (diagnóstico/teste). */
  get size(): number {
    return this.plugins.size;
  }

  /** Limpa tudo (fechar projeto, testes). */
  clearAll(): void {
    if (this.plugins.size === 0) return;
    this.plugins.clear();
    this.revision += 1;
    this.rebuild();
    this.notify();
  }

  private rebuild(): void {
    const out: OverlayEntry[] = [];
    for (const [pluginId, s] of this.plugins) {
      out.push(
        Object.freeze({
          pluginId,
          rev: s.rev,
          overlay: cloneOverlay(s.overlay),
        }),
      );
    }
    out.sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0));
    this.currentEntries = Object.freeze(out);
  }

  private notify(): void {
    for (const cb of [...this.listeners]) {
      try {
        cb();
      } catch {
        /* um assinante com defeito não derruba os demais */
      }
    }
  }
}

/** Registro global consultado pelo render (`ViewportCanvas`/`ModelScene`) e pela legenda. */
export const overlayStore = new OverlayStore();

/** Entradas prontas para `ModelScene.setPluginOverlays(...)` (mesmo snapshot estável do store). */
export function overlayEntriesForRender(store: OverlayStore = overlayStore): readonly OverlayEntry[] {
  return store.entries();
}

export interface CombinedOverlays {
  /** Todas as camadas, na ordem dos plugins (id crescente) e das camadas de cada plugin. */
  layers: OverlayLayer[];
  /** Legenda única quando só há uma; com várias, itens concatenados e título omitido. */
  legend?: OverlayLegend;
  /** Legendas originais por plugin (para a UI escolher/compor). */
  legends: Array<{ pluginId: string; legend: OverlayLegend }>;
  pluginIds: string[];
}

/**
 * Combina as sobreposições de todos os plugins: camadas concatenadas e legenda única (um legend com título;
 * vários = itens em sequência e sem título para não atribuir a um plugin só). Devolve cópia defensiva.
 */
export function combinedOverlays(store: OverlayStore = overlayStore): CombinedOverlays {
  const entries = store.entries();
  const layers: OverlayLayer[] = [];
  const legends: Array<{ pluginId: string; legend: OverlayLegend }> = [];
  const pluginIds: string[] = [];
  for (const e of entries) {
    pluginIds.push(e.pluginId);
    for (const l of e.overlay.layers) layers.push(structuredClone(l));
    if (e.overlay.legend) legends.push({ pluginId: e.pluginId, legend: structuredClone(e.overlay.legend) });
  }
  let legend: OverlayLegend | undefined;
  if (legends.length === 1) {
    legend = structuredClone(legends[0]!.legend);
  } else if (legends.length > 1) {
    const items = legends.flatMap((l) => l.legend.items.map((it) => ({ ...it })));
    legend = { items };
  }
  return {
    layers,
    ...(legend ? { legend } : {}),
    legends,
    pluginIds,
  };
}
