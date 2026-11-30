import {
  ACABAMENTOS_MOVEIS,
  CATALOGO_PADRAO,
  materialDoAcabamento,
  type Material,
} from '@hestia/model';
import { useMemo } from 'react';
import { useProject } from '../../editor/controller.ts';

/*
 * Integra o catálogo de acabamentos de marcenaria (`ACABAMENTOS_MOVEIS`) e os materiais do projeto ao editor 3D
 * de móveis (E9): devolve os `Material[]` para as esferas PBR (`MaterialSphereThumb`) e o mapa id → `#rrggbb` para
 * `VisualizadorFamilia`.
 */

const CORES_PADRAO_MOVEL: Readonly<Record<string, string>> = {
  corpo: '#d8b98b',
  mat_porta: '#e9d6b4',
  mat_tampo: '#8c6a4a',
  mat_fundo: '#b9b2a6',
};

export interface MapaMateriaisFamilia {
  lista: Material[];
  cores: Record<string, string>;
}

/** Constrói a lista unificada de materiais (padrões do móvel + projeto, sem repetição de id) e o mapa de cores 3D. */
export function montarMateriaisFamilia(materiaisProjeto: readonly Material[] = []): MapaMateriaisFamilia {
  const porId = new Map<string, Material>();
  const cores: Record<string, string> = { ...CORES_PADRAO_MOVEL };

  for (const ch of CATALOGO_PADRAO.chapas) {
    if (ch.cor !== undefined) cores[ch.id] = ch.cor;
  }
  for (const a of ACABAMENTOS_MOVEIS) {
    const m = materialDoAcabamento(a);
    porId.set(m.id, m);
    cores[m.id] = m.color;
  }
  for (const m of materiaisProjeto) {
    if (!porId.has(m.id)) porId.set(m.id, m);
    cores[m.id] = m.color;
  }

  return {
    lista: Array.from(porId.values()),
    cores,
  };
}

/** Hook React que mantém a lista e o mapa de cores sincronizados com os materiais do projeto ativo. */
export function useMateriaisFamilia(): MapaMateriaisFamilia {
  const projetoMats = useProject().materials;
  return useMemo(() => montarMateriaisFamilia(Object.values(projetoMats)), [projetoMats]);
}

/** Nome legível de um id de acabamento ou material. */
export function nomeDoMaterialFamilia(id: string | undefined, lista: readonly Material[]): string {
  if (id === undefined || id === '') return '—';
  return lista.find((m) => m.id === id)?.name ?? id;
}
