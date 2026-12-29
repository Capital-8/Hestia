/**
 * Testkit do SDK: testa um suplemento SEM abrir o app. Carrega o manifesto (com o validador do Hestia), simula o `ctx`
 * com as portas reais do host (modelo com lista branca de comandos, dados do suplemento, portão de permissões) sobre um
 * projeto em memória, roda o script no mesmo runtime de Worker de produção (no mesmo processo) e confere permissões.
 *
 * Portas simuladas (Ondas 1–4 da plataforma):
 *  - `ctx.model` / `ctx.data` (+ `ctx.data.element`) — projeto e dados em memória, com `applyPluginBatch`;
 *  - `ctx.scene` — fonte `scene` (ou conteúdo estático) passada em `OpcoesTeste`;
 *  - `ctx.fs` — porta em memória com `arquivos` para `pick` e captura de `save*` em `arquivosSalvos` (ou `fs` custom);
 *  - `ctx.jobs` — runner simples compatível com `ScriptJobHooks` (start imediato, progresso e resultado em `jobs`);
 *  - `ctx.events` — broker `ModelEventBroker` do app sobre `store.subscribeChanges` (padrão ligado; `events: false` desliga);
 *  - `ctx.overlay` — store em memória com validação/portão `pluginOverlayApi`, observável em `overlays`;
 *  - `ctx.assets` — `createWasmAssetStore` dos arquivos `.wasm` do próprio suplemento, observável em `assets`;
 *  - `ctx.geometry` — `geometry?: GeometryPort` custom ou padrão básico derivado da cena (`bbox`/`mesh`/`inBox`/`raycast`).
 * Limitações do testkit: sem UI/webview/rede; `jobs` não tem fila nem timeout automático; a geometria padrão não
 * simula faces paramétricas (`faceList`/`face`) nem kernel 2D (`geometry.kernel` falha como `unavailable`).
 *
 * Exemplo (vitest):
 *   const sup = carregarPasta('suplementos-autor/contador');
 *   const t = await criarTeste(sup, { grants: ['model.read'] });
 *   expect(await t.call('ola')).toMatchObject({ title: { pt: 'Contagem' } });
 *   t.fechar();
 */
import {
  applyPluginBatch, createEmptyProject, PluginIdIssuer, pluginDataReadOnly, pluginDataSpace, pluginElementData, ProjectStore,
  type Command, type Project,
} from '@hestia/model';
import {
  ContributionRegistry, createWasmAssetStore, FS_MAX_FILE_BYTES, installWorkerRuntime, isCapabilityV2, isModelEventKind,
  mergeJobProgress, normalizeJobProgress, normalizePluginOverlay, PermissionDeniedError, pluginDataApi, pluginFsApi,
  pluginGeometryApi, pluginModelApi, pluginOverlayApi, pluginWasmScriptPorts, resolveLimits, sanitizeJobError, ScriptHost,
  validateManifestAny,
  type CapabilityV2, type FsPort, type FsSaveBeginOptions, type GeometryBBox, type GeometryPort, type GeometryRaycastHit,
  type GeometryRaycastOptions, type GeometryVec3, type JobRecord, type ModelPort, type NormalizedOverlay,
  type OverlayEntry, type OverlayPatch, type OverlayPort, type PluginDataPort, type PluginManifestV2, type PluginOverlay,
  type PluginSceneContent, type SceneContent, type SceneMesh, type ScriptJobHooks, type ScriptPorts, type WasmAssetStore,
  type WorkerLike,
} from '@hestia/plugin-api';
import type { ZipEntryData } from '@hestia/io';
import { ModelEventBroker } from '../apps/web/src/plugins/modelEvents.ts';
import { lerPasta } from './pasta.ts';
import { formatarProblemas, validarArquivos } from './validar.ts';

export interface SuplementoCarregado {
  manifest: PluginManifestV2;
  /** Código do `entry` (só `script`). */
  codigo?: string;
  arquivos: readonly ZipEntryData[];
}

/** Carrega e valida uma pasta de suplemento. Lança `Error` com os problemas legíveis se o manifesto/pacote for inválido. */
export function carregarArquivos(arquivos: readonly ZipEntryData[], nome = 'suplemento'): SuplementoCarregado {
  const res = validarArquivos(arquivos);
  if (!res.ok) throw new Error(formatarProblemas(nome, res));
  const bruto = JSON.parse(new TextDecoder().decode(arquivos.find((a) => a.path === 'manifest.json')!.data)) as unknown;
  const v = validateManifestAny(bruto);
  if (!v.ok) throw new Error(formatarProblemas(nome, res));
  const entry = v.manifest.entry;
  const codigoBytes = entry ? arquivos.find((a) => a.path === entry)?.data : undefined;
  return { manifest: v.manifest, arquivos, ...(codigoBytes ? { codigo: new TextDecoder().decode(codigoBytes) } : {}) };
}

