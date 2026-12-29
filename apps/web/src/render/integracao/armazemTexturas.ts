/* eslint-disable max-lines -- armazém único de texturas (catálogo, embutidas, procedurais, cache imediato e ordenação por prioridade). */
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
import { decodificarImagemNavegador } from '../../editor/decodificarImagem.ts';
import { URL_CATALOGO, URL_TEXTURAS } from '../../editor/texturasOnline.ts';
import { nomeTexturaDeBloco } from '../../plugins/sceneBlocos.ts';
import {
  ehHashProvisorioDeProcedural,
  nomeTexturaProcedural,
  PREFIXO_ID_PROCEDURAL,
  receitaDoHashProvisorio,
} from '../../plugins/sceneTexturas.ts';
import {
  chaveDaEmbutida,
  chaveDaProcedural,
  chaveDaVegetacao,
  chaveDoCatalogo,
  emitirAviso,
  esquecerTexturasEmbutidas,
  gravarNoArmazem,
  gravarTexturaNoDesktop,
  hashDoContrato,
  lembrarTextura,
  mensagemDoErro,
  prepararTexturasNativasNoDesktop,
  texturaNoArmazem,
  umaPorVez,
  usarTexturaNativa,
  type ConteudoComTexturas,
  type DependenciasTexturas,
  type GravadorDeTextura,
  type PedidoTexturaNativa,
  type RespostaTextura,
  type TexturaLocalDeBloco,
} from './armazemBase.ts';
import { avisarUmaVez, esquecerAvisosDeTextura, type AvisoTextura } from './avisosTextura.ts';
import { TEXTURA_LIMITE_BYTES, TEXTURA_TIMEOUT_MS } from './limitesTextura.ts';
import { gerarPngProcedural } from './proceduraisParaPng.ts';
import { poolDeTexturas } from './texturaWorker.ts';
import { pendenteDeVegetacao, prepararTexturasDaVegetacao } from './texturasVegetacao.ts';

export * from './armazemBase.ts';
export { temTexturaDeVegetacaoPendente } from './texturasVegetacao.ts';

/** Hosts do catálogo: só o bucket público e a pasta do GitHub Pages. Qualquer outro é recusado. */
const HOSTS_PERMITIDOS = new Set([new URL(URL_TEXTURAS).host, new URL(URL_CATALOGO).host]);

/** Hosts calculados uma vez por módulo (a URL pode mudar só entre execuções, nunca em produção). */
const PREFIXO_ID_BLOCO = 'bloco-';
const PREFIXO_HASH_BLOCO = 'sha256:';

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

/**
 * Resolve imediatamente (síncrono, sem decodificar nem gravar) qualquer textura que já esteja no armazém em memória.
 * Na 2ª abertura do mesmo projeto ou num 2º projeto com os mesmos materiais, a cena inicial já sai completa!
 */
export function resolverTexturasJaEmCache<T extends ConteudoComTexturas>(conteudo: T): T {
  const trocas = new Map<string, { uri: string; hash: string; mime?: string }>();
  const neutralizarCor = new Set<string>();
  for (const textura of conteudo.textures) {
    if (pendenteDeProcedural(textura)) {
      const info = receitaDoHashProvisorio(textura.hash);
      if (!info) continue;
      const emCache = texturaNoArmazem(chaveDaProcedural(info.receita, info.versao));
      if (emCache) {
        trocas.set(textura.id, { uri: emCache.nome, hash: hashDoContrato(emCache.blake3), ...(emCache.mime ? { mime: emCache.mime } : {}) });
        neutralizarCor.add(textura.id);
      }
      continue;
    }
    if (pendenteDeVegetacao(textura)) {
      const emCache = texturaNoArmazem(chaveDaVegetacao(textura.uri));
      if (emCache) {
        trocas.set(textura.id, { uri: emCache.nome, hash: hashDoContrato(emCache.blake3), ...(emCache.mime ? { mime: emCache.mime } : {}) });
        neutralizarCor.add(textura.id);
      }
      continue;
    }
    if (pendenteDeBloco(textura)) {
      const sha = textura.hash.slice(PREFIXO_HASH_BLOCO.length).toLowerCase();
      const pronta = texturaLocalDeBloco(sha);
      if (pronta) trocas.set(textura.id, pronta);
      continue;
    }
    if (remota(textura)) {
      const emCache = texturaNoArmazem(chaveDoCatalogo(textura.id, textura.hash));
      if (emCache) trocas.set(textura.id, { uri: emCache.nome, hash: emCache.blake3, ...(emCache.mime ? { mime: emCache.mime } : {}) });
    }
  }
  if (trocas.size === 0) return conteudo;
  const textures = conteudo.textures.map((t) => {
    const troca = trocas.get(t.id);
    return troca ? { ...t, uri: troca.uri, hash: troca.hash, ...(troca.mime ? { mime: troca.mime } : {}) } : t;
  });
  const materials = conteudo.materials.map((material): SceneMaterial => {
    if (!material.textures?.some((t) => neutralizarCor.has(t.textureId))) return material;
    const ehCor = material.textures.some((t) => t.slot === 'color' && neutralizarCor.has(t.textureId));
    if (!ehCor || material.color === '#ffffff') return material;
    return { ...material, color: '#ffffff' };
  });
  return { ...conteudo, textures, materials };
}

