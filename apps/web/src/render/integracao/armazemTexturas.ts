/**
 * Armazém único de texturas do render (MATERIAL-UNICO §3, B3.2).
 *
 * Uma textura é identificada pelo **conteúdo**, não pelo material: catálogo por `textureId + ETag`, embutida por SHA-256
 * do arquivo e (B3.5) procedural por receita + versão do gerador. O valor guardado é `{ nome, blake3 }`: o nome relativo
 * que vai na `uri` do contrato (o mesmo de hoje) e o BLAKE3 devolvido pelo comando de gravação. Dois ids com os mesmos
 * bytes compartilham o arquivo pelo índice `blake3 → nome`.
 *
 * A gravação é uma só (`gravarTexturaNoDesktop`): o comando Tauri `render_gravar_textura` é o único caminho de escrita.
 */

import { furnitureTextureBytes, type FurnitureTexture, type Project } from '@hestia/model';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { URL_CATALOGO, URL_TEXTURAS } from '../../editor/texturasOnline.ts';
import { nomeTexturaDeBloco } from '../../plugins/sceneBlocos.ts';
import {
  ehHashProvisorioDeProcedural,
  nomeTexturaProcedural,
  PREFIXO_ID_PROCEDURAL,
  receitaDoHashProvisorio,
} from '../../plugins/sceneTexturas.ts';
import { avisarUmaVez, esquecerAvisosDeTextura, type AvisoTextura } from './avisosTextura.ts';
import { TEXTURA_LIMITE_BYTES, TEXTURA_TIMEOUT_MS } from './limitesTextura.ts';
import { gerarPngProcedural, type DecodificadorWebp } from './proceduraisParaPng.ts';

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
export function lembrarTextura(chave: ChaveDeArmazem, valor: TexturaNoArmazem): void {
  armazem.set(chave, valor);
  if (!porBlake3.has(valor.blake3)) porBlake3.set(valor.blake3, valor.nome);
}

/** Esquece o armazém inteiro (sessão/projeto novo). */
export function esquecerArmazemTexturas(): void {
  armazem.clear();
  porBlake3.clear();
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

/**
 * Grava no cache do app pelo comando Tauri. Os bytes vão como `number[]` porque o IPC do Tauri 2 serializa os argumentos
 * em JSON; nenhum byte de imagem volta pelo comando (só caminho + BLAKE3). É o único gravador do render.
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
): Promise<TexturaNoArmazem> {
  const jaGravada = armazem.get(chave);
  if (jaGravada) return jaGravada;
  const resposta = await gravar(nome, bytes);
  const existente = porBlake3.get(resposta.blake3);
  const final = { nome: existente ?? nome, blake3: resposta.blake3 };
  if (!existente) porBlake3.set(resposta.blake3, nome);
  armazem.set(chave, final);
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
}

/** Textura embutida já gravada no cache do app (o que `buildSceneContent` consome). */
export interface TexturaLocalDeBloco {
  /** Nome relativo ao cache de texturas. */
  uri: string;
  /** BLAKE3 dos bytes do arquivo (`blake3:<hex>`), devolvido por `render_gravar_textura`. */
  hash: string;
}

/** Hosts do catálogo: só o bucket público e a pasta do GitHub Pages. Qualquer outro é recusado. */
const HOSTS_PERMITIDOS = new Set([new URL(URL_TEXTURAS).host, new URL(URL_CATALOGO).host]);

/** Hosts calculados uma vez por módulo (a URL pode mudar só entre execuções, nunca em produção). */
const PREFIXO_ID_BLOCO = 'bloco-';
const PREFIXO_HASH_BLOCO = 'sha256:';

function mensagemDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

function remota(texture: SceneTexture): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(texture.uri);
}

function pendenteDeBloco(texture: SceneTexture): boolean {
  return texture.id.startsWith(PREFIXO_ID_BLOCO) && texture.hash.startsWith(PREFIXO_HASH_BLOCO);
}

/** A cena tem textura de bloco ainda sem gravação (hash provisório)? */
export function temTexturaDeBlocoPendente(conteudo: ConteudoComTexturas): boolean {
  return conteudo.textures.some(pendenteDeBloco);
}

