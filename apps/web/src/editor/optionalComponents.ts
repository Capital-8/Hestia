/**
 * Estado e ponte desktop dos **Componentes opcionais** (`oidn` Intel OIDN + `ffmpeg` LGPL).
 *
 * Em ambiente web (sem Tauri) devolve `supported: false` sem lançar erro; no desktop invoca
 * `optional_components_list` / `optional_component_*` (com fallback para `oidn_component_status`)
 * e acompanha o progresso via polling leve durante o download.
 */

import { create } from 'zustand';
import { fmtNum, type Lang } from './i18n.ts';

export type OptionalComponentId = 'oidn' | 'ffmpeg';

export type OidnComponentPhase =
  | 'not_installed'
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'installed'
  | 'error';

export interface OidnComponentStatus {
  id?: OptionalComponentId;
  supported: boolean;
  installed: boolean;
  busy: boolean;
  version: string | null;
  sizeEstimateMb: number;
  license?: string;
  phase: OidnComponentPhase;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  libDir: string | null;
  licensePresent: boolean;
  error: string | null;
}

export type OptionalComponentStatus = OidnComponentStatus;

export interface OptionalComponentsState {
  oidn: OidnComponentStatus;
  ffmpeg: OidnComponentStatus;
  refresh: () => Promise<OidnComponentStatus>;
  installComponent: (id: OptionalComponentId, source?: 'hestia' | 'intel' | 'alt', customUrl?: string) => Promise<void>;
  installComponentFromFile: (id: OptionalComponentId, path?: string) => Promise<void>;
  cancelComponent: (id: OptionalComponentId) => Promise<void>;
  removeComponent: (id: OptionalComponentId) => Promise<void>;
  installOidn: (source?: 'hestia' | 'intel', customUrl?: string) => Promise<void>;
  cancelOidn: () => Promise<void>;
  removeOidn: () => Promise<void>;
}

export type OptionalComponentErrorKey =
  | 'comp_err_unavailable'
  | 'comp_err_network'
  | 'comp_err_checksum'
  | 'comp_err_archive'
  | 'comp_err_cancelled'
  | 'comp_err_generic';

/** Classifica erro técnico/código do host em chave i18n amigável (nunca expõe HTTP 404/URL ao usuário). */
export function chaveErroComponenteOpcional(error: string | null | undefined): OptionalComponentErrorKey | null {
  if (!error || !error.trim()) return null;
  const low = error.trim().toLowerCase();
  if (
    low === 'err:unavailable' ||
    low.includes('http 404') ||
    low.includes('404 not found') ||
    low.includes('http 410') ||
    low.includes('http 403') ||
    low.includes('not found') ||
    low.includes('indispon')
  ) {
    return 'comp_err_unavailable';
  }
  if (low === 'err:cancelled' || low.includes('cancelad')) return 'comp_err_cancelled';
  if (low === 'err:checksum' || low.includes('sha-256') || low.includes('checksum')) return 'comp_err_checksum';
  if (
    low === 'err:network' ||
    low.includes('timeout') ||
    low.includes('connect') ||
    low.includes('conectar') ||
    low.includes('network') ||
    low.includes('http ')
  ) {
    return 'comp_err_network';
  }
  if (
    low === 'err:archive' ||
    low.includes('tar.gz') ||
    low.includes('.tar') ||
    low.includes('.tgz') ||
    low.includes('zip') ||
    low.includes('gzip') ||
    low.includes('extens')
  ) {
    return 'comp_err_archive';
  }
  return 'comp_err_generic';
}

function codigoErroSeguro(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.startsWith('err:')) return raw;
  console.warn('[optionalComponents]', raw);
  const key = chaveErroComponenteOpcional(raw);
  if (key === 'comp_err_unavailable') return 'err:unavailable';
  if (key === 'comp_err_cancelled') return 'err:cancelled';
  if (key === 'comp_err_checksum') return 'err:checksum';
  if (key === 'comp_err_archive') return 'err:archive';
  if (key === 'comp_err_network') return 'err:network';
  return 'err:install_failed';
}

type Invoke = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export const DEFAULT_OIDN_STATUS: OidnComponentStatus = {
  id: 'oidn',
  supported: false,
  installed: false,
  busy: false,
  version: null,
  sizeEstimateMb: 48,
  license: 'Apache-2.0',
  phase: 'not_installed',
  downloadedBytes: 0,
  totalBytes: null,
  percent: 0,
  libDir: null,
  licensePresent: false,
  error: null,
};

export const DEFAULT_FFMPEG_STATUS: OidnComponentStatus = {
  id: 'ffmpeg',
  supported: false,
  installed: false,
  busy: false,
  version: null,
  sizeEstimateMb: 47,
  license: 'LGPL-3.0-or-later',
  phase: 'not_installed',
  downloadedBytes: 0,
  totalBytes: null,
  percent: 0,
  libDir: null,
  licensePresent: false,
  error: null,
};

