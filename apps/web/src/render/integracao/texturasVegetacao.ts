/** Texturas locais de vegetação (`/texturas-vegetacao/...`): pendência, nome no cache e materialização. */

import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import {
  chaveDaVegetacao,
  emitirAviso,
  gravarNoArmazem,
  gravarTexturaNoDesktop,
  hashDoContrato,
  mensagemDoErro,
  texturaNoArmazem,
  type ConteudoComTexturas,
  type DependenciasTexturas,
  type RespostaTextura,
} from './armazemBase.ts';
import { TEXTURA_LIMITE_BYTES, TEXTURA_TIMEOUT_MS } from './limitesTextura.ts';
import { poolDeTexturas } from './texturaWorker.ts';

const PREFIXO_URI_VEGETACAO = 'texturas-vegetacao/';

/** Textura local de vegetação ainda com a uri pública e o hash descritivo (sem arquivo no cache do render). */
export function pendenteDeVegetacao(texture: SceneTexture): boolean {
  return texture.uri.startsWith(PREFIXO_URI_VEGETACAO) && texture.hash.startsWith('estudio:');
}

/** A cena tem textura de vegetação ainda sem materialização? */
export function temTexturaDeVegetacaoPendente(conteudo: ConteudoComTexturas): boolean {
  return conteudo.textures.some(pendenteDeVegetacao);
}

/** Nome seguro no cache de texturas para um arquivo local de vegetação (`veg_<arquivo>.<ext>`). */
export function nomeDaTexturaVegetacao(texture: SceneTexture): string {
  const arq = texture.uri.split('/').pop() ?? 'vegetacao';
  const ext = /png/i.test(texture.mime) || /\.png$/i.test(arq) ? 'png' : 'jpg';
  const base = arq
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 110) || 'vegetacao';
  return `veg_${base}.${ext}`;
}

function aplicarTrocasVegetacao<T extends ConteudoComTexturas>(
  conteudo: T,
  trocas: ReadonlyMap<string, { uri: string; hash: string }>,
  falharam: ReadonlySet<string>,
): T {
  const textures = conteudo.textures
    .filter((texture) => !falharam.has(texture.id))
    .map((texture) => {
      const troca = trocas.get(texture.id);
      return troca ? { ...texture, uri: troca.uri, hash: troca.hash } : texture;
    });
  const materials = conteudo.materials.map((material): SceneMaterial => {
    if (!material.textures?.some((t) => trocas.has(t.textureId) || falharam.has(t.textureId))) return material;
    const corDaImagem = material.textures.some((t) => t.slot === 'color' && trocas.has(t.textureId));
    const restantes = material.textures.filter((t) => !falharam.has(t.textureId));
    const base = corDaImagem && material.color !== '#ffffff' ? { ...material, color: '#ffffff' } : material;
    if (restantes.length === material.textures.length) return base;
    if (restantes.length > 0) return { ...base, textures: restantes };
    const { textures: _textures, textureMapping: _mapping, uvSource: _uv, ...semTextura } = base;
    return semTextura;
  });
  return { ...conteudo, textures, materials };
}

function resolverUrlVegetacao(raiz: string, uri: string): string {
  const caminho = `${raiz}/${uri}`;
  try {
    if (typeof location !== 'undefined' && location.href) return new URL(caminho, location.href).href;
  } catch { /* relativo */ }
  return caminho;
}

/**
 * Passo das texturas locais de vegetação (`/texturas-vegetacao/...`): baixa o arquivo empacotado no app (no pool de
 * workers quando não há `fetch` customizado), grava uma vez no cache do render e reescreve `uri`/`hash` para o nome
 * relativo + BLAKE3. Suporta cancelamento (`signal`) e publicação em lotes pequenos (`tamanhoLote`, `aoLote`).
 */
