/**
 * Estado e ponte desktop dos **Componentes opcionais** (`G-ia-denoise`: Intel OIDN).
 *
 * Em ambiente web (sem Tauri) devolve `supported: false` sem lançar erro; no desktop invoca
 * `oidn_component_*` e acompanha o progresso via polling leve durante o download.
 */

import { create } from 'zustand';
import { fmtNum, type Lang } from './i18n.ts';

export type OidnComponentPhase =
  | 'not_installed'
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'installed'
  | 'error';

export interface OidnComponentStatus {
  supported: boolean;
  installed: boolean;
  busy: boolean;
  version: string | null;
  sizeEstimateMb: number;
  phase: OidnComponentPhase;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  libDir: string | null;
  licensePresent: boolean;
  error: string | null;
}

export interface OptionalComponentsState {
  oidn: OidnComponentStatus;
  refresh: () => Promise<OidnComponentStatus>;
  installOidn: (source?: 'hestia' | 'intel', customUrl?: string) => Promise<void>;
  cancelOidn: () => Promise<void>;
  removeOidn: () => Promise<void>;
}

type Invoke = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export const DEFAULT_OIDN_STATUS: OidnComponentStatus = {
  supported: false,
  installed: false,
  busy: false,
  version: null,
  sizeEstimateMb: 120,
  phase: 'not_installed',
  downloadedBytes: 0,
  totalBytes: null,
  percent: 0,
  libDir: null,
  licensePresent: false,
  error: null,
};

function tauriInvoke(): Invoke | null {
  const w = globalThis as {
    __TAURI__?: { core?: { invoke?: Invoke } };
    __TAURI_INTERNALS__?: { invoke?: Invoke };
  };
  return w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke ?? null;
}

export function isTauriAvailable(): boolean {
  return tauriInvoke() !== null;
}

/** Normaliza payload devolvido por `oidn_component_status`. */
export function normalizeOidnStatus(raw: Partial<OidnComponentStatus> | null | undefined): OidnComponentStatus {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_OIDN_STATUS };
  return {
    supported: Boolean(raw.supported),
    installed: Boolean(raw.installed),
    busy: Boolean(raw.busy),
    version: typeof raw.version === 'string' ? raw.version : null,
    sizeEstimateMb: typeof raw.sizeEstimateMb === 'number' && Number.isFinite(raw.sizeEstimateMb) ? raw.sizeEstimateMb : 120,
    phase: (raw.phase as OidnComponentPhase | undefined) ?? (raw.installed ? 'installed' : 'not_installed'),
    downloadedBytes: typeof raw.downloadedBytes === 'number' && Number.isFinite(raw.downloadedBytes) ? raw.downloadedBytes : 0,
    totalBytes: typeof raw.totalBytes === 'number' && Number.isFinite(raw.totalBytes) ? raw.totalBytes : null,
    percent: typeof raw.percent === 'number' && Number.isFinite(raw.percent) ? raw.percent : 0,
    libDir: typeof raw.libDir === 'string' ? raw.libDir : null,
    licensePresent: Boolean(raw.licensePresent),
    error: typeof raw.error === 'string' ? raw.error : null,
  };
}

/** Formata bytes baixados em MB no idioma ativo. */
export function formatComponentMb(bytes: number, lang: Lang): string {
  const mb = Math.max(0, bytes) / (1024 * 1024);
  return `${fmtNum(mb, 1, lang)} MB`;
}

export const useOptionalComponents = create<OptionalComponentsState>((set, get) => ({
  oidn: { ...DEFAULT_OIDN_STATUS },

  async refresh(): Promise<OidnComponentStatus> {
    const invoke = tauriInvoke();
    if (!invoke) {
      const next = { ...DEFAULT_OIDN_STATUS, supported: false };
      set({ oidn: next });
      return next;
    }
    try {
      const raw = await invoke<Partial<OidnComponentStatus>>('oidn_component_status');
      const next = normalizeOidnStatus({ ...raw, supported: true });
      set({ oidn: next });
      return next;
    } catch (err) {
      const next: OidnComponentStatus = {
        ...get().oidn,
        supported: true,
        busy: false,
        phase: 'error',
        error: err instanceof Error ? err.message : String(err),
      };
      set({ oidn: next });
      return next;
    }
  },

  async installOidn(source = 'hestia', customUrl?: string): Promise<void> {
    const invoke = tauriInvoke();
    if (!invoke) return;
    set((s) => ({
      oidn: {
        ...s.oidn,
        supported: true,
        busy: true,
        phase: 'downloading',
        downloadedBytes: 0,
        percent: 0,
        error: null,
      },
    }));
    const timer = setInterval(() => {
      void invoke<Partial<OidnComponentStatus>>('oidn_component_status')
        .then((raw) => set({ oidn: normalizeOidnStatus({ ...raw, supported: true }) }))
        .catch(() => undefined);
    }, 250);
    try {
      const raw = await invoke<Partial<OidnComponentStatus>>('oidn_component_install', {
        source,
        customUrl: customUrl ?? null,
      });
      set({ oidn: normalizeOidnStatus({ ...raw, supported: true }) });
    } catch (err) {
      set((s) => ({
        oidn: {
          ...s.oidn,
          supported: true,
          busy: false,
          phase: 'error',
          error: err instanceof Error ? err.message : String(err),
        },
      }));
    } finally {
      clearInterval(timer);
    }
  },

  async cancelOidn(): Promise<void> {
    const invoke = tauriInvoke();
    if (!invoke) return;
    await invoke('oidn_component_cancel').catch(() => undefined);
  },

  async removeOidn(): Promise<void> {
    const invoke = tauriInvoke();
    if (!invoke) return;
    try {
      const raw = await invoke<Partial<OidnComponentStatus>>('oidn_component_remove');
      set({ oidn: normalizeOidnStatus({ ...raw, supported: true }) });
    } catch (err) {
      set((s) => ({
        oidn: {
          ...s.oidn,
          busy: false,
          phase: 'error',
          error: err instanceof Error ? err.message : String(err),
        },
      }));
    }
  },
}));
