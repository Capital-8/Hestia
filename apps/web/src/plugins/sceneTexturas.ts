import { mapasDaTextura, type TexturasCatalogo } from '@hestia/io';
import { blake3OfText, materialEfetivo, type Material, type MaterialUnico } from '@hestia/model';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { itemDoCatalogo } from '../editor/texturasOnline.ts';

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

/** Id determinístico da textura procedural de uma receita (`proc:<tipo>…` ou id de acabamento `comp_*`). */
export function idTexturaProcedural(receita: string): string {
  return `${PREFIXO_ID_PROCEDURAL}${blake3OfText(`${receita}@${VERSAO_GERADOR_PROCEDURAL}`).slice(0, 16)}`;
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
