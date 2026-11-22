/**
 * Ponte das texturas do catálogo para o sidecar nativo (W8).
 *
 * O contrato de cena nunca leva bytes (`CONTRATO-CENA §2.4/§3.5`): o catálogo entrega `uri` `https://`
 * e um `hash` que é ETag, não BLAKE3. Esta função baixa cada textura de um host autorizado, grava em
 * `<app_cache_dir>/texturas` pelo comando `render_gravar_textura` (o único caminho de escrita do app)
 * e reescreve `uri` para o nome relativo e `hash` para o BLAKE3 devolvido pelo Rust.
 *
 * É pura em relação ao editor e tolerante a falha: textura que não baixa/grava sai do conteúdo, o
 * material fica no fator de cor e um aviso é emitido. Nada lança para a UI. O web/WASM fica congelado:
 * quem chama só usa esta ponte no desktop.
 */

import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { URL_CATALOGO, URL_TEXTURAS } from '../../editor/texturasOnline.ts';

/** Teto do download e do comando de gravação (32 MiB, o mesmo do `render_gravar_textura`). */
export const TEXTURA_LIMITE_BYTES = 32 * 1024 * 1024;
/** Timeout de cada download: a cena não pode ficar esperando rede indefinidamente. */
export const TEXTURA_TIMEOUT_MS = 20_000;