/**
 * Ordena texturas por prioridade visual de chegada:
 * 1. mapas de cor de entidades visíveis (mais próximas da câmera/origem primeiro);
 * 2. mapas secundários (normal, roughness, ao, metallic) de entidades visíveis;
 * 3. texturas de entidades ocultas ou sem referência.
 */
export function ordenarTexturasPorPrioridade(
  conteudo: ConteudoComTexturas & {
    entities?: ReadonlyArray<{
      visible?: boolean;
      materialId?: string | null;
      mesh?: { groups?: ReadonlyArray<{ materialId?: string | null }> } | null;
      transform?: readonly number[];
    }>;
  },
  cameraPos?: { x: number; y: number; z: number },
): SceneTexture[] {
  const matVisivel = new Set<string>();
  const matDist = new Map<string, number>();
  const registrarMat = (matId: string | null | undefined, visivel: boolean, dist: number): void => {
    if (!matId) return;
    if (visivel) matVisivel.add(matId);
    const prev = matDist.get(matId);
    if (prev === undefined || dist < prev) matDist.set(matId, dist);
  };
  const cx = cameraPos?.x ?? 0;
  const cy = cameraPos?.y ?? 0;
  const cz = cameraPos?.z ?? 0;
  for (const e of conteudo.entities ?? []) {
    const vis = e.visible !== false;
    const m = e.transform;
    const dx = (m?.[12] ?? 0) - cx;
    const dy = (m?.[13] ?? 0) - cy;
    const dz = (m?.[14] ?? 0) - cz;
    const dist = dx * dx + dy * dy + dz * dz;
    registrarMat(e.materialId, vis, dist);
    for (const g of e.mesh?.groups ?? []) registrarMat(g.materialId, vis, dist);
  }
  const hasEntities = (conteudo.entities?.length ?? 0) > 0;
  const pesoPorTex = new Map<string, { tier: number; dist: number }>();
  for (const mat of conteudo.materials) {
    const vis = !hasEntities || matVisivel.has(mat.id) || matVisivel.has(mat.id.split('#')[0] ?? '');
    const dist = matDist.get(mat.id) ?? matDist.get(mat.id.split('#')[0] ?? '') ?? Number.MAX_SAFE_INTEGER;
    for (const ref of mat.textures ?? []) {
      const ehCor = ref.slot === 'color';
      const tier = vis ? (ehCor ? 0 : 1) : 2;
      const atual = pesoPorTex.get(ref.textureId);
      if (!atual || tier < atual.tier || (tier === atual.tier && dist < atual.dist)) {
        pesoPorTex.set(ref.textureId, { tier, dist });
      }
    }
  }
  return conteudo.textures
    .map((t, idx) => ({ t, idx, p: pesoPorTex.get(t.id) ?? { tier: 2, dist: Number.MAX_SAFE_INTEGER } }))
    .sort((a, b) => a.p.tier - b.p.tier || a.p.dist - b.p.dist || a.idx - b.idx)
    .map((x) => x.t);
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
 * Passo das procedurais (B3.5): gera o PNG determinístico da receita (`comp_*`, `proc:`, `basica:`) no pool de workers
 * quando disponível (sem `decodificarWebp` customizado), grava uma vez por receita + versão do gerador e reescreve
 * `uri`/`hash`. Publica lotes pequenos via `aoLote` e cancela limpo via `signal`.
 */
async function prepararTexturasProcedurais<T extends ConteudoComTexturas>(conteudo: T, deps: DependenciasTexturas): Promise<T> {
  const ordenadas = ordenarTexturasPorPrioridade(conteudo);
  const pendentes = ordenadas.filter(pendenteDeProcedural);
  if (pendentes.length === 0) return conteudo;
  const signal = deps.signal;
  if (signal?.aborted) return conteudo;
  const gravar = deps.gravarTextura ?? gravarTexturaNoDesktop;
  const resolvidas = {
    aviso: deps.aviso ?? ((mensagem: string) => globalThis.console?.warn?.(`[render] ${mensagem}`)),
    ...(deps.avisoEstruturado ? { avisoEstruturado: deps.avisoEstruturado } : {}),
  };
  const usarWorker = !deps.decodificarWebp && poolDeTexturas().disponivel;
  const ids = new Set(pendentes.map((t) => t.id));
  const trocas = new Map<string, { uri: string; hash: string }>();
  const falharam = new Set<string>();
  const tamanhoLote = Math.max(1, deps.tamanhoLote ?? 6);
  let pendentesNoLote = 0;

  const aplicar = (): T => {
    const textures = conteudo.textures
      .filter((t) => !falharam.has(t.id))
      .map((t) => {
        const troca = trocas.get(t.id);
        return troca ? { ...t, uri: troca.uri, hash: troca.hash } : t;
      });
    const materials = conteudo.materials.map((material): SceneMaterial => {
      if (!material.textures?.some((t) => ids.has(t.textureId))) return material;
      const restantes = material.textures.filter((t) => !falharam.has(t.textureId));
      // Só o mapa de COR traz a cor no PNG e pede tinta neutra; com apenas relevo/rugosidade a cor do material fica.
      const mapasDeCor = restantes.filter((t) => t.slot === 'color' && ids.has(t.textureId));
      const neutralizar = mapasDeCor.length > 0 && mapasDeCor.every((t) => trocas.has(t.textureId));
      const color = neutralizar ? '#ffffff' : material.color;
      if (restantes.length === material.textures.length) return color === material.color ? material : { ...material, color };
      if (restantes.length > 0) return { ...material, color, textures: restantes };
      const { textures: _textures, textureMapping: _mapping, ...semTextura } = material;
      return semTextura;
    });
    return { ...conteudo, textures, materials };
  };

  const emitirLote = (forcar = false): void => {
    if (!deps.aoLote || signal?.aborted) return;
    if (!forcar && pendentesNoLote < tamanhoLote) return;
    if (pendentesNoLote === 0) return;
    pendentesNoLote = 0;
    deps.aoLote(aplicar());
  };

  const processarUma = async (textura: SceneTexture): Promise<void> => {
    if (signal?.aborted) return;
    const info = receitaDoHashProvisorio(textura.hash);
    if (!info) {
      emitirAviso(conteudo, resolvidas, 'procedural_falhou', textura.id, `textura procedural ${textura.id}: hash provisório inválido (${textura.hash})`);
      falharam.add(textura.id);
      return;
    }
    const chave = chaveDaProcedural(info.receita, info.versao);
    const emCache = texturaNoArmazem(chave);
    if (emCache) {
      trocas.set(textura.id, { uri: emCache.nome, hash: hashDoContrato(emCache.blake3) });
      pendentesNoLote += 1;
      emitirLote();
      return;
    }
    if (usarWorker) {
      try {
        const desktop = gravar === gravarTexturaNoDesktop;
        const gerada = await umaPorVez(`gerar:${chave}`, () =>
          poolDeTexturas().prepararProcedural(info.receita, {
            incluirBase64: desktop,
            incluirBytes: !desktop,
            signal,
          }),
        );
        if (signal?.aborted) return;
        if (!gerada.ok) {
          const cod = gerada.codigo === 'procedural_falhou' || gerada.codigo === 'acima_do_limite' || gerada.codigo === 'dimensao_acima_do_limite'
            ? gerada.codigo
            : 'procedural_falhou';
          emitirAviso(conteudo, resolvidas, cod, textura.id, gerada.detalhe);
          falharam.add(textura.id);
          return;
        }
        const gravada = await gravarNoArmazem(chave, nomeTexturaProcedural(info.receita), gerada.bytes, gravar, gerada.blake3, gerada.base64);
        trocas.set(textura.id, { uri: gravada.nome, hash: hashDoContrato(gravada.blake3) });
        pendentesNoLote += 1;
        emitirLote();
      } catch (erro) {
        if (signal?.aborted || (erro instanceof Error && erro.name === 'AbortError')) return;
        emitirAviso(conteudo, resolvidas, 'gravacao_falhou', textura.id, `textura procedural ${textura.id} indisponível: ${mensagemDoErro(erro)}`);
        falharam.add(textura.id);
      }
      return;
    }
    const gerada = await umaPorVez(`gerar:${chave}`, () => gerarPngProcedural(info.receita, deps.decodificarWebp ? { decodificarWebp: deps.decodificarWebp } : {}));
    if (signal?.aborted) return;
    if (!gerada.ok) {
      emitirAviso(conteudo, resolvidas, gerada.codigo, textura.id, gerada.detalhe);
      falharam.add(textura.id);
      return;
    }
    try {
      const gravada = await gravarNoArmazem(chave, nomeTexturaProcedural(info.receita), gerada.bytes, gravar);
      trocas.set(textura.id, { uri: gravada.nome, hash: hashDoContrato(gravada.blake3) });
      pendentesNoLote += 1;
      emitirLote();
    } catch (erro) {
      if (signal?.aborted) return;
      emitirAviso(conteudo, resolvidas, 'gravacao_falhou', textura.id, `textura procedural ${textura.id} indisponível: ${mensagemDoErro(erro)}`);
      falharam.add(textura.id);
    }
  };

  if (usarWorker) {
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
    for (const textura of pendentes) {
      if (signal?.aborted) break;
      await processarUma(textura);
    }
  }
  emitirLote(true);
  if (signal?.aborted && trocas.size === 0 && falharam.size === 0) return conteudo;
  return aplicar();
}

/**
 * Tenta resolver em lote todas as texturas locais (`veg_`, `basica:`) e do catálogo (`https://`) pelo comando nativo,
 * sem decodificar nem reencodar `.webp` em `.png` na interface. Qualquer item que falhar — ou uma falha no meio do
 * lote — permanece pendente para o caminho TS/worker concluir automaticamente.
 */
async function tentarPrepararTexturasNativas<T extends ConteudoComTexturas>(conteudo: T, deps: DependenciasTexturas): Promise<T> {
  const podeUsarNativo =
    Boolean(deps.prepararNativas) ||
    (!deps.fetch && !deps.gravarTextura && !deps.decodificarWebp && usarTexturaNativa());
  if (!podeUsarNativo || deps.signal?.aborted) return conteudo;

  const pedidos: PedidoTexturaNativa[] = [];
  const chavesPorId = new Map<string, string>();
  const neutralizarIds = new Set<string>();
  const tipoPorId = new Map<string, 'basica' | 'vegetacao' | 'catalogo'>();

  for (const t of conteudo.textures) {
    if (pendenteDeVegetacao(t)) {
      pedidos.push({ id: t.id, origem: 'vegetacao', uriRelativa: t.uri, mime: t.mime });
      chavesPorId.set(t.id, chaveDaVegetacao(t.uri));
      neutralizarIds.add(t.id);
      tipoPorId.set(t.id, 'vegetacao');
      continue;
    }
    if (pendenteDeProcedural(t)) {
      const info = receitaDoHashProvisorio(t.hash);
      if (info && info.receita.startsWith('basica:')) {
        const assetId = info.receita.slice('basica:'.length);
        pedidos.push({
          id: t.id,
          origem: 'basica',
          uriRelativa: `texturas-basicas/${assetId}.webp`,
          mime: 'image/webp',
        });
        chavesPorId.set(t.id, chaveDaProcedural(info.receita, info.versao));
        neutralizarIds.add(t.id);
        tipoPorId.set(t.id, 'basica');
      }
      continue;
    }
    if (remota(t)) {
      try {
        const u = new URL(t.uri);
        if (u.protocol === 'https:' && HOSTS_PERMITIDOS.has(u.host)) {
          pedidos.push({
            id: t.id,
            origem: 'catalogo',
            url: t.uri,
            nomeCache: nomeDaTexturaLocal(t),
            mime: t.mime,
          });
          chavesPorId.set(t.id, chaveDoCatalogo(t.id, t.hash));
          tipoPorId.set(t.id, 'catalogo');
        }
      } catch {
        // URL inválida segue para o caminho TS emitir aviso estruturado.
      }
    }
  }

  if (pedidos.length === 0) return conteudo;
  const preparador = deps.prepararNativas ?? prepararTexturasNativasNoDesktop;
  let resultados: Awaited<ReturnType<typeof preparador>>;
  try {
    resultados = await preparador(pedidos);
  } catch (erro) {
    deps.aviso?.(`preparação nativa falhou (${mensagemDoErro(erro)}); usando caminho alternativo`);
    return conteudo;
  }
  if (deps.signal?.aborted) return conteudo;

  const trocas = new Map<string, { uri: string; hash: string; mime?: string }>();
  const corResolvida = new Set<string>();
  for (const res of resultados) {
    if (!res || !res.ok || !res.uri || !res.hash) continue;
    const chave = chavesPorId.get(res.id);
    if (!chave) continue;
    const mime = res.mime ?? undefined;
    const blakeHex = res.hash.replace(/^blake3:/, '');
    const tipo = tipoPorId.get(res.id);
    const hashFinal = tipo === 'catalogo' ? blakeHex : hashDoContrato(blakeHex);
    lembrarTextura(chave, { nome: res.uri, blake3: blakeHex, ...(mime ? { mime } : {}) }, false);
    trocas.set(res.id, { uri: res.uri, hash: hashFinal, ...(mime ? { mime } : {}) });
    if (neutralizarIds.has(res.id)) corResolvida.add(res.id);
  }
  if (trocas.size === 0) return conteudo;

  const textures = conteudo.textures.map((t) => {
    const troca = trocas.get(t.id);
    return troca ? { ...t, uri: troca.uri, hash: troca.hash, ...(troca.mime ? { mime: troca.mime } : {}) } : t;
  });
  const materials = conteudo.materials.map((material): SceneMaterial => {
    if (!material.textures?.some((t) => t.slot === 'color' && corResolvida.has(t.textureId))) return material;
    return material.color === '#ffffff' ? material : { ...material, color: '#ffffff' };
  });
  return { ...conteudo, textures, materials };
}

/**
 * API única das pontes (B3.3/B3.5): vegetação local (`texturas-vegetacao/...`), procedurais (`comp_*`, `proc:`, `basica:`),
 * embutidas dos blocos (`bloco-…`, `sha256:` provisório) e catálogo (`https://` de host permitido). Idempotente: o que já está no armazém não gera, baixa
 * nem grava de novo; sem nada a preparar devolve o próprio objeto.
 */
export async function prepararTexturas<T extends ConteudoComTexturas>(
  conteudo: T,
  project: Project | null,
  deps: DependenciasTexturas = {},
): Promise<T> {
  const signal = deps.signal;
  if (signal?.aborted) return conteudo;
  const tamanhoLote = Math.max(1, deps.tamanhoLote ?? 6);
  let atual = conteudo;
  const depsEtapa: DependenciasTexturas = {
    ...deps,
    tamanhoLote,
    ...(deps.aoLote
      ? {
          aoLote: (parcial) => {
            if (signal?.aborted) return;
            atual = parcial as T;
            deps.aoLote!(atual);
          },
        }
      : {}),
  };
  const comNativas = await tentarPrepararTexturasNativas(atual, depsEtapa);
  if (comNativas !== atual) {
    atual = comNativas;
    depsEtapa.aoLote?.(atual);
  }
  if (signal?.aborted) return atual;
  const comVegetacao = await prepararTexturasDaVegetacao(atual, depsEtapa);
  if (signal?.aborted) return comVegetacao;
  const comProcedurais = await prepararTexturasProcedurais(comVegetacao, depsEtapa);
  if (signal?.aborted) return comProcedurais;
  const comBlocos = project ? await prepararTexturasEmbutidas(comProcedurais, project, depsEtapa) : comProcedurais;
  if (signal?.aborted) return comBlocos;
  return prepararTexturasDoCatalogo(comBlocos, depsEtapa);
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
