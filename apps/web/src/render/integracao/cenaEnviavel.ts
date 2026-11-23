/**
 * Saneamento da cena ANTES de ela ir ao sidecar.
 *
 * O sidecar valida a cena inteira e a RECUSA (`bad_request`, não fatal) se uma textura tiver `hash` fora de
 * `blake3:<64 hex>` ou `uri` com esquema (CONTRATO-CENA §3.5). Texturas ainda provisórias (procedurais `proc:`, blocos
 * `sha256:`, catálogo `https://`) só ficam válidas depois que as pontes gravam o arquivo; se a cena fosse enviada com
 * elas, o sidecar rejeitaria tudo, não haveria primeiro frame e a abertura travaria até o timeout (medido: 60 s).
 *
 * Aqui as texturas pendentes saem da cena enviada e os materiais que as usavam ficam só com a cor/fatores; a cena
 * completa é republicada quando as pontes terminam. Sem pendência devolve o MESMO objeto (preserva o diff de cenas).
 */
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';

const HASH_ENVIAVEL = /^blake3:[0-9a-f]{64}$/;
const URI_COM_ESQUEMA = /^[a-z][a-z0-9+.-]*:/i;

/** O sidecar aceitaria esta textura? (hash final do arquivo e `uri` relativa.) */
export function texturaEnviavel(textura: SceneTexture): boolean {
  return HASH_ENVIAVEL.test(textura.hash) && !URI_COM_ESQUEMA.test(textura.uri);
}

function semReferencias(material: SceneMaterial, removidas: ReadonlySet<string>): SceneMaterial {
  if (!material.textures?.some((t) => removidas.has(t.textureId))) return material;
  const { textures, textureMapping, ...resto } = material;
  const restantes = textures.filter((t) => !removidas.has(t.textureId));
  // `textureMapping` só vale com `textures`: sem nenhuma textura restante o mapeamento sai junto.
  return restantes.length > 0 ? { ...resto, textures: restantes, ...(textureMapping ? { textureMapping } : {}) } : resto;
}

/** A cena sem as texturas que o sidecar recusaria; os materiais ficam com a cor. Sem pendência: o próprio objeto. */
export function cenaEnviavel<T extends { textures: SceneTexture[]; materials: SceneMaterial[] }>(cena: T): T {
  if (cena.textures.every(texturaEnviavel)) return cena;
  const removidas = new Set(cena.textures.filter((t) => !texturaEnviavel(t)).map((t) => t.id));
  return {
    ...cena,
    textures: cena.textures.filter(texturaEnviavel),
    materials: cena.materials.map((material) => semReferencias(material, removidas)),
  };
}
