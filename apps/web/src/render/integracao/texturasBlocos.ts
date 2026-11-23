/**
 * Ponte das texturas embutidas dos blocos para o sidecar nativo (W9).
 *
 * `buildSceneContent` (síncrono) emite a textura de um bloco com `uri` relativa (`bloco-<sha>.png|jpg`) e `hash` provisório
 * `sha256:<hex>` (o sidecar o trata como não verificável). Aqui os bytes (que moram no projeto, em base64) vão para o cache
 * do app pelo comando `render_gravar_textura` (o único caminho de escrita), o `hash` vira o BLAKE3 devolvido pelo Rust e o
 * resultado fica numa tabela da sessão: as próximas cenas já saem com a `uri`/`hash` finais e nada é regravado.
 *
 * Tolerante a falha, como a ponte do catálogo: textura inválida, grande demais (> 32 MiB) ou que não grava sai do conteúdo,
 * o material volta à cor do bloco e um aviso é emitido. Nada lança para a UI.
 */

import { furnitureTextureBytes, type FurnitureTexture, type Project } from '@hestia/model';
import type { SceneMaterial } from '@hestia/plugin-api';
import { TEXTURA_BLOCO_LIMITE_BYTES, nomeTexturaDeBloco, type AvisoTexturaBloco, type TexturaLocalDeBloco } from '../../plugins/sceneBlocos.ts';
import { gravarTexturaNoDesktop, type ConteudoComTexturas, type TexturaGravada } from './texturasLocais.ts';

/** Texturas de bloco já gravadas nesta sessão, por SHA-256 do arquivo. */
const gravadas = new Map<string, TexturaLocalDeBloco>();

/** Resolver do `buildSceneContent`: a textura de bloco já gravada, se houver. */
export function texturaLocalDeBloco(sha256: string): TexturaLocalDeBloco | undefined {
  return gravadas.get(sha256);
}

/** Só teste/troca de projeto: esquece as texturas gravadas na sessão. */
export function esquecerTexturasDeBlocos(): void {
  gravadas.clear();
  avisados.clear();
}

export interface DependenciasTexturasDeBlocos {
  /** Gravação no cache do app; default = comando Tauri `render_gravar_textura`. */
  gravarTextura?: (nome: string, bytes: Uint8Array) => Promise<TexturaGravada>;
  /** Aviso para a UI/log; default = `console.warn`. */
  aviso?: (mensagem: string) => void;
  /** O mesmo aviso, estruturado (código, textura, material): para a UI/telemetria. Chamado junto com `aviso`. */
  avisoEstruturado?: (aviso: AvisoTexturaBloco) => void;
}

/**
 * Avisos de textura de bloco já emitidos nesta sessão (por código + textura + material): a cena é remontada a cada edição e
 * o mesmo problema não deve repetir o log. Esquecido junto com as texturas gravadas.
 */
const avisados = new Set<string>();

/** Emite o aviso estruturado uma única vez por (código, textura, material) na sessão; texto em `console.warn` por padrão. */
export function avisoDeTexturaDeBloco(aviso: AvisoTexturaBloco, saida: (a: AvisoTexturaBloco) => void = (a) => globalThis.console?.warn?.(`[render] textura de bloco ${a.codigo}: ${a.detalhe}`, a)): void {
  const chave = `${aviso.codigo}|${aviso.textureId ?? ''}|${aviso.materialId ?? ''}`;
  if (avisados.has(chave)) return;
  avisados.add(chave);
  try {
    saida(aviso);
  } catch {
    // aviso nunca derruba a sessão
  }
}

const PREFIXO_ID = 'bloco-';
const PREFIXO_HASH = 'sha256:';

/** A cena tem textura de bloco ainda sem gravação (hash provisório)? */
export function temTexturaDeBlocoPendente(conteudo: ConteudoComTexturas): boolean {
  return conteudo.textures.some((t) => t.id.startsWith(PREFIXO_ID) && t.hash.startsWith(PREFIXO_HASH));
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

/**
 * Grava as texturas de bloco pendentes e devolve uma cópia do conteúdo com `uri`/`hash` finais. Sem pendência devolve o
 * próprio objeto. Textura que falha sai do conteúdo e o material volta à cor do bloco (que a textura substituía por branco).
 */
export async function prepararTexturasDeBlocos<T extends ConteudoComTexturas>(conteudo: T, project: Project, deps: DependenciasTexturasDeBlocos = {}): Promise<T> {
  if (!temTexturaDeBlocoPendente(conteudo)) return conteudo;
  const gravar = deps.gravarTextura ?? gravarTexturaNoDesktop;
  const avisoTexto = deps.aviso ?? ((mensagem: string) => globalThis.console?.warn?.(`[render] ${mensagem}`));
  const aviso = (codigo: AvisoTexturaBloco['codigo'], textureId: string, detalhe: string): void => {
    avisoTexto(detalhe);
    try {
      deps.avisoEstruturado?.({ codigo, textureId, ...(materialDa(textureId) ? { materialId: materialDa(textureId)! } : {}), detalhe });
    } catch {
      // aviso nunca derruba a sessão
    }
  };
  const materialDa = (textureId: string): string | undefined => conteudo.materials.find((m) => m.textures?.some((t) => t.textureId === textureId))?.id.split('#')[0];
  const doProjeto = texturasDoProjeto(project);
  const trocas = new Map<string, { uri: string; hash: string }>();
  const falharam = new Set<string>();

  for (const textura of conteudo.textures) {
    if (!textura.id.startsWith(PREFIXO_ID) || !textura.hash.startsWith(PREFIXO_HASH)) continue;
    const sha = textura.hash.slice(PREFIXO_HASH.length).toLowerCase();
    const pronta = gravadas.get(sha);
    if (pronta) {
      trocas.set(textura.id, pronta);
      continue;
    }
    const origem = doProjeto.get(sha);
    if (!origem) {
      aviso('ausente_no_projeto', textura.id, `textura de bloco ${textura.id}: não está mais no projeto`);
      falharam.add(textura.id);
      continue;
    }
    try {
      if (origem.byteLength > TEXTURA_BLOCO_LIMITE_BYTES) throw new Error(`${origem.byteLength} bytes acima do limite de ${TEXTURA_BLOCO_LIMITE_BYTES}`);
      const bytes = furnitureTextureBytes(origem);
      if (bytes.byteLength > TEXTURA_BLOCO_LIMITE_BYTES) throw new Error(`${bytes.byteLength} bytes acima do limite de ${TEXTURA_BLOCO_LIMITE_BYTES}`);
      const nome = nomeTexturaDeBloco(origem);
      const resposta = await gravar(nome, bytes);
      const final = { uri: nome, hash: `blake3:${resposta.blake3.replace(/^blake3:/, '')}` };
      gravadas.set(sha, final);
      trocas.set(textura.id, final);
    } catch (erro) {
      aviso(erro instanceof Error && /acima do limite/.test(erro.message) ? 'acima_do_limite' : 'gravacao_falhou', textura.id, `textura de bloco ${textura.id} indisponível: ${erro instanceof Error ? erro.message : String(erro)}`);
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