/** Textura procedural (`proc-…`, `proc:<receita>@<versão>`) ainda sem o PNG gravado? */
function pendenteDeProcedural(texture: SceneTexture): boolean {
  return texture.id.startsWith(PREFIXO_ID_PROCEDURAL) && ehHashProvisorioDeProcedural(texture.hash);
}

/** A cena tem textura procedural ainda sem materialização (B3.5)? */
export function temTexturaProceduralPendente(conteudo: ConteudoComTexturas): boolean {
  return conteudo.textures.some(pendenteDeProcedural);
}

/** Hash do contrato para uma textura gravada: `blake3:<hex>` (o `render_gravar_textura` pode já devolver o prefixo). */
function hashDoContrato(blake3: string): string {
  return `blake3:${blake3.replace(/^blake3:/, '')}`;
}

/** Nome antigo do hash de bloco (mesma regra). */
const hashDeBloco = hashDoContrato;

/** Resolver do `buildSceneContent`: a textura de bloco já gravada, se houver. */
export function texturaLocalDeBloco(sha256: string): TexturaLocalDeBloco | undefined {
  const guardada = texturaNoArmazem(chaveDaEmbutida(sha256));
  return guardada ? { uri: guardada.nome, hash: hashDeBloco(guardada.blake3) } : undefined;
}

/** Só teste/troca de projeto: esquece as texturas embutidas e os avisos da sessão. */
export function esquecerTexturasDeBlocos(): void {
  esquecerTexturasEmbutidas();
  esquecerAvisosDeTextura();
}

/**
 * Emite o aviso estruturado uma única vez por (código, textura, material) na sessão; texto em `console.warn` por padrão.
 */
export function avisoDeTexturaDeBloco(
  aviso: AvisoTextura,
  saida: (a: AvisoTextura) => void = (a) => globalThis.console?.warn?.(`[render] textura de bloco ${a.codigo}: ${a.detalhe}`, a),
): void {
  avisarUmaVez(aviso, saida);
}

/** Nome estável e seguro para o comando: `<textureId sanitizado>.jpg|png`, no alfabeto aceito pelo Rust. */
export function nomeDaTexturaLocal(texture: SceneTexture): string {
  const base =
    texture.id
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/\.{2,}/g, '_')
      .replace(/^[._-]+/, '')
      .slice(0, 116)
      .replace(/[._-]+$/, '') || 'textura';
  return `${base}.${extensaoDaTextura(texture)}`;
}

/** Extensão do arquivo a partir do `mime` do contrato e, se faltar, da `uri`. */
function extensaoDaTextura(texture: SceneTexture): 'png' | 'jpg' {
  if (/png/i.test(texture.mime)) return 'png';
  if (/jpe?g/i.test(texture.mime)) return 'jpg';
  const caminho = texture.uri.split('?')[0]?.toLowerCase() ?? '';
  return caminho.endsWith('.png') ? 'png' : 'jpg';
}

/** Cor do material de um bloco: a do `Material` do projeto ou, sem ele, a do material do asset. */
function corDoMaterialDeBloco(project: Project, id: string): string | undefined {
  const doProjeto = project.materials[id]?.color;
  if (doProjeto) return doProjeto;
  for (const asset of Object.values(project.furniture?.assets ?? {})) for (const m of asset.materials) if (m.id === id) return m.color;
  return undefined;
}

function texturasDoProjeto(project: Project): Map<string, FurnitureTexture> {
  const out = new Map<string, FurnitureTexture>();
  for (const asset of Object.values(project.furniture?.assets ?? {})) for (const t of asset.textures) out.set(t.sha256.toLowerCase(), t);
  return out;
}

/** Material do contrato que usa uma textura (sem o sufixo `#ds`/`#nu`). */
function materialDaTextura(conteudo: ConteudoComTexturas, textureId: string): string | undefined {
  return conteudo.materials.find((m) => m.textures?.some((t) => t.textureId === textureId))?.id.split('#')[0];
}

