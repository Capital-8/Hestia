import { coberturaDeHidrantes } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import type { PreviewItem } from '@hestia/tools';
import { previasDeCobertura } from './coberturaExtintores.ts';

/** Cache por projeto imutável e nível: alternar/redesenhar o alcance não refaz o cálculo pesado. */
const CACHE_HIDRANTES = new WeakMap<Project, Map<Id, { previas: PreviewItem[]; passoAumentado: boolean }>>();

/** Alcance dos hidrantes e mangotinhos pintado na planta (M95): azul onde a mangueira chega a pé, vermelho onde não chega. */
export function previasDeHidrantes(p: Project, nivelId: Id): { previas: PreviewItem[]; passoAumentado: boolean } {
  let porNivel = CACHE_HIDRANTES.get(p);
  const guardado = porNivel?.get(nivelId);
  if (guardado) return guardado;
  const c = coberturaDeHidrantes(p, nivelId);
  const resultado = c.grade === null || c.hidrantes === 0
    ? { previas: [], passoAumentado: false }
    : { previas: previasDeCobertura(c.grade, c.alcancada, { sim: 'reached', nao: 'uncovered' }), passoAumentado: c.grade.passoAumentado };
  if (!porNivel) { porNivel = new Map(); CACHE_HIDRANTES.set(p, porNivel); }
  porNivel.set(nivelId, resultado);
  return resultado;
}