function defaultFor(id: OptionalComponentId): OidnComponentStatus {
  return id === 'ffmpeg' ? DEFAULT_FFMPEG_STATUS : DEFAULT_OIDN_STATUS;
}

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

/** Normaliza payload devolvido por `optional_component_status` / `oidn_component_status`. */
export function normalizeOidnStatus(
  raw: Partial<OidnComponentStatus> | null | undefined,
  fallbackId: OptionalComponentId = 'oidn',
): OidnComponentStatus {
  const base = defaultFor(raw?.id ?? fallbackId);
  if (!raw || typeof raw !== 'object') return { ...base };
  return {
    id: raw.id ?? base.id,
    supported: Boolean(raw.supported),
    installed: Boolean(raw.installed),
    busy: Boolean(raw.busy),
    version: typeof raw.version === 'string' ? raw.version : null,
    sizeEstimateMb:
      typeof raw.sizeEstimateMb === 'number' && Number.isFinite(raw.sizeEstimateMb)
        ? raw.sizeEstimateMb
        : base.sizeEstimateMb,
    license: typeof raw.license === 'string' ? raw.license : base.license,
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

/**
 * Pacotes macOS dos componentes (espelham `select_package` em `desktop/src-tauri/src/optional_components.rs`;
 * o teste `optionalComponents.plataforma.test.ts` confere que os SHA-256 batem com o Rust).
 * O macOS usa o universal do app: a fatia (arm64 ou x86_64) é escolhida pela arquitetura do processo.
 */
export type PlataformaMacos = 'macos-aarch64' | 'macos-x86_64';

export interface PacoteComponente {
  arquivo: string;
  sha256: string;
}

/**
 * SHA-256 do ffmpeg macOS: marcador não-hex até o primeiro build do CI (`build-componentes.yml`).
 * A verificação do Rust recusa instalar com esse valor.
 */
export const SHA256_FFMPEG_MACOS_PENDENTE_ARM64 = 'PENDENTE: preenchido após o build do CI (ffmpeg macOS arm64)';
export const SHA256_FFMPEG_MACOS_PENDENTE_X86_64 = 'PENDENTE: preenchido após o build do CI (ffmpeg macOS x86_64)';

export const PACOTES_MACOS_COMPONENTES: Record<OptionalComponentId, Partial<Record<PlataformaMacos, PacoteComponente>>> = {
  oidn: {
    'macos-aarch64': {
      arquivo: 'hestia-oidn-2.3.3-macos-arm64.tar.gz',
      sha256: 'aae10eb4cb04e16236e2f105c557948da6a22b452f0e654a3111b5a152907ad2',
    },
    'macos-x86_64': {
      arquivo: 'hestia-oidn-2.3.3-macos-x86_64.tar.gz',
      sha256: 'a1f3951ba44e43cbd9c850a4601a8483b08b5a2be2a27a27f7130f6fc89ace15',
    },
  },
  ffmpeg: {
    'macos-aarch64': {
      arquivo: 'hestia-ffmpeg-7.1-lgpl-macos-arm64.tar.gz',
      sha256: SHA256_FFMPEG_MACOS_PENDENTE_ARM64,
    },
    'macos-x86_64': {
      arquivo: 'hestia-ffmpeg-7.1-lgpl-macos-x86_64.tar.gz',
      sha256: SHA256_FFMPEG_MACOS_PENDENTE_X86_64,
    },
  },
};

/** Plataforma macOS a partir de `os`/`arch` (`std::env::consts`: "macos", "aarch64" | "x86_64"); `null` fora do macOS. */
export function plataformaMacos(os: string, arch: string): PlataformaMacos | null {
  if (os !== 'macos') return null;
  if (arch === 'aarch64' || arch === 'arm64') return 'macos-aarch64';
  if (arch === 'x86_64') return 'macos-x86_64';
  return null;
}

/** Pacote macOS do componente para a plataforma, ou `null` quando não há build para ela. */
export function pacoteMacosComponente(id: OptionalComponentId, plataforma: PlataformaMacos | null): PacoteComponente | null {
  if (!plataforma) return null;
  return PACOTES_MACOS_COMPONENTES[id][plataforma] ?? null;
}

export const useOptionalComponents = create<OptionalComponentsState>((set, get) => ({
  oidn: { ...DEFAULT_OIDN_STATUS },
  ffmpeg: { ...DEFAULT_FFMPEG_STATUS },

  async refresh(): Promise<OidnComponentStatus> {
    const invoke = tauriInvoke();
    if (!invoke) {
      const oidn = { ...DEFAULT_OIDN_STATUS, supported: false };
      const ffmpeg = { ...DEFAULT_FFMPEG_STATUS, supported: false };
      set({ oidn, ffmpeg });
      return oidn;
    }
    try {
      const list = await invoke<Array<Partial<OidnComponentStatus>> | undefined>('optional_components_list');
      if (Array.isArray(list) && list.length > 0) {
        const oidnRaw = list.find((item) => item?.id === 'oidn');
        const ffmpegRaw = list.find((item) => item?.id === 'ffmpeg');
        const oidn = normalizeOidnStatus({ ...oidnRaw, supported: true }, 'oidn');
        const ffmpeg = normalizeOidnStatus({ ...(ffmpegRaw ?? { supported: true }), supported: true }, 'ffmpeg');
        set({ oidn, ffmpeg });
        return oidn;
      }
    } catch {
      // Fallback para ambientes de teste que mockam só `oidn_component_status`.
    }
    try {
      const raw = await invoke<Partial<OidnComponentStatus>>('oidn_component_status');
      const oidn = normalizeOidnStatus({ ...raw, supported: true }, 'oidn');
      const ffmpeg = await invoke<Partial<OidnComponentStatus>>('optional_component_status', { id: 'ffmpeg' })
        .then((r) => normalizeOidnStatus({ ...r, supported: true }, 'ffmpeg'))
        .catch(() => ({ ...DEFAULT_FFMPEG_STATUS, supported: true }));
      set({ oidn, ffmpeg });
      return oidn;
    } catch (err) {
      const code = codigoErroSeguro(err);
      const oidn: OidnComponentStatus = {
        ...get().oidn,
        supported: true,
        busy: false,
        phase: 'error',
        error: code,
      };
      set({ oidn });
      return oidn;
    }
  },

  async installComponent(id, source = 'hestia', customUrl): Promise<void> {
    const invoke = tauriInvoke();
    if (!invoke) return;
    set((s) => ({
      [id]: {
        ...s[id],
        id,
        supported: true,
        busy: true,
        phase: 'downloading',
        downloadedBytes: 0,
        percent: 0,
        error: null,
      },
    }));
    const timer = setInterval(() => {
      const cmd = id === 'oidn' ? 'oidn_component_status' : 'optional_component_status';
      void invoke<Partial<OidnComponentStatus>>(cmd, id === 'oidn' ? undefined : { id })
        .then((raw) => set({ [id]: normalizeOidnStatus({ ...raw, supported: true }, id) }))
        .catch(() => undefined);
    }, 250);
    try {
      const raw =
        id === 'oidn'
          ? await invoke<Partial<OidnComponentStatus>>('oidn_component_install', {
              source,
              customUrl: customUrl ?? null,
            })
          : await invoke<Partial<OidnComponentStatus>>('optional_component_install', {
              id,
              source,
              customUrl: customUrl ?? null,
            });
      set({ [id]: normalizeOidnStatus({ ...raw, supported: true }, id) });
    } catch (err) {
      const code = codigoErroSeguro(err);
      set((s) => ({
        [id]: {
          ...s[id],
          supported: true,
          busy: false,
          phase: 'error',
          error: code,
        },
      }));
    } finally {
      clearInterval(timer);
    }
  },

  async installComponentFromFile(id, path): Promise<void> {
    const invoke = tauriInvoke();
    if (!invoke) return;
    set((s) => ({
      [id]: {
        ...s[id],
        id,
        supported: true,
        error: null,
      },
    }));
    try {
      const raw = await invoke<Partial<OidnComponentStatus>>('optional_component_install_from_file', {
        id,
        path: path ?? null,
      });
      set({ [id]: normalizeOidnStatus({ ...raw, supported: true }, id) });
    } catch (err) {
      const code = codigoErroSeguro(err);
      set((s) => ({
        [id]: {
          ...s[id],
          supported: true,
          busy: false,
          phase: 'error',
          error: code,
        },
      }));
    }
  },

  async cancelComponent(id): Promise<void> {
    const invoke = tauriInvoke();
    if (!invoke) return;
    if (id === 'oidn') {
      await invoke('oidn_component_cancel').catch(() => undefined);
    } else {
      await invoke('optional_component_cancel', { id }).catch(() => undefined);
    }
  },

  async removeComponent(id): Promise<void> {
    const invoke = tauriInvoke();
    if (!invoke) return;
    try {
      const raw =
        id === 'oidn'
          ? await invoke<Partial<OidnComponentStatus>>('oidn_component_remove')
          : await invoke<Partial<OidnComponentStatus>>('optional_component_remove', { id });
      set({ [id]: normalizeOidnStatus({ ...raw, supported: true }, id) });
    } catch (err) {
      const code = codigoErroSeguro(err);
      set((s) => ({
        [id]: {
          ...s[id],
          busy: false,
          phase: 'error',
          error: code,
        },
      }));
    }
  },

  async installOidn(source = 'hestia', customUrl): Promise<void> {
    return get().installComponent('oidn', source, customUrl);
  },

  async cancelOidn(): Promise<void> {
    return get().cancelComponent('oidn');
  },

  async removeOidn(): Promise<void> {
    return get().removeComponent('oidn');
  },
}));
