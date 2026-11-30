import { extendBandsToProfile, wallLayerBandsAfterJunction } from '@hestia/engine';
import type { JunctionLevel, LayerBand, ResolvedLayer, ResolvedLevel, ResolvedWall } from '@hestia/engine';

/**
 * Faixas da camada já recortadas pela junção (piso/laje) e, no 3D, estendidas até o **perfil de selo** do telhado
 * (ficha W73) apenas nos trechos cujo topo realmente encosta no perfil de corte (`profileTop`): o que foi rebaixado
 * pela laje ou por um vão fica intacto, evitando sobreposição.
 */
export function faixas3dDaCamada(jl: JunctionLevel | undefined, rw: ResolvedWall, l: ResolvedLayer): LayerBand[] {
  const faixas = wallLayerBandsAfterJunction(jl, rw, l);
  const selo = rw.profileTopSeal;
  if (!selo || rw.layers === rw.layersSeal) return faixas;
  return extendBandsToProfile(faixas, rw.a, rw.u, rw.length, selo, rw.profileTop);
}

/**
 * Estende o topo das camadas da parede anexada ao telhado até o **perfil de selo** (ficha W73): a face inferior mais
 * alta entre o eixo e as duas faces da espessura, em vez do corte pela face mais baixa. É o que fecha a cunha aberta
 * na junção parede/telhado (a sobreposição fica dentro da espessura do telhado).
 *
 * Fora do 3D — planta, quantitativos, corte — valem as camadas originais (`layers`, corte), que não são tocadas aqui.
 * Devolve o mesmo nível quando nenhuma parede tem selo ou quando ele já foi aplicado (idempotente).
 */
export function paredesComSeloDeTelhado(r: ResolvedLevel): ResolvedLevel {
  let mudou = false;
  const walls: ResolvedLevel['walls'] = {};
  for (const [id, rw] of Object.entries(r.walls)) {
    const selo = rw.profileTopSeal;
    if (!selo || rw.layers === rw.layersSeal) {
      walls[id] = rw;
      continue;
    }
    const layers = rw.layers.map((l) => ({ ...l, bands: extendBandsToProfile(l.bands, rw.a, rw.u, rw.length, selo, rw.profileTop) }));
    walls[id] = { ...rw, layers, layersSeal: layers } satisfies ResolvedWall;
    mudou = true;
  }
  return mudou ? { ...r, walls } : r;
}