/** Resposta mínima do `fetch` usada aqui (injetável no teste; o `fetch` do navegador atende). */
export interface RespostaTextura {
  ok: boolean;
  status: number;
  headers?: { get(nome: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type FetchTexturasLocais = (url: string, init?: { signal?: AbortSignal }) => Promise<RespostaTextura>;

export interface TexturaGravada {
  caminho: string;
  blake3: string;
}

export interface DependenciasTexturasLocais {
  /** Download; default = `fetch` global. */
  fetch?: FetchTexturasLocais;
  /** Gravação no cache do app; default = comando Tauri `render_gravar_textura`. */
  gravarTextura?: (nome: string, bytes: Uint8Array) => Promise<TexturaGravada>;
  /** Aviso para a UI/log; default = `console.warn`. */
  aviso?: (mensagem: string) => void;
  /** Timeout do download em ms (teste); default = {@link TEXTURA_TIMEOUT_MS}. */
  timeoutMs?: number;
}

/** O conteúdo mínimo da cena que a ponte reescreve (`SceneContent` e `SceneSnapshot` servem). */
export interface ConteudoComTexturas {
  textures: SceneTexture[];
  materials: SceneMaterial[];
}

/** Hosts do catálogo: só o bucket público e a pasta do GitHub Pages. Qualquer outro é recusado. */
const HOSTS_PERMITIDOS = new Set([new URL(URL_TEXTURAS).host, new URL(URL_CATALOGO).host]);

/** Cache da sessão por `textureId + etag`: a mesma textura não é baixada nem gravada duas vezes. */
const cache = new Map<string, { nome: string; blake3: string }>();

/** Só teste/base trocada: esquece o cache em memória. */
export function esquecerCacheTexturasLocais(): void {
  cache.clear();
}

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

function invokeDoTauri(): Invoke | null {
  const janela = globalThis as {
    __TAURI__?: { core?: { invoke?: Invoke } };
    __TAURI_INTERNALS__?: { invoke?: Invoke };
  };
  const invoke = janela.__TAURI__?.core?.invoke ?? janela.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

/**
 * Grava no cache do app pelo comando Tauri. Os bytes vão como `number[]` porque o IPC do Tauri 2
 * serializa os argumentos em JSON; nenhum byte de imagem volta pelo comando (só caminho + BLAKE3).
 */
export async function gravarTexturaNoDesktop(nome: string, bytes: Uint8Array): Promise<TexturaGravada> {
  const invoke = invokeDoTauri();
  if (!invoke) throw new Error('gravar textura exige o app desktop');
  const resposta = await invoke('render_gravar_textura', { nome, bytes: Array.from(bytes) });
  if (!resposta || typeof resposta !== 'object') throw new Error('render_gravar_textura sem resposta');
  const gravada = resposta as Partial<TexturaGravada>;
  if (typeof gravada.caminho !== 'string' || typeof gravada.blake3 !== 'string' || gravada.blake3 === '') {
    throw new Error('render_gravar_textura não devolveu caminho/blake3');
  }
  return { caminho: gravada.caminho, blake3: gravada.blake3 };
}

/** Extensão do arquivo a partir do `mime` do contrato e, se faltar, da `uri`. */
function extensaoDaTextura(texture: SceneTexture): 'png' | 'jpg' {
  if (/png/i.test(texture.mime)) return 'png';
  if (/jpe?g/i.test(texture.mime)) return 'jpg';
  const caminho = texture.uri.split('?')[0]?.toLowerCase() ?? '';
  return caminho.endsWith('.png') ? 'png' : 'jpg';
}

/**
 * Nome estável e seguro para o comando: `<textureId sanitizado>.jpg|png`, no alfabeto aceito pelo
 * Rust (`[A-Za-z0-9._-]{1,120}`). `:` do catálogo (`Bricks003:color`) vira `_`.
 */
export function nomeDaTexturaLocal(texture: SceneTexture): string {
  const base = texture.id
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^[._-]+/, '')
    .slice(0, 116)
    .replace(/[._-]+$/, '') || 'textura';
  return `${base}.${extensaoDaTextura(texture)}`;
}

function mensagemDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

async function baixarEGravar(
  texture: SceneTexture,
  deps: Required<Pick<DependenciasTexturasLocais, 'fetch' | 'gravarTextura' | 'aviso' | 'timeoutMs'>>,
): Promise<{ uri: string; hash: string } | null> {
  const chave = `${texture.id}\u0000${texture.hash}`;
  const emCache = cache.get(chave);
  if (emCache) return { uri: emCache.nome, hash: emCache.blake3 };

  let url: URL;
  try {
    url = new URL(texture.uri);
  } catch {
    deps.aviso(`textura ${texture.id}: uri inválida (${texture.uri})`);
    return null;
  }
  if (url.protocol !== 'https:' || !HOSTS_PERMITIDOS.has(url.host)) {
    deps.aviso(`textura ${texture.id}: host ${url.host} fora da lista do catálogo`);
    return null;
  }

  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), deps.timeoutMs);
  try {
    const resposta = await deps.fetch(texture.uri, { signal: controle.signal });
    if (!resposta.ok) {
      deps.aviso(`textura ${texture.id}: HTTP ${resposta.status}`);
      return null;
    }
    const declarado = Number(resposta.headers?.get?.('content-length') ?? Number.NaN);
    if (Number.isFinite(declarado) && declarado > TEXTURA_LIMITE_BYTES) {
      deps.aviso(`textura ${texture.id}: ${declarado} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
      return null;
    }
    const buffer = await resposta.arrayBuffer();
    if (buffer.byteLength > TEXTURA_LIMITE_BYTES) {
      deps.aviso(`textura ${texture.id}: ${buffer.byteLength} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
      return null;
    }
    const nome = nomeDaTexturaLocal(texture);
    const gravada = await deps.gravarTextura(nome, new Uint8Array(buffer));
    cache.set(chave, { nome, blake3: gravada.blake3 });
    return { uri: nome, hash: gravada.blake3 };
  } catch (erro) {
    deps.aviso(`textura ${texture.id} indisponível: ${mensagemDoErro(erro)}`);
    return null;
  } finally {
    clearTimeout(temporizador);
  }
}

/**
 * Baixa/grava as texturas `https://` do conteúdo e devolve uma cópia com `uri` relativa e `hash`
 * BLAKE3. Sem textura `https://` devolve o próprio objeto (regressão do comportamento atual).
 * Textura que falha some do conteúdo e do material; nunca lança.
 */
export async function prepararTexturasParaSidecar<T extends ConteudoComTexturas>(
  conteudo: T,
  deps: DependenciasTexturasLocais = {},
): Promise<T> {
  const remotas = conteudo.textures.filter((texture) => /^[a-z][a-z0-9+.-]*:\/\//i.test(texture.uri));
  if (remotas.length === 0) return conteudo;

  const resolvidas: Required<Pick<DependenciasTexturasLocais, 'fetch' | 'gravarTextura' | 'aviso' | 'timeoutMs'>> = {
    fetch: deps.fetch ?? ((url, init) => fetch(url, init) as unknown as Promise<RespostaTextura>),
    gravarTextura: deps.gravarTextura ?? gravarTexturaNoDesktop,
    aviso: deps.aviso ?? ((mensagem) => globalThis.console?.warn?.(`[render] ${mensagem}`)),
    timeoutMs: deps.timeoutMs ?? TEXTURA_TIMEOUT_MS,
  };

  const trocas = new Map<string, { uri: string; hash: string }>();
  const falharam = new Set<string>();
  for (const texture of remotas) {
    const resolvida = await baixarEGravar(texture, resolvidas);
    if (resolvida) trocas.set(texture.id, resolvida);
    else falharam.add(texture.id);
  }

  const textures = conteudo.textures
    .filter((texture) => !falharam.has(texture.id))
    .map((texture) => {
      const troca = trocas.get(texture.id);
      return troca ? { ...texture, uri: troca.uri, hash: troca.hash } : texture;
    });
  const materials = conteudo.materials.map((material): SceneMaterial => {
    if (!material.textures?.length) return material;
    const restantes = material.textures.filter((texture) => !falharam.has(texture.textureId));
    if (restantes.length === material.textures.length) return material;
    if (restantes.length > 0) return { ...material, textures: restantes };
    // Sem nenhuma textura válida: o material cai no fator de cor (`color`) e o mapping sai junto.
    const { textures: _textures, textureMapping: _mapping, ...semTextura } = material;
    return semTextura;
  });
  return { ...conteudo, textures, materials };
}