export async function prepararTexturasDaVegetacao<T extends ConteudoComTexturas>(conteudo: T, deps: DependenciasTexturas): Promise<T> {
  const pendentes = conteudo.textures.filter(pendenteDeVegetacao);
  if (pendentes.length === 0) return conteudo;
  const signal = deps.signal;
  if (signal?.aborted) return conteudo;
  const resolvidas: Required<Pick<DependenciasTexturas, 'fetch' | 'gravarTextura' | 'aviso' | 'timeoutMs'>> &
    Pick<DependenciasTexturas, 'avisoEstruturado'> = {
    fetch: deps.fetch ?? ((url, init) => fetch(url, init) as unknown as Promise<RespostaTextura>),
    gravarTextura: deps.gravarTextura ?? gravarTexturaNoDesktop,
    aviso: deps.aviso ?? ((mensagem) => globalThis.console?.warn?.(`[render] ${mensagem}`)),
    timeoutMs: deps.timeoutMs ?? TEXTURA_TIMEOUT_MS,
    ...(deps.avisoEstruturado ? { avisoEstruturado: deps.avisoEstruturado } : {}),
  };
  const usarWorker = !deps.fetch && poolDeTexturas().disponivel;
  const baseUrl = typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : '/';
  const raiz = baseUrl.replace(/\/+$/, '');
  const trocas = new Map<string, { uri: string; hash: string }>();
  const falharam = new Set<string>();
  const tamanhoLote = Math.max(1, deps.tamanhoLote ?? 6);
  let pendentesNoLote = 0;

  const emitirLote = (forcar = false): void => {
    if (!deps.aoLote || signal?.aborted) return;
    if (!forcar && pendentesNoLote < tamanhoLote) return;
    if (pendentesNoLote === 0) return;
    pendentesNoLote = 0;
    deps.aoLote(aplicarTrocasVegetacao(conteudo, trocas, falharam));
  };

  const processarUma = async (texture: SceneTexture): Promise<void> => {
    if (signal?.aborted) return;
    const chave = chaveDaVegetacao(texture.uri);
    const emCache = texturaNoArmazem(chave);
    if (emCache) {
      trocas.set(texture.id, { uri: emCache.nome, hash: hashDoContrato(emCache.blake3) });
      pendentesNoLote += 1;
      emitirLote();
      return;
    }
    if (usarWorker) {
      try {
        const desktop = resolvidas.gravarTextura === gravarTexturaNoDesktop;
        const res = await poolDeTexturas().prepararFetch(resolverUrlVegetacao(raiz, texture.uri), {
          limiteBytes: TEXTURA_LIMITE_BYTES,
          timeoutMs: resolvidas.timeoutMs,
          incluirBase64: desktop,
          incluirBytes: !desktop,
          signal,
        });
        if (signal?.aborted) return;
        if (!res.ok) {
          emitirAviso(conteudo, resolvidas, res.codigo === 'http_erro' ? 'http_erro' : res.codigo === 'acima_do_limite' ? 'acima_do_limite' : 'download_falhou', texture.id, `textura de vegetação ${texture.id}: ${res.detalhe}`);
          falharam.add(texture.id);
        } else {
          const gravada = await gravarNoArmazem(chave, nomeDaTexturaVegetacao(texture), res.bytes, resolvidas.gravarTextura, res.blake3, res.base64);
          trocas.set(texture.id, { uri: gravada.nome, hash: hashDoContrato(gravada.blake3) });
          pendentesNoLote += 1;
        }
        emitirLote();
      } catch (erro) {
        if (signal?.aborted || (erro instanceof Error && erro.name === 'AbortError')) return;
        emitirAviso(conteudo, resolvidas, 'download_falhou', texture.id, `textura de vegetação ${texture.id} indisponível: ${mensagemDoErro(erro)}`);
        falharam.add(texture.id);
      }
      return;
    }
    const controle = new AbortController();
    const aoAbortar = () => controle.abort();
    signal?.addEventListener('abort', aoAbortar, { once: true });
    const temporizador = setTimeout(() => controle.abort(), resolvidas.timeoutMs);
    try {
      const url = `${raiz}/${texture.uri}`;
      const resposta = await resolvidas.fetch(url, { signal: controle.signal });
      if (signal?.aborted) return;
      if (!resposta.ok) {
        emitirAviso(conteudo, resolvidas, 'http_erro', texture.id, `textura de vegetação ${texture.id}: HTTP ${resposta.status}`);
        falharam.add(texture.id);
        return;
      }
      const declarado = Number(resposta.headers?.get?.('content-length') ?? Number.NaN);
      if (Number.isFinite(declarado) && declarado > TEXTURA_LIMITE_BYTES) {
        emitirAviso(conteudo, resolvidas, 'acima_do_limite', texture.id, `textura de vegetação ${texture.id}: ${declarado} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
        falharam.add(texture.id);
        return;
      }
      const buffer = await resposta.arrayBuffer();
      if (signal?.aborted) return;
      if (buffer.byteLength > TEXTURA_LIMITE_BYTES) {
        emitirAviso(conteudo, resolvidas, 'acima_do_limite', texture.id, `textura de vegetação ${texture.id}: ${buffer.byteLength} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
        falharam.add(texture.id);
        return;
      }
      const gravada = await gravarNoArmazem(chave, nomeDaTexturaVegetacao(texture), new Uint8Array(buffer), resolvidas.gravarTextura);
      trocas.set(texture.id, { uri: gravada.nome, hash: hashDoContrato(gravada.blake3) });
      pendentesNoLote += 1;
      emitirLote();
    } catch (erro) {
      if (signal?.aborted || (erro instanceof Error && erro.name === 'AbortError')) return;
      emitirAviso(conteudo, resolvidas, 'download_falhou', texture.id, `textura de vegetação ${texture.id} indisponível: ${mensagemDoErro(erro)}`);
      falharam.add(texture.id);
    } finally {
      clearTimeout(temporizador);
      signal?.removeEventListener('abort', aoAbortar);
    }
  };

  if (usarWorker) {
    // Pool paralelo limitado (até 4 workers simultâneos)
    const concorrencia = Math.min(4, pendentes.length);
    let cursor = 0;
    const executar = async (): Promise<void> => {
      while (!signal?.aborted) {
        const i = cursor++;
        if (i >= pendentes.length) break;
        await processarUma(pendentes[i]!);
      }
    };
    await Promise.all(Array.from({ length: concorrencia }, executar));
  } else {
    for (const texture of pendentes) {
      if (signal?.aborted) break;
      await processarUma(texture);
    }
  }
  emitirLote(true);
  if (signal?.aborted && trocas.size === 0 && falharam.size === 0) return conteudo;
  return aplicarTrocasVegetacao(conteudo, trocas, falharam);
}
