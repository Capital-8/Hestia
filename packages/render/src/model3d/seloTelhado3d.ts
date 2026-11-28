import { extendBandsToProfile } from '@hestia/engine';
import type { ResolvedLevel, ResolvedWall } from '@hestia/engine';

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
    const layers = rw.layers.map((l) => ({ ...l, bands: extendBandsToProfile(l.bands, rw.a, rw.u, rw.length, selo) }));
    walls[id] = { ...rw, layers, layersSeal: layers } satisfies ResolvedWall;
    mudou = true;
  }
  return mudou ? { ...r, walls } : r;
}
