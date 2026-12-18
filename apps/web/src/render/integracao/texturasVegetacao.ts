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

const PREFIXO_URI_VEGETACAO = 'texturas-vegetacao/';

/** Textura local de vegetação ainda com a uri pública e o hash descritivo (sem arquivo no cache do render). */
function pendenteDeVegetacao(texture: SceneTexture): boolean {
  return texture.uri.startsWith(PREFIXO_URI_VEGETACAO) && texture.hash.startsWith('estudio:');
}

/** A cena tem textura de vegetação ainda sem materialização? */
export function temTexturaDeVegetacaoPendente(conteudo: ConteudoComTexturas): boolean {
  return conteudo.textures.some(pendenteDeVegetacao);
}

/** Nome seguro no cache de texturas para um arquivo local de vegetação (`veg_<arquivo>.<ext>`). */
function nomeDaTexturaVegetacao(texture: SceneTexture): string {
  const arq = texture.uri.split('/').pop() ?? 'vegetacao';
  const ext = /png/i.test(texture.mime) || /\.png$/i.test(arq) ? 'png' : 'jpg';
  const base = arq
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 110) || 'vegetacao';
  return `veg_${base}.${ext}`;
}

/**
 * Passo das texturas locais de vegetação (`/texturas-vegetacao/...`): baixa o arquivo empacotado no app, grava uma vez
 * no cache do render e reescreve `uri`/`hash` para o nome relativo + BLAKE3. Sucesso neutraliza o fator de cor (a imagem
 * dá a cor); falha remove a textura e o material mantém a cor média da textura, com aviso estruturado, sem lançar.
 */
export async function prepararTexturasDaVegetacao<T extends ConteudoComTexturas>(conteudo: T, deps: DependenciasTexturas): Promise<T> {
  const pendentes = conteudo.textures.filter(pendenteDeVegetacao);
  if (pendentes.length === 0) return conteudo;
  const resolvidas: Required<Pick<DependenciasTexturas, 'fetch' | 'gravarTextura' | 'aviso' | 'timeoutMs'>> &
    Pick<DependenciasTexturas, 'avisoEstruturado'> = {
    fetch: deps.fetch ?? ((url, init) => fetch(url, init) as unknown as Promise<RespostaTextura>),
    gravarTextura: deps.gravarTextura ?? gravarTexturaNoDesktop,
    aviso: deps.aviso ?? ((mensagem) => globalThis.console?.warn?.(`[render] ${mensagem}`)),
    timeoutMs: deps.timeoutMs ?? TEXTURA_TIMEOUT_MS,
    ...(deps.avisoEstruturado ? { avisoEstruturado: deps.avisoEstruturado } : {}),
  };
  const baseUrl = typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : '/';
  const raiz = baseUrl.replace(/\/+$/, '');
  const trocas = new Map<string, { uri: string; hash: string }>();
  const falharam = new Set<string>();
  for (const texture of pendentes) {
    const chave = chaveDaVegetacao(texture.uri);
    const emCache = texturaNoArmazem(chave);
    if (emCache) {
      trocas.set(texture.id, { uri: emCache.nome, hash: hashDoContrato(emCache.blake3) });
      continue;
    }
    const controle = new AbortController();
    const temporizador = setTimeout(() => controle.abort(), resolvidas.timeoutMs);
    try {
      const url = `${raiz}/${texture.uri}`;
      const resposta = await resolvidas.fetch(url, { signal: controle.signal });
      if (!resposta.ok) {
        emitirAviso(conteudo, resolvidas, 'http_erro', texture.id, `textura de vegetação ${texture.id}: HTTP ${resposta.status}`);
        falharam.add(texture.id);
        continue;
      }
      const declarado = Number(resposta.headers?.get?.('content-length') ?? Number.NaN);
      if (Number.isFinite(declarado) && declarado > TEXTURA_LIMITE_BYTES) {
        emitirAviso(conteudo, resolvidas, 'acima_do_limite', texture.id, `textura de vegetação ${texture.id}: ${declarado} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
        falharam.add(texture.id);
        continue;
      }
      const buffer = await resposta.arrayBuffer();
      if (buffer.byteLength > TEXTURA_LIMITE_BYTES) {
        emitirAviso(conteudo, resolvidas, 'acima_do_limite', texture.id, `textura de vegetação ${texture.id}: ${buffer.byteLength} bytes acima do limite de ${TEXTURA_LIMITE_BYTES}`);
        falharam.add(texture.id);
        continue;
      }
      const gravada = await gravarNoArmazem(chave, nomeDaTexturaVegetacao(texture), new Uint8Array(buffer), resolvidas.gravarTextura);
      trocas.set(texture.id, { uri: gravada.nome, hash: hashDoContrato(gravada.blake3) });
    } catch (erro) {
      emitirAviso(conteudo, resolvidas, 'download_falhou', texture.id, `textura de vegetação ${texture.id} indisponível: ${mensagemDoErro(erro)}`);
      falharam.add(texture.id);
    } finally {
      clearTimeout(temporizador);
    }
  }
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
