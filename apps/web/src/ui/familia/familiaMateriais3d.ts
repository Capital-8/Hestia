import { useMemo } from 'react';
import { useProject } from '../../editor/controller.ts';
import { combinarMateriaisComPacote } from '../../editor/garantirMateriaisPacote.ts';
import { useI18n } from '../../editor/i18n.ts';
import { montarMateriaisFamilia, type MapaMateriaisFamilia } from './materiaisFamilia.ts';

/*
 * Integra o catálogo único de materiais (`catalogoMateriaisUnico.ts`) e os materiais do projeto ao editor 3D de móveis
 * (E9): devolve os `Material[]` para as esferas PBR (`MaterialSphereThumb`), o mapa id → `#rrggbb` para o
 * `VisualizadorFamilia` e o mapa id → `Material` (aparência completa: textura, escala/veio e rugosidade) para o 3D.
 */

export { montarMateriaisFamilia, nomeDoMaterialFamilia, type MapaMateriaisFamilia } from './materiaisFamilia.ts';

/** Hook React que mantém a lista e o mapa de cores sincronizados com os materiais do projeto ativo (inclui pacote PBR). */
export function useMateriaisFamilia(): MapaMateriaisFamilia {
  const projetoMats = useProject().materials;
  const lang = useI18n((s) => s.lang);
  return useMemo(() => montarMateriaisFamilia(Object.values(combinarMateriaisComPacote(projetoMats, lang))), [projetoMats, lang]);
}