function emitirAviso(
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

/** Textura do catálogo já no armazém, baixada e gravada, ou `null` com o aviso emitido. */
async function baixarEGravarDoCatalogo(
  conteudo: ConteudoComTexturas,
  texture: SceneTexture,
  deps: Required<Pick<DependenciasTexturas, 'fetch' | 'gravarTextura' | 'aviso' | 'timeoutMs'>> & Pick<DependenciasTexturas, 'avisoEstruturado'>,
): Promise<{ uri: string; hash: string } | null> {
  const chave = chaveDoCatalogo(texture.id, texture.hash);
  const emCache = texturaNoArmazem(chave);
  if (emCache) return { uri: emCache.nome, hash: emCache.blake3 };

  let url: URL;
  try {
    url = new URL(texture.uri);
  } catch {
    emitirAviso(conteudo, deps, 'uri_invalida', texture.id, `textura ${texture.id}: uri inválida (${texture.uri})`);
    return null;
  }
  if (url.protocol !== 'https:' || !HOSTS_PERMITIDOS.has(url.host)) {
    emitirAviso(conteudo, deps, 'host_nao_permitido', texture.id, `textura ${texture.id}: host ${url.host} fora da lista do catálogo`);
    return null;
  }

  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), deps.timeoutMs);
  try {
    const resposta = await deps.fetch(texture.uri, { signal: controle.signal });
    if (!resposta.ok) {
      emitirAviso(conteudo, deps, 'http_erro', texture.id, `textura ${texture.id}: HTTP ${resposta.status}`);
      return null;
    }
    const declarado = Number(resposta.headers?.get?.('content-length') ?? Number.NaN);
    if (Number.isFinite(declarado) && declarado > TEXTURA_LIMITE_BYTES) {
      emitirAviso(conteudo, deps, 'acima_do_limite', texture.id, `textura ${texture.id}: ${declarado} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
      return null;
    }
    const buffer = await resposta.arrayBuffer();
    if (buffer.byteLength > TEXTURA_LIMITE_BYTES) {
      emitirAviso(conteudo, deps, 'acima_do_limite', texture.id, `textura ${texture.id}: ${buffer.byteLength} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
      return null;
    }
    const nome = nomeDaTexturaLocal(texture);
    const gravada = await gravarNoArmazem(chave, nome, new Uint8Array(buffer), deps.gravarTextura);
    return { uri: gravada.nome, hash: gravada.blake3 };
  } catch (erro) {
    emitirAviso(conteudo, deps, 'download_falhou', texture.id, `textura ${texture.id} indisponível: ${mensagemDoErro(erro)}`);
    return null;
  } finally {
    clearTimeout(temporizador);
  }
}