export const carregarPasta = (dir: string): SuplementoCarregado => carregarArquivos(lerPasta(dir), dir);

/** Worker no mesmo processo que roda o runtime REAL do Worker de suplemento (protocolo, portão e limites de produção). */
function workerEmMemoria(): WorkerLike {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const escopo = { postMessage: (_m: unknown) => undefined, onmessage: null as ((e: { data: unknown }) => void) | null };
  let morto = false;
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => { if (!morto) setTimeout(() => escopo.onmessage?.({ data: m }), 0); },
    terminate: () => { morto = true; },
  };
  escopo.postMessage = (m) => { if (!morto) setTimeout(() => w.onmessage?.({ data: m }), 0); };
  installWorkerRuntime(escopo, {
    loadModule: (codigo) => import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(codigo).toString('base64')}`) as Promise<Record<string, unknown>>,
  });
  return w;
}

/** Fonte de cena aceita pelo testkit (mesmo formato de `ScriptSceneSource` do app). */
export interface FonteCenaTeste {
  read(): unknown | Promise<unknown>;
  texture?(id: string): unknown | Promise<unknown>;
}

/** Cena do teste: uma fonte `{ read, texture? }` ou um conteúdo estático (`SceneContent`/`PluginSceneContent`/objeto). */
export type CenaTeste = FonteCenaTeste | PluginSceneContent | SceneContent | Readonly<Record<string, unknown>>;

/** Arquivo gravado por `ctx.fs` durante o teste (observável em `Teste.arquivosSalvos`). */
export interface ArquivoSalvo {
  name: string;
  bytes: Uint8Array;
  mime?: string;
}

export interface OpcoesTeste {
  /** Permissões CONCEDIDAS na simulação (padrão: todas as que o manifesto pede). Só vale o que o manifesto pede. */
  grants?: readonly string[];
  /** Projeto de partida (padrão: projeto vazio). */
  project?: Project;
  /** Cena para `ctx.scene` (`scene.read`): fonte `{ read, texture? }` ou conteúdo estático. */
  scene?: CenaTeste;
  /** Porta `ctx.fs` (`io.file`) customizada; padrão: porta em memória usando `arquivos` e capturando em `arquivosSalvos`. */
  fs?: FsPort;
  /** Arquivos disponíveis para `ctx.fs.pick` (nome → bytes ou texto UTF-8), usados pela porta em memória. */
  arquivos?: Readonly<Record<string, Uint8Array | string>>;
  /** Porta `ctx.geometry` customizada (`geometry.query`/`geometry.kernel`). Padrão: `bbox`/`mesh`/`inBox`/`raycast` da cena. */
  geometry?: GeometryPort;
  /** Liga o broker `ctx.events` (`events.model`). Padrão: `true` quando a capability foi concedida. */
  events?: boolean;
}

export interface LoteAplicado {
  label: string;
  commands: unknown[];
  resultado: { ok: true; applied: number } | { ok: false; index: number; error: string };
}

/** Estado observável da sobreposição efêmera do plugin (`ctx.overlay`). */
export interface OverlaysTeste {
  /** Cópia normalizada da sobreposição atual do plugin, ou `null`. */
  get(): NormalizedOverlay | null;
  /** Remove a sobreposição do plugin (como o app faria ao limpar). */
  clear(): void;
  /** Revisão global da porta (cresce a cada `set`/`clear`). */
  version(): number;
}

export interface Teste {
  /** O projeto em memória (leia `store.project` depois de uma ação para conferir o efeito). */
  readonly store: ProjectStore;
  /** Permissões efetivamente concedidas. */
  readonly grants: readonly string[];
  /** Entradas de `ctx.log` (e avisos do broker de eventos). */
  readonly logs: Array<{ level: 'info' | 'warn' | 'error'; text: string }>;
  /** Cada chamada a `ctx.model.apply` (inclusive reações de eventos), com o resultado do host. */
  readonly lotes: LoteAplicado[];
  /** Registro de contribuições como o app o veria com estas permissões (o que fica escondido sem permissão não aparece). */
  readonly registry: ContributionRegistry;
  /** Fonte de cena configurada em `OpcoesTeste.scene` (ou `null`). */
  readonly scene: FonteCenaTeste | null;
  /** Sobreposição efêmera do plugin (`ctx.overlay`): `get`, `clear`, `version`. */
  readonly overlays: OverlaysTeste;
  /** Arquivos gravados por `ctx.fs` (`save`/`saveBegin`/`saveChunk`/`saveEnd`). */
  readonly arquivosSalvos: readonly ArquivoSalvo[];
  /** Tarefas criadas por `ctx.jobs.run` (registros vivos: estado, progresso e resultado mudam até terminar). */
  readonly jobs: readonly JobRecord[];
  /** Store de assets `.wasm` do próprio pacote (o mesmo de `ctx.assets`). */
  readonly assets: WasmAssetStore;
  /** Chama uma função exportada do script (rejeita com `ScriptError`). */
  call(handler: string, ...args: unknown[]): Promise<unknown>;
  /** O suplemento tem a permissão? */
  temPermissao(cap: string): boolean;
  /** Dados do suplemento no projeto: chave -> valor. */
  dados(): Record<string, unknown>;
  /** `true` se o projeto traz um `dataSchema` maior que o do manifesto (espaço somente leitura). */
  dadosSomenteLeitura(): boolean;
  /**
   * Executa comandos diretamente no `store` em memória como uma transação do usuário (`origin: 'user'`), para testar
   * updaters/eventos (`ctx.events`). Não passa pela lista branca de `model.write` nem pelo registro de `lotes`.
   */
  aplicar(commands: readonly unknown[], label?: string): void;
  /** Aguarda o broker de eventos processar entregas e reações pendentes (chame depois de `aplicar`/`store.exec`). */
  aguardarEventos(): Promise<void>;
  /** Cancela uma tarefa ativa (aborta o `signal` no Worker); `true` se a tarefa aceitou o cancelamento. */
  cancelarJob(id: string): boolean;
  /** Espera a tarefa chegar a um estado final (`succeeded`/`failed`/`cancelled`) e devolve o registro. */
  aguardarJob(id: string, timeoutMs?: number): Promise<JobRecord>;
  /** Encerra o Worker e limpa sobreposição, assinaturas de eventos e tarefas ativas. */
  fechar(): void;
}

// ---- cena ----

function normalizarCena(scene?: CenaTeste): FonteCenaTeste | null {
  if (!scene) return null;
  if (typeof (scene as FonteCenaTeste).read === 'function') return scene as FonteCenaTeste;
  const estatica = scene;
  return { read: () => structuredClone(estatica) };
}

// ---- fs em memória ----

function criarFsMemoria(arquivos: Readonly<Record<string, Uint8Array | string>> = {}): FsPort {
  const mapa = Object.entries(arquivos).map(([nome, valor]) =>
    [nome, typeof valor === 'string' ? new TextEncoder().encode(valor) : valor] as const,
  );
  interface Sessao { owner: string; name: string; total: number; }
  const sessoes = new Map<string, Sessao>();
  let seq = 0;
  return {
    async pick(_pluginId, opts) {
      const exts = (opts?.extensions ?? []).map((e) => e.toLowerCase().replace(/^\.+/, ''));
      for (const [name, bytes] of mapa) {
        if (exts.length > 0) {
          const ponto = name.lastIndexOf('.');
          const ext = ponto >= 0 ? name.slice(ponto + 1).toLowerCase() : '';
          if (!exts.includes(ext)) continue;
        }
        return { name, bytes: bytes.slice() };
      }
      return null;
    },
    async saveBegin(pluginId, opts: FsSaveBeginOptions) {
      const id = `fs_${++seq}`;
      sessoes.set(id, { owner: pluginId, name: opts.name, total: 0 });
      return { id };
    },
    async saveChunk(pluginId, id, bytes) {
      const s = sessoes.get(id);
      if (!s) throw new Error('sessão de gravação desconhecida');
      if (s.owner !== pluginId) throw new Error('permission_denied: sessão de gravação de outro suplemento');
      if (s.total + bytes.byteLength > FS_MAX_FILE_BYTES) {
        sessoes.delete(id);
        throw new Error('arquivo acima de 512 MiB');
      }
      s.total += bytes.byteLength;
    },
    async saveEnd(pluginId, id) {
      const s = sessoes.get(id);
      if (!s) throw new Error('sessão de gravação desconhecida');
      if (s.owner !== pluginId) throw new Error('permission_denied: sessão de gravação de outro suplemento');
      sessoes.delete(id);
      return { name: s.name };
    },
    async saveAbort(pluginId, id) {
      const s = sessoes.get(id);
      if (!s) return;
      if (s.owner !== pluginId) throw new Error('permission_denied: sessão de gravação de outro suplemento');
      sessoes.delete(id);
    },
    async release(pluginId) {
      for (const [id, s] of [...sessoes]) if (s.owner === pluginId) sessoes.delete(id);
    },
  };
}

/** Envolve qualquer `FsPort` para capturar os arquivos concluídos em `arquivosSalvos` (mesmo com porta customizada). */
function criarFsObservador(base: FsPort, salvos: ArquivoSalvo[]): FsPort {
  interface Gravacao { owner: string; mime?: string; blocos: Uint8Array[]; }
  const sessoes = new Map<string, Gravacao>();
  return {
    pick: (pluginId, opts) => base.pick(pluginId, opts),
    async saveBegin(pluginId, opts) {
      const r = await base.saveBegin(pluginId, opts);
      if (r) sessoes.set(r.id, { owner: pluginId, ...(opts.mime ? { mime: opts.mime } : {}), blocos: [] });
      return r;
    },
    async saveChunk(pluginId, id, bytes) {
      await base.saveChunk(pluginId, id, bytes);
      const s = sessoes.get(id);
      if (s && s.owner === pluginId) s.blocos.push(bytes.slice());
    },
    async saveEnd(pluginId, id) {
      try {
        const r = await base.saveEnd(pluginId, id);
        const s = sessoes.get(id);
        if (s && s.owner === pluginId) {
          sessoes.delete(id);
          const bytes = new Uint8Array(s.blocos.reduce((n, b) => n + b.byteLength, 0));
          let off = 0;
          for (const b of s.blocos) {
            bytes.set(b, off);
            off += b.byteLength;
          }
          salvos.push({ name: r.name, bytes, ...(s.mime ? { mime: s.mime } : {}) });
        }
        return r;
      } catch (e) {
        sessoes.delete(id);
        throw e;
      }
    },
    async saveAbort(pluginId, id) {
      try {
        await base.saveAbort(pluginId, id);
      } finally {
        sessoes.delete(id);
      }
    },
    async release(pluginId) {
      for (const [id, s] of [...sessoes]) if (s.owner === pluginId) sessoes.delete(id);
      await base.release?.(pluginId);
    },
  };
}

// ---- overlay em memória ----

class OverlayStoreMemoria implements OverlayPort {
  private readonly map = new Map<string, NormalizedOverlay>();
  private readonly revs = new Map<string, number>();
  private revision = 0;
  private readonly listeners = new Set<() => void>();
  private currentEntries: readonly OverlayEntry[] = Object.freeze([]);

  set(pluginId: string, overlay: PluginOverlay): number {
    const normalizada = structuredClone(normalizePluginOverlay(overlay));
    this.map.set(pluginId, normalizada);
    this.revision += 1;
    this.revs.set(pluginId, this.revision);
    this.rebuild();
    return this.revision;
  }

  clear(pluginId: string): void {
    if (!this.map.delete(pluginId)) return;
    this.revs.delete(pluginId);
    this.revision += 1;
    this.rebuild();
  }

  clearPlugin(pluginId: string): void {
    this.clear(pluginId);
  }

  get(pluginId: string): NormalizedOverlay | null {
    const v = this.map.get(pluginId);
    return v ? structuredClone(v) : null;
  }

  entries(): readonly OverlayEntry[] {
    return this.currentEntries;
  }

  version(): number {
    return this.revision;
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }

  private rebuild(): void {
    const out: OverlayEntry[] = [];
    for (const [pluginId, overlay] of this.map) {
      out.push(Object.freeze({ pluginId, rev: this.revs.get(pluginId) ?? 0, overlay: structuredClone(overlay) }));
    }
    out.sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0));
    this.currentEntries = Object.freeze(out);
    for (const cb of [...this.listeners]) {
      try { cb(); } catch { /* assinante com defeito não derruba o store */ }
    }
  }
}

// ---- jobs (runner simples compatível com ScriptJobHooks) ----

interface RunnerJobs {
  readonly records: JobRecord[];
  readonly hooks: ScriptJobHooks;
  get(id: string): JobRecord | undefined;
  failActive(error?: unknown): void;
}

const TERMINAL = new Set<JobRecord['state']>(['succeeded', 'failed', 'cancelled']);

function criarRunnerJobs(pluginId: string, logs: Array<{ level: 'info' | 'warn' | 'error'; text: string }>): RunnerJobs {
  const records: JobRecord[] = [];
  let seq = 0;
  const achar = (id: string): JobRecord | undefined => records.find((j) => j.id === id);
  const hooks: ScriptJobHooks = {
    start(name, _timeoutMs, started) {
      const agora = Date.now();
      const rec: JobRecord = {
        id: `job_${++seq}`, pluginId, name, state: 'running', progress: { fraction: 0 },
        createdAt: agora, startedAt: agora, endedAt: null,
      };
      records.push(rec);
      started(rec.id);
      return { ok: true };
    },
    progress(jobId, raw) {
      const rec = achar(jobId);
      if (!rec || TERMINAL.has(rec.state)) return;
      const upd = normalizeJobProgress(raw);
      if (!upd) {
        logs.push({ level: 'warn', text: `progresso inválido ignorado (job ${jobId})` });
        return;
      }
      rec.progress = mergeJobProgress(rec.progress, upd);
    },
    finish(jobId, ok, value, error) {
      const rec = achar(jobId);
      if (!rec || TERMINAL.has(rec.state)) return;
      rec.endedAt = Date.now();
      if (rec.state === 'cancelling') {
        rec.state = 'cancelled';
        delete rec.error;
        delete rec.result;
        return;
      }
      if (ok) {
        rec.state = 'succeeded';
        if (value !== undefined) rec.result = value;
        delete rec.error;
      } else {
        rec.state = 'failed';
        rec.error = sanitizeJobError(error);
        delete rec.result;
      }
    },
  };
  return {
    records,
    hooks,
    get: achar,
    failActive(error = 'suplemento encerrado') {
      const texto = sanitizeJobError(error);
      const agora = Date.now();
      for (const rec of records) {
        if (TERMINAL.has(rec.state)) continue;
        rec.state = 'failed';
        rec.error = texto;
        rec.endedAt = agora;
        delete rec.result;
      }
    },
  };
}

// ---- geometria básica derivada da cena ----

function caixaDaMalha(mesh: SceneMesh | null | undefined): GeometryBBox | null {
  if (!mesh || mesh.positions.length < 3) return null;
  const pos = mesh.positions;
  let minX = Infinity; let minY = Infinity; let minZ = Infinity;
  let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const x = pos[i]!; const y = pos[i + 1]!; const z = pos[i + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
  }
  return Number.isFinite(minX) ? { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] } : null;
}

function raioAtingeCaixa(origem: GeometryVec3, dir: GeometryVec3, box: GeometryBBox, maxT: number): boolean {
  let tmin = 0;
  let tmax = maxT;
  for (let eixo = 0; eixo < 3; eixo++) {
    const o = origem[eixo]!; const d = dir[eixo]!;
    const lo = box.min[eixo]!; const hi = box.max[eixo]!;
    if (d === 0) {
      if (o < lo || o > hi) return false;
      continue;
    }
    const inv = 1 / d;
    let t1 = (lo - o) * inv;
    let t2 = (hi - o) * inv;
    if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  return true;
}

function intersectaTriangulo(
  pos: ArrayLike<number>, ia: number, ib: number, ic: number,
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number,
): number | null {
  const ax = pos[ia]!; const ay = pos[ia + 1]!; const az = pos[ia + 2]!;
  const e1x = pos[ib]! - ax; const e1y = pos[ib + 1]! - ay; const e1z = pos[ib + 2]! - az;
  const e2x = pos[ic]! - ax; const e2y = pos[ic + 1]! - ay; const e2z = pos[ic + 2]! - az;
  const px = dy * e2z - dz * e2y; const py = dz * e2x - dx * e2z; const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const tx = ox - ax; const ty = oy - ay; const tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (!(u >= 0) || u > 1) return null;
  const qx = ty * e1z - tz * e1y; const qy = tz * e1x - tx * e1z; const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (!(v >= 0) || u + v > 1) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  if (!Number.isFinite(t) || t < 0 || t > maxT) return null;
  return t;
}

/** Porta de geometria padrão do testkit: `bbox`, `mesh`, `inBox` e `raycast` derivados da cena (sem faces/kernel). */
function criarGeometriaDaCena(scene: FonteCenaTeste | null): GeometryPort {
  type EntidadeLike = { id: string; mesh?: SceneMesh | null };
  const ler = async (): Promise<EntidadeLike[]> => {
    if (!scene) return [];
    const c = await scene.read();
    const lista = c && typeof c === 'object' ? (c as { entities?: unknown }).entities : undefined;
    return Array.isArray(lista) ? (lista.filter((e): e is EntidadeLike => !!e && typeof (e as { id?: unknown }).id === 'string')) : [];
  };
  return {
    async bbox(ids) {
      const alvo = ids ? new Set(ids) : null;
      const out: Record<string, GeometryBBox> = {};
      for (const e of await ler()) {
        if (alvo && !alvo.has(e.id)) continue;
        if (Object.prototype.hasOwnProperty.call(out, e.id)) continue;
        const box = caixaDaMalha(e.mesh);
        if (box) out[e.id] = box;
      }
      return out;
    },
    async mesh(id) {
      const e = (await ler()).find((x) => x.id === id);
      if (!e?.mesh || e.mesh.positions.length < 3) return null;
      return structuredClone(e.mesh);
    },
    async inBox(min, max) {
      const out: string[] = [];
      for (const e of await ler()) {
        const b = caixaDaMalha(e.mesh);
        if (!b) continue;
        if (b.min[0] <= max[0] && b.max[0] >= min[0] && b.min[1] <= max[1] && b.max[1] >= min[1] && b.min[2] <= max[2] && b.max[2] >= min[2]) out.push(e.id);
      }
      out.sort();
      return out;
    },
    async raycast(origem, direcao, opts) {
      const len = Math.hypot(direcao[0], direcao[1], direcao[2]);
      if (!(len > 0) || !Number.isFinite(len)) return null;
      const dir: GeometryVec3 = [direcao[0] / len, direcao[1] / len, direcao[2] / len];
      let melhorT = opts?.maxDistance ?? Infinity;
      let melhor: { elementId: string; faceIndex: number; t: number } | null = null;
      const [ox, oy, oz] = origem;
      const [dx, dy, dz] = dir;
      for (const e of await ler()) {
        const m = e.mesh;
        if (!m || m.positions.length < 3) continue;
        const box = caixaDaMalha(m);
        if (!box || !raioAtingeCaixa(origem, dir, box, melhorT)) continue;
        const pos = m.positions; const idx = m.indices;
        const tris = Math.floor(idx.length / 3);
        for (let tri = 0; tri < tris; tri++) {
          const ia = idx[tri * 3]! * 3; const ib = idx[tri * 3 + 1]! * 3; const ic = idx[tri * 3 + 2]! * 3;
          if (ia < 0 || ib < 0 || ic < 0 || ia + 2 >= pos.length || ib + 2 >= pos.length || ic + 2 >= pos.length) continue;
          const t = intersectaTriangulo(pos, ia, ib, ic, ox, oy, oz, dx, dy, dz, melhorT);
          if (t !== null && (melhor === null ? t <= melhorT : t < melhorT)) {
            melhorT = t;
            melhor = { elementId: e.id, faceIndex: tri, t };
          }
        }
      }
      if (!melhor) return null;
      const t = melhor.t;
      const hit: GeometryRaycastHit = {
        elementId: melhor.elementId, distance: t, point: [ox + dx * t, oy + dy * t, oz + dz * t], faceIndex: melhor.faceIndex,
      };
      return hit;
    },
  };
}

function arquivosWasm(arquivos: readonly ZipEntryData[]): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const a of arquivos) if (a.path.toLowerCase().endsWith('.wasm')) out[a.path] = a.data;
  return out;
}

/** Monta o ambiente de teste de um suplemento. Para `declarative`/`external` não há script: só `registry` e permissões. */
export async function criarTeste(sup: SuplementoCarregado, o: OpcoesTeste = {}): Promise<Teste> {
  const m = sup.manifest;
  const pedidas = m.capabilities as string[];
  const grants = (o.grants ?? pedidas).filter((g) => pedidas.includes(g) && isCapabilityV2(g));
  const store = new ProjectStore(o.project ?? createEmptyProject());
  const issuer = new PluginIdIssuer();
  const logs: Teste['logs'] = [];
  const lotes: LoteAplicado[] = [];
  const concedidas = (): readonly string[] => grants;

  const model: ModelPort = {
    read: () => structuredClone(store.project) as never,
    newId: (id, prefix) => issuer.issue(id, prefix),
    apply(id, label, commands, opts) {
      const resultado = applyPluginBatch(store, {
        pluginId: id, label: `${m.name}: ${label}`, commands, isIssuedId: (x) => issuer.has(id, x), dataSchema: m.dataSchema, version: m.version, maxCommands: opts?.maxCommands,
      });
      lotes.push({ label, commands: structuredClone(commands), resultado });
      return resultado;
    },
  };
  const data: PluginDataPort = {
    get: (id, key) => { const v = pluginDataSpace(store.project, id)?.values[key]; return v === undefined ? undefined : structuredClone(v); },
    keys: (id) => Object.keys(pluginDataSpace(store.project, id)?.values ?? {}),
    set: (id, key, value) => store.exec({ type: 'setPluginData', pluginId: id, key, value: value as never, schema: m.dataSchema, version: m.version }),
    delete: (id, key) => store.exec({ type: 'deletePluginData', pluginId: id, key, schema: m.dataSchema }),
    readOnly: (id) => pluginDataReadOnly(store.project, id, m.dataSchema),
    getForElement: (id, elementId, key) => {
      const v = pluginElementData(store.project, id, elementId)?.[key];
      return v === undefined ? undefined : structuredClone(v);
    },
    keysForElement: (id, elementId) => Object.keys(pluginElementData(store.project, id, elementId) ?? {}),
    setForElement: (id, elementId, key, value) => store.exec({
      type: 'setElementPluginData', pluginId: id, elementId, key, value: value as never, schema: m.dataSchema, version: m.version,
    }),
    deleteForElement: (id, elementId, key) => store.exec({
      type: 'deleteElementPluginData', pluginId: id, elementId, key, schema: m.dataSchema,
    }),
    readOnlyForElement: (id) => pluginDataReadOnly(store.project, id, m.dataSchema),
  };
  const registry = new ContributionRegistry();
  registry.register(m, grants.filter((g): g is CapabilityV2 => isCapabilityV2(g)));

  // Observáveis das portas da plataforma.
  const sceneSource = normalizarCena(o.scene);
  const overlayStore = new OverlayStoreMemoria();
  const arquivosSalvos: ArquivoSalvo[] = [];
  const fsPort = criarFsObservador(o.fs ?? criarFsMemoria(o.arquivos), arquivosSalvos);
  const assetStore = createWasmAssetStore(arquivosWasm(sup.arquivos));
  const assetPorts = pluginWasmScriptPorts(assetStore);
  const geometryPort = o.geometry ?? criarGeometriaDaCena(sceneSource);
  const jobsRunner = criarRunnerJobs(m.id, logs);
  const eventosAtivo = (o.events ?? true) && grants.includes('events.model');
  let host: ScriptHost | null = null;
  let broker: ModelEventBroker | null = null;
  if (eventosAtivo) {
    broker = new ModelEventBroker({
      store,
      issuer,
      deliver: (pluginId, event, payload) => (pluginId === m.id && host ? host.dispatchEvent(event, payload) : null),
      hasWrite: (pluginId) => pluginId === m.id && grants.includes('model.write') && grants.includes('model.read'),
      pluginInfo: () => ({ name: m.name, dataSchema: m.dataSchema, version: m.version }),
      apply: (pluginId, label, commands, expectedVersion) => {
        const resultado = applyPluginBatch(store, {
          pluginId, label: `${m.name}: ${label}`, commands, isIssuedId: (x) => issuer.has(pluginId, x),
          dataSchema: m.dataSchema, version: m.version, expectedVersion,
        });
        lotes.push({ label, commands: structuredClone(commands), resultado });
        return resultado;
      },
      log: (level, text) => logs.push({ level, text }),
    });
  }

  if (m.runtime === 'script' && sup.codigo !== undefined) {
    const mp = pluginModelApi(model, m.id, concedidas);
    const dp = pluginDataApi(data, m.id, concedidas);
    const fsApi = pluginFsApi(fsPort, m.id, concedidas);
    const overlayApi = pluginOverlayApi(overlayStore, m.id, concedidas);
    const geometryApi = pluginGeometryApi(geometryPort, concedidas);
    const geometryKernel = geometryApi.kernel;
    const ports: ScriptPorts = {
      modelRead: () => mp.read(), modelApply: (label, commands) => mp.apply(label, commands), newId: (prefix) => mp.newId(prefix),
      dataGet: (key) => dp.get(key), dataSet: (key, value) => dp.set(key, value), dataDelete: (key) => dp.delete(key),
      dataElementGet: (elementId, key) => dp.element.get(elementId, key),
      dataElementKeys: (elementId) => dp.element.keys(elementId),
      dataElementSet: (elementId, key, value) => dp.element.set(elementId, key, value),
      dataElementDelete: (elementId, key) => dp.element.delete(elementId, key),
      assetsList: () => assetPorts.assetsList(),
      assetsGet: (name) => assetPorts.assetsGet(name),
      fsPick: (opts) => fsApi.pick(opts),
      fsSaveBegin: (opts) => fsApi.saveBegin(opts),
      fsSaveChunk: (id, bytes) => fsApi.saveChunk(id, bytes),
      fsSaveEnd: (id) => fsApi.saveEnd(id),
      fsSaveAbort: (id) => fsApi.saveAbort(id),
      release: () => fsPort.release?.(m.id),
      overlaySet: (overlay) => overlayApi.set(overlay as PluginOverlay),
      overlayUpdate: (patch) => overlayApi.update(patch as OverlayPatch),
      overlayClear: () => overlayApi.clear(),
      geometryBbox: (ids) => geometryApi.bbox(ids),
      geometryMesh: (id) => geometryApi.mesh(id),
      geometryInBox: (min, max) => geometryApi.inBox(min, max),
      geometryRaycast: (origin, direction, opts: GeometryRaycastOptions | undefined) => geometryApi.raycast(origin, direction, opts),
      geometryFaceList: (id) => geometryApi.faceList(id),
      geometryFace: (id, face, layer) => geometryApi.face(id, face, layer),
    };
    if (sceneSource) {
      ports.sceneRead = () => sceneSource.read();
      if (sceneSource.texture) ports.sceneTexture = (id: string) => sceneSource.texture!(id);
    }
    if (broker) {
      const b = broker;
      ports.eventsSubscribe = (kind: string) => {
        if (!grants.includes('events.model')) throw new PermissionDeniedError('events.model');
        if (!grants.includes('model.read')) throw new PermissionDeniedError('model.read');
        if (!isModelEventKind(kind)) throw new Error('evento de modelo inválido');
        return b.subscribe(m.id, kind);
      };
    }
    if (geometryKernel) {
      ports.geometryKernelUnion = (a, b) => geometryKernel.union(a, b);
      ports.geometryKernelDifference = (a, b) => geometryKernel.difference(a, b);
      ports.geometryKernelIntersection = (a, b) => geometryKernel.intersection(a, b);
      ports.geometryKernelOffset = (m0, delta) => geometryKernel.offset(m0, delta);
      ports.geometryKernelCloseGaps = (m0, eps) => geometryKernel.closeGaps(m0, eps);
      ports.geometryKernelArea = (m0) => geometryKernel.area(m0);
    }
    host = new ScriptHost({
      pluginId: m.id, code: sup.codigo, limits: resolveLimits(m.limits), grants, ports, createWorker: workerEmMemoria,
      log: (level, text) => logs.push({ level, text }), onFailed: (reason) => logs.push({ level: 'error', text: `falhou: ${reason}` }),
      jobs: jobsRunner.hooks,
    });
  }

  let fechado = false;
  const fechar = (): void => {
    if (fechado) return;
    fechado = true;
    try {
      host?.stop();
    } finally {
      overlayStore.clearPlugin(m.id);
      broker?.clearPlugin(m.id);
      broker?.dispose();
      jobsRunner.failActive('suplemento encerrado');
    }
  };

  return {
    store, grants, logs, lotes, registry,
    scene: sceneSource,
    overlays: {
      get: () => overlayStore.get(m.id),
      clear: () => overlayStore.clearPlugin(m.id),
      version: () => overlayStore.version(),
    },
    arquivosSalvos,
    jobs: jobsRunner.records,
    assets: assetStore,
    call: (handler, ...args) => {
      if (!host) return Promise.reject(new Error('este suplemento não tem script (runtime declarative ou external)'));
      return host.call(handler, args);
    },
    temPermissao: (cap) => grants.includes(cap),
    dados: () => ({ ...(pluginDataSpace(store.project, m.id)?.values ?? {}) }),
    dadosSomenteLeitura: () => pluginDataReadOnly(store.project, m.id, m.dataSchema),
    aplicar: (commands, label = 'Alteração de teste') => {
      store.transaction(label, () => {
        for (const c of commands) store.exec(c as Command, label);
      });
    },
    aguardarEventos: async () => {
      if (broker) await broker.idle();
    },
    cancelarJob: (id) => {
      const rec = jobsRunner.get(id);
      if (!rec || rec.state === 'cancelling' || TERMINAL.has(rec.state)) return false;
      rec.state = 'cancelling';
      const enviado = host?.cancelJob(id) ?? false;
      if (!enviado) {
        rec.state = 'cancelled';
        rec.endedAt = Date.now();
      }
      return true;
    },
    aguardarJob: async (id, timeoutMs = 2000) => {
      const limite = Date.now() + timeoutMs;
      for (;;) {
        const rec = jobsRunner.get(id);
        if (!rec) throw new Error(`job desconhecido: ${id}`);
        if (TERMINAL.has(rec.state)) return rec;
        if (Date.now() >= limite) throw new Error(`tempo esgotado aguardando o job ${id} (estado ${rec.state})`);
        await new Promise((r) => setTimeout(r, 10));
      }
    },
    fechar,
  };
}
