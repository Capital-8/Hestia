import { mapasDaTextura, type TexturasCatalogo } from '@hestia/io';
import { materialEfetivo, type Material } from '@hestia/model';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { itemDoCatalogo } from '../editor/texturasOnline.ts';

/** Mapeamento em metros de uma textura (o mesmo de `Material.aparencia.textura`, sem o id). */
export interface MapeamentoDaTextura {
  escalaMetros: number;
  rotacao: number;
  deslocamento: [number, number];
  repetir: boolean;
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
      textureMapping: { scaleMeters: m.escalaMetros, rotationDeg: m.rotacao, offsetMeters: [m.deslocamento[0], m.deslocamento[1]], repeat: m.repetir },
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
  return texturasDaImagem(t.imagemId, t, catalogo, base);
}
