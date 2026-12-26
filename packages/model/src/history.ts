/* eslint-disable max-lines -- armazém do projeto e do histórico com a gravação silenciosa do id do projeto para suplementos. */
import { applyPatches, enablePatches, produceWithPatches, type Patch } from 'immer';
import { applyCommand, type Command } from './commands.ts';
import type { CollabDeltaMeta, CollabUndoResult } from './collabTypes.ts';
import {
  extractTouchedIds,
  performAuthorRedo,
  performAuthorUndo,
  type CollabEntry,
} from './collabHistory.ts';
import type { Project } from './types.ts';
import type { Lang } from './i18n.ts';
import { labelOf } from './historyRotulos.ts';

export { labelOf } from './historyRotulos.ts';

enablePatches();

type Entry = CollabEntry;

type Listener = () => void;

export type ModelChangeKind = 'change' | 'commit' | 'undo' | 'redo' | 'open' | 'save' | 'remote';

export type ModelChangeOriginType = 'user' | 'plugin' | 'remote' | 'undo' | 'redo' | 'load' | 'save';

export interface ModelChangeOrigin {
  type: ModelChangeOriginType;
  /** Presente quando `type === 'plugin'`: plugin autor da alteração. */
  pluginId?: string;
}

/** Evento de alteração/estado do modelo (docs/plugins/11-plataforma.md). Aditivo: não substitui `subscribe()`. */
export interface ModelChange {
  kind: ModelChangeKind;
  version: number;
  label?: string;
  touchedIds?: string[];
  origin: ModelChangeOrigin;
  /** true em commit/save/open/undo/redo/remote; false em `change` incremental. */
  committed: boolean;
}

export type ModelChangeListener = (e: ModelChange) => void;

interface ActiveTx {
  label: string;
  patches: Patch[];
  inverse: Patch[];
  cmds: Command[];
  basePresent: Project;
  intercepted: boolean;
}

/**
 * Armazena o projeto e o histórico. Toda escrita passa por `exec`; transações agrupam
 * vários comandos num único passo de desfazer (arrastar = 1 passo).
 */
export class ProjectStore {
  private present: Project;
  private past: Entry[] = [];
  private future: Entry[] = [];
  private authorRedo = new Map<string, Entry[]>();
  private listeners = new Set<Listener>();
  private changeListeners = new Set<ModelChangeListener>();
  /** Pilha de origem para marcar alterações feitas por plugin (ex.: `applyPluginBatch`). */
  private originStack: ModelChangeOrigin[] = [];
  private tx: ActiveTx | null = null;
  /** Última transação de uma sessão (ex.: Copiar): novas transações da mesma sessão entram nesse passo. */
  private lastSession: { key: object; entry: Entry } | null = null;
  /** Incrementa a cada mudança; serve de chave de cache. */
  version = 0;
  /** Ids em `elements` tocados pela última mudança quando TODOS os patches dela foram em `elements`; senão `null`. */
  lastTouchedIds: readonly string[] | null = null;
  /** Versão do último salvamento, para o aviso de alterações não salvas. */
  savedVersion = 0;
  /** Quantas subidas de `version` vieram de `markSaved` (avisam a UI, mas não mudam o projeto). */
  private semMudanca = 0;

  /** Identidade do autor local aplicada às alterações gravadas por `exec` e `transaction`. */
  authorId = 'local';
  authorName = 'Local';

  /**
   * Interceptador opcional para clientes convidados: quando retorna `true`, os comandos
   * são redirecionados ao anfitrião em vez de mutar o estado local imediatamente.
   */
  collabInterceptor: ((cmds: Command[], label: string) => boolean) | null = null;

  /** Notificado sempre que uma alteração local é confirmada (fora de `applyRemotePatches`/`execAsAuthor`). */
  onDelta: ((meta: CollabDeltaMeta) => void) | null = null;

  /**
   * Derivação opcional (ex.: elevações automáticas): recebe o projeto antes e depois de uma edição e os patches dela, e
   * devolve comandos extras. Eles são aplicados no MESMO passo de desfazer da edição, antes de gravá-lo. Não roda em
   * desfazer/refazer (os patches do passo já levam o derivado) nem em `load`.
   */
  derive: ((before: Project, after: Project, patches: readonly Patch[]) => Command[]) | null = null;

  constructor(initial: Project) {
    this.present = initial;
  }

