/**
 * Base do armazém único de texturas do render: chaves por conteúdo, gravação única, índice `blake3 → nome`,
 * tipos das dependências e avisos estruturados uma vez por sessão.
 */

import { bytesToBase64 } from '@hestia/model';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { avisarUmaVez, type AvisoTextura } from './avisosTextura.ts';
import {
  carregarCacheTexturasPersistente,
  limparCacheTexturasPersistente,
  podarCacheTexturasPersistente,
  salvarRegistroCacheTextura,
} from './cacheTexturasPersistente.ts';
import type { DecodificadorWebp } from './proceduraisParaPng.ts';

/** Resposta mínima do `fetch` usada pelo catálogo (injetável no teste; o `fetch` do navegador atende). */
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

/** O conteúdo mínimo da cena que o armazém reescreve (`SceneContent` e `SceneSnapshot` servem). */
export interface ConteudoComTexturas {
  textures: SceneTexture[];
  materials: SceneMaterial[];
}

/** Chave de uma textura no armazém (o namespace diz de onde ela veio). */
export type ChaveDeArmazem = string;

/** Catálogo: o `textureId` do contrato + o ETag (o `hash` que o catálogo entrega, não o BLAKE3). */
export function chaveDoCatalogo(textureId: string, etag: string): ChaveDeArmazem {
  return `cat:${textureId}|${etag}`;
}

/** Bloco: os bytes moram no projeto; o SHA-256 do arquivo é a identidade. */
export function chaveDaEmbutida(sha256: string): ChaveDeArmazem {
  return `emb:${sha256.toLowerCase()}`;
}

/** Procedural (B3.5): a receita e a versão do gerador (mudar o gerador invalida o cache). */
export function chaveDaProcedural(receita: string, versaoGerador: string | number): ChaveDeArmazem {
  return `proc:${receita}@${versaoGerador}`;
}

/** Textura de vegetação empacotada no app (`/texturas-vegetacao/`): a própria uri identifica o arquivo. */
export function chaveDaVegetacao(uri: string): ChaveDeArmazem {
  return `veg:${uri}`;
}

/** Textura já gravada: o nome do arquivo no cache e o BLAKE3 dos bytes. */
export interface TexturaNoArmazem {
  nome: string;
  blake3: string;
}

/** Armazém da sessão, por chave de conteúdo. */
const armazem = new Map<ChaveDeArmazem, TexturaNoArmazem>();
/** Índice `blake3 → nome`: dois ids com os mesmos bytes apontam para o mesmo arquivo. */
const porBlake3 = new Map<string, string>();

/** Textura já gravada nesta sessão, se houver. */
export function texturaNoArmazem(chave: ChaveDeArmazem): TexturaNoArmazem | undefined {
  return armazem.get(chave);
}

/** Nome do arquivo já associado a um BLAKE3 (mesmos bytes gravados por outro id). */
export function nomePorBlake3(blake3: string): string | undefined {
  return porBlake3.get(blake3);
}

/** Registra uma textura já gravada sem passar pelo gravador (teste/procedural já em memória). */
export function lembrarTextura(chave: ChaveDeArmazem, valor: TexturaNoArmazem, persistir = false): void {
  armazem.set(chave, valor);
  if (!porBlake3.has(valor.blake3)) porBlake3.set(valor.blake3, valor.nome);
  if (persistir) {
    void salvarRegistroCacheTextura(chave, valor.nome, valor.blake3);
  }
}

/** Esquece o armazém inteiro (sessão/projeto novo). */
export function esquecerArmazemTexturas(): void {
  armazem.clear();
  emAndamento.clear();
  porBlake3.clear();
  hidratacaoPromessa = null;
}

/** Limpa também o cache persistente (IndexedDB). */
export async function esquecerCachePersistenteTexturas(): Promise<void> {
  await limparCacheTexturasPersistente();
  hidratacaoPromessa = null;
}

/** Esquece só o catálogo (base do catálogo trocada) e os procedurais: o que a ponte do catálogo guarda. */
export function esquecerTexturasDoCatalogo(): void {
  for (const chave of [...armazem.keys()]) if (chave.startsWith('cat:') || chave.startsWith('proc:')) armazem.delete(chave);
}

