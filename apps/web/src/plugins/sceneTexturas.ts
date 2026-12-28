import { mapasDaTextura, type TexturasCatalogo } from '@hestia/io';
import { blake3OfText, materialEfetivo, type Material, type MaterialUnico } from '@hestia/model';
import type { SceneMaterial, SceneTexture, SceneTextureData } from '@hestia/plugin-api';
import { itemDoCatalogo } from '../editor/texturasOnline.ts';

/** Teto e timeout do download de bytes de textura para suplementos (mesmos do preparo de sidecar). */
export const TEXTURA_BYTES_MAX = 32 * 1024 * 1024;
export const TEXTURA_BYTES_TIMEOUT_MS = 20_000;

/** Resposta mínima do download de bytes (injetável em testes; `fetch` atende no app). */
export interface RespostaBytesTextura {
  ok: boolean;
  status: number;
  headers?: { get(nome: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}
export type FetchBytesTextura = (url: string, init?: { signal?: AbortSignal }) => Promise<RespostaBytesTextura>;

/**
 * Baixa os bytes de uma textura referenciada pelo contrato de cena (`SceneTexture.uri`, hoje o bucket do catálogo).
 * Política da plataforma: nunca lança; desconhecida/URL não http(s)/erro/limite estourado → `null`. O chamador
 * (`supApp.ts`) resolve o `textureId` para o `SceneTexture` da cena atual antes de chamar.
 */
export async function bytesDaTextura(
  texture: SceneTexture,
  opts: { fetch?: FetchBytesTextura; timeoutMs?: number; maxBytes?: number } = {},
): Promise<SceneTextureData | null> {
  if (!/^https?:\/\//i.test(texture.uri)) return null;
  const fetchFn = opts.fetch ?? ((url, init) => fetch(url, init) as unknown as Promise<RespostaBytesTextura>);
  const maxBytes = opts.maxBytes ?? TEXTURA_BYTES_MAX;
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), opts.timeoutMs ?? TEXTURA_BYTES_TIMEOUT_MS);
  try {
    const res = await fetchFn(texture.uri, { signal: controle.signal });
    if (!res.ok) return null;
    const declarado = Number(res.headers?.get?.('content-length') ?? Number.NaN);
    if (Number.isFinite(declarado) && declarado > maxBytes) return null;
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > maxBytes) return null;
    return { mime: texture.mime, bytes: new Uint8Array(buffer) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}


/** Prefixo do id de uma textura procedural no contrato (`proc-<16hex>`), como `bloco-<32hex>`. */
export const PREFIXO_ID_PROCEDURAL = 'proc-';

/**
 * Versão dos geradores de textura procedural do render (B3.5). Entra na chave do armazém (`proc:<receita>@<versão>`) e
 * no id do contrato: mudar os pixels invalida o cache e o ouro. Precisa acompanhar `VERSAO_GERADOR_ACABAMENTO`.
 */
export const VERSAO_GERADOR_PROCEDURAL = 1;

/**
 * Metros por repetição dos acabamentos procedurais: o 3D projeta triplanar com escala 1,35 em unidades de mundo
 * (`materiais3d.ts`, `TRIPLANAR_ESCALA`); o render projeta planar em metros, então `sizeM = 1 / 1,35 = 0,7407`.
 */
export const SIZE_M_ACABAMENTO_PROCEDURAL = 1 / 1.35;

const cacheIdProcedural = new Map<string, string>();

/** Id determinístico da textura procedural de uma receita (`proc:<tipo>…` ou id de acabamento `comp_*`). */
export function idTexturaProcedural(receita: string): string {
  const cached = cacheIdProcedural.get(receita);
  if (cached !== undefined) return cached;
  const id = `${PREFIXO_ID_PROCEDURAL}${blake3OfText(`${receita}@${VERSAO_GERADOR_PROCEDURAL}`).slice(0, 16)}`;
  cacheIdProcedural.set(receita, id);
  return id;
}

/** Nome do arquivo no cache de texturas: `<id>.png` (as procedurais sempre viram PNG determinístico). */
export function nomeTexturaProcedural(receita: string): string {
  return `${idTexturaProcedural(receita)}.png`;
}

/**
 * Hash provisório de uma procedural no contrato: carrega a receita até o armazém materializar o PNG. O sidecar só aceita
 * `blake3:<64hex>`; até a gravação a cena é recusada e o material fica na cor (o mesmo caminho provisório de `sha256:`
 * das texturas de bloco). Nunca chega ao Rust.
 */
export function hashProvisorioDeProcedural(receita: string): string {
  return `proc:${receita}@${VERSAO_GERADOR_PROCEDURAL}`;
}

/** O `hash` do contrato é o provisório de uma procedural? */
export function ehHashProvisorioDeProcedural(hash: string): boolean {
  return hash.startsWith('proc:');
}

/** Receita e versão do gerador de um hash provisório; `null` quando o formato não confere. */
export function receitaDoHashProvisorio(hash: string): { receita: string; versao: number } | null {
  if (!ehHashProvisorioDeProcedural(hash)) return null;
  const corpo = hash.slice('proc:'.length);
  const i = corpo.lastIndexOf('@');
  if (i <= 0) return null;
  const versao = Number(corpo.slice(i + 1));
  if (!Number.isInteger(versao) || versao <= 0) return null;
  return { receita: corpo.slice(0, i), versao };
}

/** `SceneTexture` provisória de uma receita procedural: o armazém troca `uri`/`hash` pelos bytes gravados. */
export function texturaProcedural(
  receita: string,
  colorSpace: 'srgb' | 'linear' = 'srgb',
  normalConvention?: 'gl' | 'dx',
): SceneTexture {
  // spec: CONTRATO-CENA §3.5 (cor = srgb; mapas complementares locais = linear)
  return {
    id: idTexturaProcedural(receita),
    mime: 'image/png',
    hash: hashProvisorioDeProcedural(receita),
    uri: nomeTexturaProcedural(receita),
    colorSpace,
    ...(normalConvention ? { normalConvention } : {}),
  };
}

/** Campos de textura do contrato para a cor procedural de uma receita (só o slot `cor`). */
export function camposDaProcedural(receita: string, m: MapeamentoDaTextura): Pick<SceneMaterial, 'textures' | 'textureMapping'> {
  return {
    textures: [{ slot: 'color', textureId: idTexturaProcedural(receita) }],
    textureMapping: {
      scaleMeters: m.escalaMetros,
      rotationDeg: m.rotacao,
      offsetMeters: [m.deslocamento[0], m.deslocamento[1]],
      repeat: m.repetir,
      ...(m.variacao ? { variation: true } : {}),
    },
  };
}

/** Textura procedural efetiva de um `MaterialUnico` (só o slot de cor), ou `null`. */
export function texturaProceduralDoMaterial(m: MaterialUnico): SceneTexture | null {
  const cor = m.texturas.cor;
  return cor?.fonte.tipo === 'procedural' ? texturaProcedural(cor.fonte.receita) : null;
}

/** Mapeamento em metros de uma textura (o mesmo de `Material.aparencia.textura`, sem o id). */
export interface MapeamentoDaTextura {
  escalaMetros: number;
  rotacao: number;
  deslocamento: [number, number];
  repetir: boolean;
  variacao?: boolean;
}

/** Campos de textura do `SceneMaterial` + as `SceneTexture` que eles referenciam. */
export interface TexturasDaImagem {
  campos: Pick<SceneMaterial, 'textures' | 'textureMapping'>;
  texturas: SceneTexture[];
}

/**
 * Uma imagem do catálogo online → campos de textura do contrato e `SceneTexture` (sem baixar nada). `null` quando a
 * imagem não está no catálogo (ainda não baixado) ou não tem mapas. Usada pelo caminho do `Material` e pelo modelo único.
 */
export function texturasDaImagem(imagemId: string, m: MapeamentoDaTextura, catalogo: TexturasCatalogo | null, base: string): TexturasDaImagem | null {
  const item = itemDoCatalogo(imagemId, catalogo);
  if (!item) return null;
  const mapas = mapasDaTextura(item, base);
  if (mapas.length === 0) return null;
  return {
    campos: {
      textures: mapas.map((x) => ({ slot: x.slot, textureId: x.textureId })),
      textureMapping: {
        scaleMeters: m.escalaMetros,
        rotationDeg: m.rotacao,
        offsetMeters: [m.deslocamento[0], m.deslocamento[1]],
        repeat: m.repetir,
        ...(m.variacao ? { variation: true } : {}),
      },
    },
    // spec: CONTRATO-CENA §3.5 (cor = srgb; normal e rugosidade = linear; NormalDX = convenção dx)
    texturas: mapas.map(
      (x): SceneTexture => ({
        id: x.textureId,
        mime: x.mime,
        hash: x.hash,
        uri: x.uri,
        colorSpace: x.slot === 'color' ? 'srgb' : 'linear',
        ...(x.convencaoNormal === 'dx' ? { normalConvention: 'dx' as const } : {}),
      }),
    ),
  };
}

/** Textura do catálogo online de um material → os campos de textura do contrato de cena (sem baixar nada). */
export function texturasDoMaterial(m: Material, catalogo: TexturasCatalogo | null, base: string): TexturasDaImagem | null {
  const t = materialEfetivo(m).aparencia.textura;
  if (!t) return null;
  // 0.2.9: receita procedural `comp_*` (acabamentos e tecidos do catálogo único) vira o mesmo slot Color planar em metros
  // que o modelo único/resolvedor emite; o armazém materializa o PNG pelo gerador do 3D.
  if (t.imagemId.startsWith('comp_')) {
    return { campos: camposDaProcedural(t.imagemId, t), texturas: [texturaProcedural(t.imagemId)] };
  }
  return texturasDaImagem(t.imagemId, t, catalogo, base);
}
