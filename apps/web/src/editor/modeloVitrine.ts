import { migrateProject, SCHEMA_VERSION, type Project } from '@hestia/model';
import { safeGet, safeSet } from './storage.ts';

/**
 * Modelo inicial "Casa vitrine". A fonte oficial é `modelos/casa-vitrine.hestia.json` (raiz do repositório). O app leva
 * uma cópia embutida (asset ao lado do build, funciona offline) e, ao abrir a lista de modelos, tenta baixar a versão
 * mais nova do GitHub. A baixada só vale se for JSON válido, migrar sem erro e não for de um formato mais novo que o
 * deste app; fica no cache local. Qualquer falha cai na cópia embutida, sem mensagem. Projetos do usuário nunca são tocados.
 */

export const VITRINE_URL_REMOTA = 'https://raw.githubusercontent.com/engdennylsonsantos-cloud/Hestia/main/modelos/casa-vitrine.hestia.json';
export const VITRINE_CACHE_KEY = 'hestia.modelo.casa-vitrine.v1';
export const VITRINE_TIMEOUT_MS = 4000;

export interface VitrineEntrada {
  /** Texto JSON do arquivo, como veio. */
  texto: string;
  /** Versão do app que gravou esta entrada no cache (a embutida usa a do app atual). */
  appVersao: string;
}

export interface VitrineDeps {
  fetchFn: (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; text: () => Promise<string> }>;
  lerCache: () => string | null;
  gravarCache: (v: string) => void;
  appVersao: string;
  urlEmbutida: string;
  urlRemota: string;
  timeoutMs: number;
}

declare const __APP_VERSION__: string;

export function vitrineDepsPadrao(): VitrineDeps {
  return {
    fetchFn: (url, init) => fetch(url, init),
    lerCache: () => safeGet(VITRINE_CACHE_KEY),
    gravarCache: (v) => safeSet(VITRINE_CACHE_KEY, v),
    appVersao: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0',
    urlEmbutida: new URL('modelos/casa-vitrine.hestia.json', location.href).href,
    urlRemota: VITRINE_URL_REMOTA,
    timeoutMs: VITRINE_TIMEOUT_MS,
  };
}

interface Valido {
  projeto: Project;
  schema: number;
  revisao: number;
}

/** Valida um texto: JSON, formato não mais novo que o do app e `migrateProject` sem erro. Devolve null se recusado. */
export function validarModelo(texto: string): Valido | null {
  try {
    const raw = JSON.parse(texto) as unknown;
    if (!raw || typeof raw !== 'object') return null;
    const o = raw as Record<string, unknown>;
    const schema = o.schemaVersion;
    if (typeof schema !== 'number' || !Number.isFinite(schema) || schema > SCHEMA_VERSION) return null;
    const projeto = migrateProject(raw);
    const revisao = typeof o.modeloRevisao === 'number' && Number.isFinite(o.modeloRevisao) ? o.modeloRevisao : 0;
    return { projeto, schema, revisao };
  } catch {
    return null;
  }
}

function lerEntradaCache(deps: VitrineDeps): { v: Valido; appVersao: string } | null {
  try {
    const bruto = deps.lerCache();
    if (!bruto) return null;
    const e = JSON.parse(bruto) as Partial<VitrineEntrada>;
    if (typeof e.texto !== 'string' || typeof e.appVersao !== 'string') return null;
    const v = validarModelo(e.texto);
    return v ? { v, appVersao: e.appVersao } : null;
  } catch {
    return null;
  }
}

/**
 * Escolhe a mais nova entre a embutida e a do cache: maior versão de formato, depois maior `modeloRevisao`; em empate,
 * o cache só vale se foi gravado por esta mesma versão do app (depois de uma atualização do app a embutida é a mais
 * recente até o próximo download).
 */
export function escolherMaisNova(
  embutida: Valido | null,
  cache: { v: Valido; appVersao: string } | null,
  appVersao: string,
): Project | null {
  if (!cache) return embutida?.projeto ?? null;
  if (!embutida) return cache.v.projeto;
  if (cache.v.schema !== embutida.schema) return (cache.v.schema > embutida.schema ? cache.v : embutida).projeto;
  if (cache.v.revisao !== embutida.revisao) return (cache.v.revisao > embutida.revisao ? cache.v : embutida).projeto;
  return (cache.appVersao === appVersao ? cache.v : embutida).projeto;
}

async function buscarTexto(deps: VitrineDeps, url: string, timeoutMs: number): Promise<string | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await Promise.race([
      deps.fetchFn(url, { signal: ctl.signal }),
      new Promise<never>((_, rej) => ctl.signal.addEventListener('abort', () => rej(new Error('timeout')))),
    ]);
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Tenta baixar a versão do GitHub e guardá-la no cache se for aceitável. Nunca lança; devolve se atualizou. */
export async function atualizarModeloVitrine(deps: VitrineDeps = vitrineDepsPadrao()): Promise<boolean> {
  try {
    const texto = await buscarTexto(deps, deps.urlRemota, deps.timeoutMs);
    if (texto === null || !validarModelo(texto)) return false;
    const entrada: VitrineEntrada = { texto, appVersao: deps.appVersao };
    deps.gravarCache(JSON.stringify(entrada));
    return true;
  } catch {
    return false;
  }
}

/** Projeto da Casa vitrine: o mais novo entre a cópia embutida e o cache. Lança só se nem a embutida puder ser lida. */
export async function carregarModeloVitrine(deps: VitrineDeps = vitrineDepsPadrao()): Promise<Project> {
  const texto = await buscarTexto(deps, deps.urlEmbutida, 15000);
  const embutida = texto === null ? null : validarModelo(texto);
  const p = escolherMaisNova(embutida, lerEntradaCache(deps), deps.appVersao);
  if (!p) throw new Error('Modelo Casa vitrine indisponível');
  return p;
}

/**
 * Modelo "Casa vitrine com estrutura" (`modelos/casa-vitrine-estrutural.hestia.json`): a mesma casa com a disciplina de
 * estrutura, as plantas de formas e as pranchas de detalhamento. Só a cópia embutida (sem download nem cache).
 */
export async function carregarModeloVitrineEstrutural(deps: Pick<VitrineDeps, 'fetchFn'> = { fetchFn: (url, init) => fetch(url, init) }): Promise<Project> {
  const url = new URL('modelos/casa-vitrine-estrutural.hestia.json', location.href).href;
  const texto = await buscarTexto({ ...vitrineDepsPadrao(), ...deps }, url, 30000);
  const v = texto === null ? null : validarModelo(texto);
  if (!v) throw new Error('Modelo Casa vitrine com estrutura indisponível');
  return v.projeto;
}