/** Esquece só as embutidas dos blocos (projeto trocado). */
export function esquecerTexturasEmbutidas(): void {
  for (const chave of [...armazem.keys()]) if (chave.startsWith('emb:')) armazem.delete(chave);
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

let filaIpcTextura: Promise<void> = Promise.resolve();

/**
 * Grava no cache do app pelo comando Tauri. Os argumentos viajam em JSON: em base64 a imagem ocupa cerca de um terço do que
 * ocuparia como `number[]`, e a interface não para montando uma lista de milhões de números; nenhum byte de imagem volta pelo comando (só caminho + BLAKE3). É o único gravador do render.
 * Enfileira 1 envio grande por vez com pequeno yield para evitar picos simultâneos de dezenas de MB no heap/GC do webview.
 */
export async function gravarTexturaBase64NoDesktop(nome: string, dadosBase64: string): Promise<TexturaGravada> {
  const invoke = invokeDoTauri();
  if (!invoke) throw new Error('gravar textura exige o app desktop');
  const executar = async (): Promise<TexturaGravada> => {
    const resposta = await invoke('render_gravar_textura', { nome, dados: dadosBase64 });
    if (!resposta || typeof resposta !== 'object') throw new Error('render_gravar_textura sem resposta');
    const gravada = resposta as Partial<TexturaGravada>;
    if (typeof gravada.caminho !== 'string' || typeof gravada.blake3 !== 'string' || gravada.blake3 === '') {
      throw new Error('render_gravar_textura não devolveu caminho/blake3');
    }
    if (dadosBase64.length > 512 * 1024) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    return { caminho: gravada.caminho, blake3: gravada.blake3 };
  };
  const anterior = filaIpcTextura;
  let liberar!: () => void;
  filaIpcTextura = new Promise<void>((r) => {
    liberar = r;
  });
  await anterior;
  try {
    return await executar();
  } finally {
    liberar();
  }
}

export async function gravarTexturaNoDesktop(nome: string, bytes: Uint8Array): Promise<TexturaGravada> {
  return gravarTexturaBase64NoDesktop(nome, bytesToBase64(bytes));
}

/** Verifica em lote quais nomes ainda existem no disco do cache de texturas do app desktop (mapa nome -> blake3). */
export async function verificarTexturasNoDesktop(nomes: readonly string[]): Promise<Record<string, string>> {
  const invoke = invokeDoTauri();
  if (!invoke || nomes.length === 0) return {};
  try {
    const resp = await invoke('render_verificar_texturas', { nomes: [...nomes] });
    if (!resp || typeof resp !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(resp as Record<string, unknown>)) {
      if (typeof v === 'string' && v.length > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

let hidratacaoPromessa: Promise<number> | null = null;

/**
 * Restaura metadados do IndexedDB para a memória, aceitando apenas entradas confirmadas no disco pelo desktop.
 * Seguro de chamar várias vezes: roda uma vez por sessão.
 */
export function hidratarArmazemPersistente(): Promise<number> {
  if (hidratacaoPromessa) return hidratacaoPromessa;
  hidratacaoPromessa = (async () => {
    if (!invokeDoTauri()) return 0;
    const registros = await carregarCacheTexturasPersistente();
    if (registros.length === 0) return 0;
    const nomes = [...new Set(registros.map((r) => r.nome))];
    const emDisco = await verificarTexturasNoDesktop(nomes);
    let restauradas = 0;
    for (const r of registros) {
      const hashDisco = emDisco[r.nome];
      if (!hashDisco || hashDisco !== r.blake3) continue;
      if (!armazem.has(r.chave)) {
        armazem.set(r.chave, { nome: r.nome, blake3: r.blake3 });
        if (!porBlake3.has(r.blake3)) porBlake3.set(r.blake3, r.nome);
        restauradas += 1;
      }
    }
    return restauradas;
  })();
  return hidratacaoPromessa;
}

/** Gravador injetável (teste ou comando do desktop). */
export type GravadorDeTextura = (nome: string, bytes: Uint8Array) => Promise<TexturaGravada>;

/**
 * Grava uma chave nova uma única vez e a registra. Se o BLAKE3 já tem nome no índice (outro id, mesmos bytes), a chave
 * nova aponta para o arquivo existente. Chave já no armazém não grava de novo.
 */
export async function gravarNoArmazem(
  chave: ChaveDeArmazem,
  nome: string,
  bytes: Uint8Array,
  gravar: GravadorDeTextura = gravarTexturaNoDesktop,
  blake3Conhecido?: string,
  base64Conhecido?: string,
): Promise<TexturaNoArmazem> {
  const jaGravada = armazem.get(chave);
  if (jaGravada) return jaGravada;
  // Deduplicação instantânea por conteúdo: se o worker já calculou o BLAKE3 e esse arquivo já está gravado,
  // evita completamente reenviar base64 por IPC!
  if (blake3Conhecido) {
    const existenteNome = porBlake3.get(blake3Conhecido);
    if (existenteNome) {
      const final = { nome: existenteNome, blake3: blake3Conhecido };
      armazem.set(chave, final);
      if (gravar === gravarTexturaNoDesktop) void salvarRegistroCacheTextura(chave, final.nome, final.blake3);
      return final;
    }
  }
  return umaPorVez(chave, () => gravarChaveNova(chave, nome, bytes, gravar, base64Conhecido));
}

/** Produções em andamento por chave: preparações simultâneas (pré-aquecimento, abertura, edição) dividem o mesmo trabalho. */
const emAndamento = new Map<string, Promise<unknown>>();

export function umaPorVez<T>(chave: string, produzir: () => Promise<T>): Promise<T> {
  const atual = emAndamento.get(chave) as Promise<T> | undefined;
  if (atual) return atual;
  const nova = produzir().finally(() => { if (emAndamento.get(chave) === nova) emAndamento.delete(chave); });
  emAndamento.set(chave, nova);
  return nova;
}

async function gravarChaveNova(
  chave: ChaveDeArmazem,
  nome: string,
  bytes: Uint8Array,
  gravar: GravadorDeTextura,
  base64Conhecido?: string,
): Promise<TexturaNoArmazem> {
  const resposta =
    gravar === gravarTexturaNoDesktop && base64Conhecido
      ? await gravarTexturaBase64NoDesktop(nome, base64Conhecido)
      : await gravar(nome, bytes);
  const existente = porBlake3.get(resposta.blake3);
  const final = { nome: existente ?? nome, blake3: resposta.blake3 };
  if (!existente) porBlake3.set(resposta.blake3, nome);
  armazem.set(chave, final);
  if (gravar === gravarTexturaNoDesktop) {
    void salvarRegistroCacheTextura(chave, final.nome, final.blake3).then(() => podarCacheTexturasPersistente());
  }
  return final;
}

/** Dependências da preparação única (todas injetáveis no teste; defaults = desktop/`fetch`/`console.warn`). */
export interface DependenciasTexturas {
  /** Download do catálogo; default = `fetch` global. */
  fetch?: FetchTexturasLocais;
  /** Gravação no cache do app; default = comando Tauri `render_gravar_textura`. */
  gravarTextura?: GravadorDeTextura;
  /** Aviso em texto para a UI/log; default = `console.warn`. */
  aviso?: (mensagem: string) => void;
  /** O mesmo aviso, estruturado (código, textura, material); chamado junto com `aviso`, uma vez por sessão. */
  avisoEstruturado?: (aviso: AvisoTextura) => void;
  /** Timeout do download em ms (teste); default = `TEXTURA_TIMEOUT_MS`. */
  timeoutMs?: number;
  /**
   * Decodificador de `.webp` (`basica:`) injetável: só o webview decodifica; em node/teste sem ele a receita falha e o
   * material fica na cor, com aviso estruturado.
   */
  decodificarWebp?: DecodificadorWebp;
  /** Sinal de cancelamento (fechar view / trocar projeto). */
  signal?: AbortSignal;
  /** Quantidade máxima de texturas por lote incremental publicado via `aoLote` / `parcial`. */
  tamanhoLote?: number;
  /** Callback incremental chamado a cada pequeno grupo de texturas prontas. */
  aoLote?: (conteudo: ConteudoComTexturas) => void;
}

/** Textura embutida já gravada no cache do app (o que `buildSceneContent` consome). */
export interface TexturaLocalDeBloco {
  /** Nome relativo ao cache de texturas. */
  uri: string;
  /** BLAKE3 dos bytes do arquivo (`blake3:<hex>`), devolvido por `render_gravar_textura`. */
  hash: string;
}

/** Hash do contrato para uma textura gravada: `blake3:<hex>` (o `render_gravar_textura` pode já devolver o prefixo). */
export function hashDoContrato(blake3: string): string {
  return `blake3:${blake3.replace(/^blake3:/, '')}`;
}

export function mensagemDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/** Material do contrato que usa uma textura (sem o sufixo `#ds`/`#nu`). */
function materialDaTextura(conteudo: ConteudoComTexturas, textureId: string): string | undefined {
  return conteudo.materials.find((m) => m.textures?.some((t) => t.textureId === textureId))?.id.split('#')[0];
}

export function emitirAviso(
  conteudo: ConteudoComTexturas,
  deps: Required<Pick<DependenciasTexturas, 'aviso'>> & Pick<DependenciasTexturas, 'avisoEstruturado'>,
  codigo: AvisoTextura['codigo'],
  textureId: string,
  detalhe: string,
): void {
  const materialId = materialDaTextura(conteudo, textureId);
  const aviso: AvisoTextura = { codigo, textureId, ...(materialId ? { materialId } : {}), detalhe };
  avisarUmaVez(aviso, (a) => {
    deps.aviso(a.detalhe);
    try {
      deps.avisoEstruturado?.(a);
    } catch {
      // aviso nunca derruba a sessão
    }
  });
}
