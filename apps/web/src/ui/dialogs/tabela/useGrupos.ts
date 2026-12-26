import { useMemo } from 'react';
import type { Project } from '@hestia/model';
import { cmpTexto, type Lang } from '../../../editor/i18n.ts';
import { agruparLinhas, type CamposDeGrupo, type Grupo } from './agrupar.ts';
import type { Agrupamento } from './modelo.ts';

/** Grupos das linhas já filtradas e ordenadas; null sem agrupamento. `campos` deve ser constante do módulo. */
export function useGrupos<R>(linhas: readonly R[], agrupar: Agrupamento, campos: CamposDeGrupo<R>, p: Project, lang: Lang): Grupo<R>[] | null {
  return useMemo(
    () => agruparLinhas(linhas, agrupar, campos, { niveis: p.levels.map((l) => l.id), comparar: (a, b) => cmpTexto(a, b, lang) }),
    [linhas, agrupar, campos, p.levels, lang],
  );
}