  get project(): Project {
    return this.present;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoLabel(): string | null {
    return this.past[this.past.length - 1]?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.future[this.future.length - 1]?.label ?? null;
  }

  /** Onde está o passo com este rótulo: aplicado, na pilha do Refazer ou em nenhuma das duas. */
  situacaoDoPasso(label: string): 'feito' | 'desfeito' | undefined {
    if (this.past.some((e) => e.label === label)) return 'feito';
    return this.future.some((e) => e.label === label) ? 'desfeito' : undefined;
  }

  get dirty(): boolean {
    return this.version !== this.savedVersion;
  }

  /** Define a identidade do autor local para futuras gravações no histórico. */
  setAuthor(id: string, name?: string): void {
    this.authorId = id;
    this.authorName = name ?? id;
  }

  /** Como `version`, sem as subidas de `markSaved`: só muda quando o PROJETO muda (base da revisão otimista do agente). */
  get contentVersion(): number {
    return this.version - this.semMudanca;
  }

  private static sóElementos(patches: readonly Patch[]): readonly string[] | null {
    if (patches.length === 0) return null;
    const ids = new Set<string>();
    for (let i = 0; i < patches.length; i++) {
      const p = patches[i]!.path;
      if (p[0] !== 'elements' || typeof p[1] !== 'string') return null;
      ids.add(p[1]);
    }
    return ids.size > 0 ? [...ids] : null;
  }

  markSaved(): void {
    this.semMudanca += 1;
    this.lastTouchedIds = null;
    // Avisa os ouvintes primeiro (o `emit` sobe a versão) e só então grava a versão salva; ao contrário, o projeto salvo continuaria "sujo".
    this.emit();
    this.savedVersion = this.version;
    this.emitChange({ kind: 'save', origin: { type: 'save' }, committed: true });
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Assina eventos tipados de mudança/estado do modelo (não altera `subscribe`/`version`). */
  subscribeChanges(cb: ModelChangeListener): () => void {
    this.changeListeners.add(cb);
    return () => this.changeListeners.delete(cb);
  }

  /** Marca sincronamente a origem das alterações feitas dentro de `fn` (pilha; restaura ao sair). */
  withOrigin<T>(origin: ModelChangeOrigin, fn: () => T): T {
    this.originStack.push({ ...origin });
    try {
      return fn();
    } finally {
      this.originStack.pop();
    }
  }

  private currentOrigin(): ModelChangeOrigin {
    const o = this.originStack[this.originStack.length - 1];
    return o ? { ...o } : { type: 'user' };
  }

  private emitChange(e: {
    kind: ModelChangeKind;
    label?: string;
    touchedIds?: string[];
    origin?: ModelChangeOrigin;
    committed: boolean;
  }): void {
    if (this.changeListeners.size === 0) return;
    const origin = e.origin ?? this.currentOrigin();
    const ev: ModelChange = {
      kind: e.kind,
      version: this.version,
      origin,
      committed: e.committed,
      ...(e.label !== undefined ? { label: e.label } : {}),
      ...(e.touchedIds !== undefined ? { touchedIds: e.touchedIds } : {}),
    };
    for (const l of [...this.changeListeners]) l(ev);
  }

  private emit(): void {
    this.version += 1;
    for (const l of this.listeners) l();
  }

  /** Substitui o projeto inteiro (abrir arquivo) e zera o histórico. */
  load(p: Project): void {
    this.present = p;
    this.past = [];
    this.future = [];
    this.authorRedo.clear();
    this.tx = null;
    this.lastSession = null;
    this.lastTouchedIds = null;
    this.emit();
    this.savedVersion = this.version;
    this.emitChange({ kind: 'open', origin: { type: 'load' }, committed: true });
  }

  exec(cmd: Command, label = labelOf(cmd), lang: Lang = 'pt'): void {
    // Com derivação ativa, a edição vira uma transação para que o derivado entre no mesmo passo de desfazer.
    if (!this.tx && this.derive) {
      this.transaction(label, () => this.exec(cmd, label, lang));
      return;
    }
    if (!this.tx && this.collabInterceptor?.([cmd], label)) return;
    if (this.tx) this.tx.cmds.push(cmd);

    const [next, patches, inverse] = produceWithPatches(this.present, (draft) => {
      applyCommand(draft as Project, cmd, lang);
    });
    if (patches.length === 0) return;

    this.present = next;
    if (this.tx) {
      this.tx.patches.push(...patches);
      this.tx.inverse.unshift(...inverse);
      if (!this.tx.intercepted) {
        this.lastTouchedIds = ProjectStore.sóElementos(patches);
        this.emit();
        this.emitChange({
          kind: 'change',
          label: this.tx.label,
          touchedIds: extractTouchedIds(patches),
          committed: false,
        });
      }
    } else {
      const touchedIds = extractTouchedIds(patches);
      this.past.push({
        label,
        patches,
        inverse,
        authorId: this.authorId,
        authorName: this.authorName,
        touchedIds,
      });
      this.future = [];
      this.authorRedo.delete(this.authorId);
      this.lastTouchedIds = ProjectStore.sóElementos(patches);
      this.emit();
      this.emitChange({ kind: 'change', label, touchedIds, committed: false });
      this.emitChange({ kind: 'commit', label, touchedIds, committed: true });
      this.onDelta?.({
        label,
        patches,
        inverse,
        authorId: this.authorId,
        authorName: this.authorName,
        touchedIds,
      });
    }
  }

  /** Metadados internos estáveis (ex.: id do projeto para suplementos) sem histórico, `version` nem eventos/delta. */
  execWithoutHistory(cmd: Command, lang: Lang = 'pt'): void {
    const [next, patches] = produceWithPatches(this.present, (draft) => { applyCommand(draft as Project, cmd, lang); });
    if (patches.length > 0) this.present = next;
  }

  /**
   * Executa vários comandos como um único passo de desfazer. Com `session` (chave da sessão da ferramenta),
   * a transação se junta ao passo anterior da mesma sessão enquanto ele ainda for o último do histórico
   * (ex.: várias cópias num mesmo Copiar viram um só Ctrl+Z).
   */
  transaction(label: string, fn: () => void, session?: object): void {
    if (this.tx) {
      fn();
      return;
    }
    const intercepted = this.collabInterceptor !== null;
    this.tx = { label, patches: [], inverse: [], cmds: [], basePresent: this.present, intercepted };
    let ok = false;
    try {
      fn();
      this.applyDerived();
      ok = true;
    } finally {
      const done = this.tx;
      this.tx = null;
      if (done.intercepted) {
        this.present = done.basePresent;
        const blocked = ok && done.patches.length > 0 && this.collabInterceptor?.(done.cmds, done.label);
        if (!blocked && ok && done.patches.length > 0) {
          this.present = applyPatches(done.basePresent, done.patches);
          this.commitTransaction(done, session);
        }
      } else if (done.patches.length > 0) {
        this.commitTransaction(done, session);
      }
    }
  }

  /** Aplica, dentro da transação aberta, os comandos derivados da edição (ver `derive`). Falha da derivação nunca perde a edição. */
  private applyDerived(): void {
    const tx = this.tx;
    if (!tx || !this.derive || tx.patches.length === 0) return;
    let extra: Command[] = [];
    try {
      extra = this.derive(tx.basePresent, this.present, tx.patches);
    } catch {
      return;
    }
    for (const c of extra) {
      try {
        this.exec(c);
      } catch {
        // Comando derivado recusado: a edição do usuário segue valendo.
      }
    }
  }

  private commitTransaction(
    done: { label: string; patches: Patch[]; inverse: Patch[] },
    session?: object,
  ): void {
    const touchedIds = extractTouchedIds(done.patches);
    const last = this.past[this.past.length - 1];
    const s = this.lastSession;
    if (
      session &&
      s &&
      s.key === session &&
      s.entry === last &&
      last.authorId === this.authorId &&
      !last.undone
    ) {
      // Undo do passo: o inverso das novas alterações vai antes do inverso já guardado.
      s.entry.patches.push(...done.patches);
      s.entry.inverse.unshift(...done.inverse);
      s.entry.touchedIds = extractTouchedIds(s.entry.patches);
    } else {
      const entry: Entry = {
        label: done.label,
        patches: done.patches,
        inverse: done.inverse,
        authorId: this.authorId,
        authorName: this.authorName,
        touchedIds,
      };
      this.past.push(entry);
      this.lastSession = session ? { key: session, entry } : null;
    }
    this.future = [];
    this.authorRedo.delete(this.authorId);
    this.lastTouchedIds = ProjectStore.sóElementos(done.patches);
    this.emit();
    this.emitChange({ kind: 'commit', label: done.label, touchedIds, committed: true });
    this.onDelta?.({
      label: done.label,
      patches: done.patches,
      inverse: done.inverse,
      authorId: this.authorId,
      authorName: this.authorName,
      touchedIds,
    });
  }

  /**
   * Aplica patches recebidos do anfitrião (em sessões de convidado) mantendo o histórico sincronizado,
   * sem disparar `onDelta`.
   */
  applyRemotePatches(
    patches: Patch[],
    inverse: Patch[],
    meta: { label: string; authorId: string; authorName: string; seq?: number; touchedIds?: string[] },
  ): void {
    if (patches.length === 0) return;
    this.present = applyPatches(this.present, patches);
    const touchedIds = meta.touchedIds ?? extractTouchedIds(patches);
    this.past.push({
      label: meta.label,
      patches,
      inverse,
      authorId: meta.authorId,
      authorName: meta.authorName,
      seq: meta.seq,
      touchedIds,
    });
    this.future = [];
    this.authorRedo.delete(meta.authorId);
    this.lastSession = null;
    this.emit();
    this.emitChange({
      kind: 'remote',
      label: meta.label,
      touchedIds,
      origin: { type: 'remote' },
      committed: true,
    });
  }

  /**
   * Executa comandos em nome de `authorId` numa única transação atômica, ignorando `collabInterceptor`
   * e sem disparar `onDelta` (o Host difunde explicitamente o delta retornado).
   */
  execAsAuthor(
    authorId: string,
    authorName: string,
    cmds: Command[],
    label?: string,
    lang: Lang = 'pt',
  ): CollabDeltaMeta | null {
    if (cmds.length === 0) return null;
    const [next, patches, inverse] = produceWithPatches(this.present, (draft) => {
      for (const cmd of cmds) {
        applyCommand(draft as Project, cmd, lang);
      }
    });
    if (patches.length === 0) return null;
    const resolvedLabel = label ?? (cmds.length === 1 ? labelOf(cmds[0]!) : 'Várias alterações');
    const touchedIds = extractTouchedIds(patches);
    this.present = next;
    this.past.push({
      label: resolvedLabel,
      patches,
      inverse,
      authorId,
      authorName,
      touchedIds,
    });
    this.future = [];
    this.authorRedo.delete(authorId);
    this.lastSession = null;
    this.emit();
    this.emitChange({
      kind: 'remote',
      label: resolvedLabel,
      touchedIds,
      origin: { type: 'remote' },
      committed: true,
    });
    return {
      label: resolvedLabel,
      patches,
      inverse,
      authorId,
      authorName,
      touchedIds,
    };
  }

  /**
   * Desfaz a última alteração ativa de `authorId` sem afetar outros autores.
   * Não dispara `onDelta`; o Host difunde o resultado quando `ok === true`.
   */
  undoByAuthor(authorId: string): CollabUndoResult {
    const { result, nextPresent } = performAuthorUndo(
      { present: this.present, past: this.past, authorRedo: this.authorRedo },
      authorId,
    );
    if (result.ok && nextPresent) {
      this.present = nextPresent;
      this.lastSession = null;
      this.emit();
      this.emitChange({
        kind: 'undo',
        label: result.label,
        touchedIds: result.touchedIds,
        origin: { type: 'undo' },
        committed: true,
      });
    }
    return result;
  }

  /**
   * Refaz a última alteração desfeita de `authorId`.
   * Não dispara `onDelta`; o Host difunde o resultado quando `ok === true`.
   */
  redoByAuthor(authorId: string): CollabUndoResult {
    const { result, nextPresent } = performAuthorRedo(
      { present: this.present, past: this.past, authorRedo: this.authorRedo },
      authorId,
    );
    if (result.ok && nextPresent) {
      this.present = nextPresent;
      this.lastSession = null;
      this.emit();
      this.emitChange({
        kind: 'redo',
        label: result.label,
        touchedIds: result.touchedIds,
        origin: { type: 'redo' },
        committed: true,
      });
    }
    return result;
  }

  undo(): void {
    const e = this.past.pop();
    if (!e) return;
    this.present = applyPatches(this.present, e.inverse);
    this.future.push(e);
    this.lastTouchedIds = ProjectStore.sóElementos(e.inverse);
    this.emit();
    this.emitChange({
      kind: 'undo',
      label: e.label,
      touchedIds: e.touchedIds,
      origin: { type: 'undo' },
      committed: true,
    });
  }

  redo(): void {
    const e = this.future.pop();
    if (!e) return;
    this.present = applyPatches(this.present, e.patches);
    this.past.push(e);
    this.lastTouchedIds = ProjectStore.sóElementos(e.patches);
    this.emit();
    this.emitChange({
      kind: 'redo',
      label: e.label,
      touchedIds: e.touchedIds,
      origin: { type: 'redo' },
      committed: true,
    });
  }
}