/** Passo do catálogo: baixa/grava as texturas `https://` e reescreve `uri`/`hash`. Sem remota devolve o próprio objeto. */
async function prepararTexturasDoCatalogo<T extends ConteudoComTexturas>(conteudo: T, deps: DependenciasTexturas): Promise<T> {
  const remotas = conteudo.textures.filter(remota);
  if (remotas.length === 0) return conteudo;

  const resolvidas: Required<Pick<DependenciasTexturas, 'fetch' | 'gravarTextura' | 'aviso' | 'timeoutMs'>> &
    Pick<DependenciasTexturas, 'avisoEstruturado'> = {
    fetch: deps.fetch ?? ((url, init) => fetch(url, init) as unknown as Promise<RespostaTextura>),
    gravarTextura: deps.gravarTextura ?? gravarTexturaNoDesktop,
    aviso: deps.aviso ?? ((mensagem) => globalThis.console?.warn?.(`[render] ${mensagem}`)),
    timeoutMs: deps.timeoutMs ?? TEXTURA_TIMEOUT_MS,
    ...(deps.avisoEstruturado ? { avisoEstruturado: deps.avisoEstruturado } : {}),
  };

  const trocas = new Map<string, { uri: string; hash: string }>();
  const falharam = new Set<string>();
  for (const texture of remotas) {
    const resolvida = await baixarEGravarDoCatalogo(conteudo, texture, resolvidas);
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

/** Passo das embutidas: grava as texturas `bloco-…` pendentes e devolve `uri`/`hash` finais. Sem pendência, o próprio objeto. */
async function prepararTexturasEmbutidas<T extends ConteudoComTexturas>(conteudo: T, project: Project, deps: DependenciasTexturas): Promise<T> {
  if (!temTexturaDeBlocoPendente(conteudo)) return conteudo;
  const gravar = deps.gravarTextura ?? gravarTexturaNoDesktop;
  const resolvidas = {
    aviso: deps.aviso ?? ((mensagem: string) => globalThis.console?.warn?.(`[render] ${mensagem}`)),
    ...(deps.avisoEstruturado ? { avisoEstruturado: deps.avisoEstruturado } : {}),
  };
  const doProjeto = texturasDoProjeto(project);
  const trocas = new Map<string, { uri: string; hash: string }>();
  const falharam = new Set<string>();

  for (const textura of conteudo.textures) {
    if (!pendenteDeBloco(textura)) continue;
    const sha = textura.hash.slice(PREFIXO_HASH_BLOCO.length).toLowerCase();
    const pronta = texturaLocalDeBloco(sha);
    if (pronta) {
      trocas.set(textura.id, pronta);
      continue;
    }
    const origem = doProjeto.get(sha);
    if (!origem) {
      emitirAviso(conteudo, resolvidas, 'ausente_no_projeto', textura.id, `textura de bloco ${textura.id}: não está mais no projeto`);
      falharam.add(textura.id);
      continue;
    }
    try {
      if (origem.byteLength > TEXTURA_LIMITE_BYTES) throw new Error(`${origem.byteLength} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
      const bytes = furnitureTextureBytes(origem);
      if (bytes.byteLength > TEXTURA_LIMITE_BYTES) throw new Error(`${bytes.byteLength} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
      const nome = nomeTexturaDeBloco(origem);
      const gravada = await gravarNoArmazem(chaveDaEmbutida(sha), nome, bytes, gravar);
      const final = { uri: gravada.nome, hash: hashDeBloco(gravada.blake3) };
      trocas.set(textura.id, final);
    } catch (erro) {
      const acimaDoLimite = erro instanceof Error && /acima do limite/.test(erro.message);
      emitirAviso(
        conteudo,
        resolvidas,
        acimaDoLimite ? 'acima_do_limite' : 'gravacao_falhou',
        textura.id,
        `textura de bloco ${textura.id} indisponível: ${mensagemDoErro(erro)}`,
      );
      falharam.add(textura.id);
    }
  }

  const textures = conteudo.textures
    .filter((t) => !falharam.has(t.id))
    .map((t) => {
      const troca = trocas.get(t.id);
      return troca ? { ...t, uri: troca.uri, hash: troca.hash } : t;
    });
  const materials = conteudo.materials.map((material): SceneMaterial => {
    if (!material.textures?.some((t) => falharam.has(t.textureId))) return material;
    const restantes = material.textures.filter((t) => !falharam.has(t.textureId));
    if (restantes.length > 0) return { ...material, textures: restantes };
    const { textures: _textures, textureMapping: _mapping, uvSource: _uv, ...semTextura } = material;
    const cor = corDoMaterialDeBloco(project, material.id.split('#')[0] ?? '');
    return cor ? { ...semTextura, color: cor } : semTextura;
  });
  return { ...conteudo, textures, materials };
}

/**
 * Passo das procedurais (B3.5): gera o PNG determinístico da receita (`comp_*`, `proc:`, `basica:`), grava uma vez por
 * receita + versão do gerador e reescreve `uri`/`hash`. Sucesso neutraliza o tint (`#ffffff`, como o 3D faz com o mapa de
 * cor); falha remove a textura e o material fica com a cor — com aviso estruturado, sem lançar.
 */
async function prepararTexturasProcedurais<T extends ConteudoComTexturas>(conteudo: T, deps: DependenciasTexturas): Promise<T> {
  const pendentes = conteudo.textures.filter(pendenteDeProcedural);
  if (pendentes.length === 0) return conteudo;
  const gravar = deps.gravarTextura ?? gravarTexturaNoDesktop;
  const resolvidas = {
    aviso: deps.aviso ?? ((mensagem: string) => globalThis.console?.warn?.(`[render] ${mensagem}`)),
    ...(deps.avisoEstruturado ? { avisoEstruturado: deps.avisoEstruturado } : {}),
  };
  const ids = new Set(pendentes.map((t) => t.id));
  const trocas = new Map<string, { uri: string; hash: string }>();
  const falharam = new Set<string>();

  for (const textura of pendentes) {
    const info = receitaDoHashProvisorio(textura.hash);
    if (!info) {
      emitirAviso(conteudo, resolvidas, 'procedural_falhou', textura.id, `textura procedural ${textura.id}: hash provisório inválido (${textura.hash})`);
      falharam.add(textura.id);
      continue;
    }
    const chave = chaveDaProcedural(info.receita, info.versao);
    const emCache = texturaNoArmazem(chave);
    if (emCache) {
      trocas.set(textura.id, { uri: emCache.nome, hash: hashDoContrato(emCache.blake3) });
      continue;
    }
    const gerada = await gerarPngProcedural(info.receita, deps.decodificarWebp ? { decodificarWebp: deps.decodificarWebp } : {});
    if (!gerada.ok) {
      emitirAviso(conteudo, resolvidas, gerada.codigo, textura.id, gerada.detalhe);
      falharam.add(textura.id);
      continue;
    }
    try {
      const gravada = await gravarNoArmazem(chave, nomeTexturaProcedural(info.receita), gerada.bytes, gravar);
      trocas.set(textura.id, { uri: gravada.nome, hash: hashDoContrato(gravada.blake3) });
    } catch (erro) {
      emitirAviso(conteudo, resolvidas, 'gravacao_falhou', textura.id, `textura procedural ${textura.id} indisponível: ${mensagemDoErro(erro)}`);
      falharam.add(textura.id);
    }
  }

  const textures = conteudo.textures
    .filter((t) => !falharam.has(t.id))
    .map((t) => {
      const troca = trocas.get(t.id);
      return troca ? { ...t, uri: troca.uri, hash: troca.hash } : t;
    });
  const materials = conteudo.materials.map((material): SceneMaterial => {
    if (!material.textures?.some((t) => ids.has(t.textureId))) return material;
    const restantes = material.textures.filter((t) => !falharam.has(t.textureId));
    if (restantes.length === material.textures.length) {
      // O PNG já traz a cor do acabamento: tint neutro, como `usarMapa ? 0xffffff` no 3D.
      return material.color === '#ffffff' ? material : { ...material, color: '#ffffff' };
    }
    if (restantes.length > 0) return { ...material, textures: restantes };
    const { textures: _textures, textureMapping: _mapping, ...semTextura } = material;
    return semTextura;
  });
  return { ...conteudo, textures, materials };
}

/**
 * API única das pontes (B3.3/B3.5): procedurais (`comp_*`, `proc:`, `basica:`), embutidas dos blocos (`bloco-…`,
 * `sha256:` provisório) e catálogo (`https://` de host permitido). Idempotente: o que já está no armazém não gera, baixa
 * nem grava de novo; sem nada a preparar devolve o próprio objeto.
 */
export async function prepararTexturas<T extends ConteudoComTexturas>(
  conteudo: T,
  project: Project | null,
  deps: DependenciasTexturas = {},
): Promise<T> {
  const comProcedurais = await prepararTexturasProcedurais(conteudo, deps);
  const comBlocos = project ? await prepararTexturasEmbutidas(comProcedurais, project, deps) : comProcedurais;
  return prepararTexturasDoCatalogo(comBlocos, deps);
}

/** Converte canal sRGB de 8 bits (0..255) para luminância linear (0..1). */
export function srgbByteToLinear(byte: number): number {
  const c = Math.max(0, Math.min(255, byte)) / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Codifica matriz RGBA em ponto flutuante linear num arquivo `.hdr` RGBE sem compressão, compatível
 * diretamente com o decodificador do núcleo de renderização.
 */
export function encodeRgbeHdr(width: number, height: number, rgbaLinear: Float32Array): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('dimensões inválidas para HDRI');
  }
  const pixelCount = width * height;
  if (rgbaLinear.length < pixelCount * 4) {
    throw new Error('buffer RGBA insuficiente para HDRI');
  }
  const headerText = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`;
  const headerBytes = new TextEncoder().encode(headerText);
  const out = new Uint8Array(headerBytes.length + pixelCount * 4);
  out.set(headerBytes, 0);

  let dst = headerBytes.length;
  for (let i = 0; i < pixelCount; i += 1) {
    const src = i * 4;
    const r0 = rgbaLinear[src] ?? 0;
    const g0 = rgbaLinear[src + 1] ?? 0;
    const b0 = rgbaLinear[src + 2] ?? 0;
    const r = Math.max(0, Number.isFinite(r0) ? r0 : 0);
    const g = Math.max(0, Number.isFinite(g0) ? g0 : 0);
    const b = Math.max(0, Number.isFinite(b0) ? b0 : 0);
    const peak = Math.max(r, g, b);
    if (peak < 1e-32) {
      out[dst] = 0;
      out[dst + 1] = 0;
      out[dst + 2] = 0;
      out[dst + 3] = 0;
    } else {
      const exp = Math.floor(Math.log2(peak)) + 1;
      const scale = Math.pow(2, -exp) * 256;
      out[dst] = Math.min(255, Math.max(0, Math.floor(r * scale)));
      out[dst + 1] = Math.min(255, Math.max(0, Math.floor(g * scale)));
      out[dst + 2] = Math.min(255, Math.max(0, Math.floor(b * scale)));
      out[dst + 3] = Math.min(255, Math.max(0, exp + 128));
    }
    dst += 4;
  }
  return out;
}

/** Converte pixels sRGB de 8 bits (canvas `RGBA`) para bytes `.hdr` RGBE lineares. */
export function rgba8ToRgbeHdr(width: number, height: number, rgba8: Uint8ClampedArray): Uint8Array {
  const pixelCount = width * height;
  if (rgba8.length < pixelCount * 4) {
    throw new Error('buffer RGBA8 insuficiente para HDRI');
  }
  const linear = new Float32Array(pixelCount * 4);
  for (let i = 0; i < pixelCount; i += 1) {
    const o = i * 4;
    linear[o] = srgbByteToLinear(rgba8[o] ?? 0);
    linear[o + 1] = srgbByteToLinear(rgba8[o + 1] ?? 0);
    linear[o + 2] = srgbByteToLinear(rgba8[o + 2] ?? 0);
    linear[o + 3] = 1;
  }
  return encodeRgbeHdr(width, height, linear);
}

function nomeHdriSeguro(original: string, forHdrExt: boolean): string {
  const base = original.replace(/\.[a-z0-9]+$/i, '').toLowerCase();
  const slug = base.replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'panorama';
  const extOriginal = original.toLowerCase().endsWith('.exr') ? '.exr' : '.hdr';
  const ext = forHdrExt ? '.hdr' : extOriginal;
  return `hdri-${slug.slice(0, 48)}${ext}`;
}

/** Decodifica PNG/JPEG/WebP para pixels RGBA8 usando o ambiente DOM do navegador. */
async function decodificarImagemNavegador(file: File): Promise<{ width: number; height: number; rgba8: Uint8ClampedArray }> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    throw new Error('conversão de PNG/JPEG para HDRI requer o ambiente gráfico do aplicativo');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('contexto 2D indisponível para converter imagem HDRI');
    ctx.drawImage(bitmap, 0, 0);
    const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, rgba8: imgData.data };
  } finally {
    bitmap.close();
  }
}

/**
 * Grava um mapa 360 equiretangular no cache do desktop. Arquivos `.hdr`/`.exr` vão intactos; `.png`/`.jpg`
 * são convertidos no cliente para `.hdr` RGBE linear para manter o contrato do protocolo de renderização.
 */
export async function salvarHdriNoDesktop(
  file: File,
  gravar: GravadorDeTextura = gravarTexturaNoDesktop,
): Promise<{ file: string; hash: string }> {
  const lower = file.name.toLowerCase();
  const isNativeHdr = lower.endsWith('.hdr') || lower.endsWith('.exr');
  const isLdrPanorama = lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp');
  if (!isNativeHdr && !isLdrPanorama) {
    throw new Error('formato de HDRI não suportado (use .hdr, .exr, .png ou .jpg)');
  }

  let nome: string;
  let bytes: Uint8Array;
  if (isNativeHdr) {
    nome = nomeHdriSeguro(file.name, false);
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    nome = nomeHdriSeguro(file.name, true);
    const decoded = await decodificarImagemNavegador(file);
    bytes = rgba8ToRgbeHdr(decoded.width, decoded.height, decoded.rgba8);
  }
  const resposta = await gravar(nome, bytes);
  return { file: nome, hash: hashDoContrato(resposta.blake3) };
}
