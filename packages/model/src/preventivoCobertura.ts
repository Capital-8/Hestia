import type { Id, Project } from './types.ts';

/*
 * COBERTURA DO PREVENTIVO POR VISTA (0.3.0): cada planta (padrão do nível ou planta adicional) guarda quais coberturas
 * estão ligadas. O desenho na tela, na prancha, no PDF e no DXF lê este mesmo estado; o padrão é tudo desligado.
 */

export const COBERTURAS_PREVENTIVA = ['extintores', 'hidrantes', 'detectores'] as const;
export type CoberturaPreventivaTipo = (typeof COBERTURAS_PREVENTIVA)[number];

export interface CoberturaPreventivaVista {
  extintores?: boolean;
  hidrantes?: boolean;
  detectores?: boolean;
}

type FonteCobertura = Pick<Project, 'levels'> & Partial<Pick<Project, 'planViews'>>;

/** Cobertura gravada na vista: planta adicional (`planId`) ou planta padrão do nível; ausente/inválida = nada ligado. */
export function coberturaPreventivaDaVista(p: FonteCobertura, levelId: Id, planId?: Id): CoberturaPreventivaVista {
  const pv = planId === undefined ? undefined : (p.planViews ?? []).find((x) => x.id === planId && x.levelId === levelId);
  const raw = pv ? pv.coberturaPreventiva : p.levels.find((l) => l.id === levelId)?.coberturaPreventiva;
  if (!raw || typeof raw !== 'object') return {};
  const out: CoberturaPreventivaVista = {};
  if (raw.extintores === true) out.extintores = true;
  if (raw.hidrantes === true) out.hidrantes = true;
  if (raw.detectores === true) out.detectores = true;
  return out;
}

/** Normaliza a cobertura para gravar: só verdadeiros; vazio = undefined (o campo some do arquivo). */
export function normalizarCoberturaPreventiva(c: CoberturaPreventivaVista | undefined): CoberturaPreventivaVista | undefined {
  if (!c || typeof c !== 'object') return undefined;
  const out: CoberturaPreventivaVista = {};
  if (c.extintores === true) out.extintores = true;
  if (c.hidrantes === true) out.hidrantes = true;
  if (c.detectores === true) out.detectores = true;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Alguma cobertura ligada nesta vista? */
export function temCoberturaPreventivaNaVista(p: FonteCobertura, levelId: Id, planId?: Id): boolean {
  const c = coberturaPreventivaDaVista(p, levelId, planId);
  return c.extintores === true || c.hidrantes === true || c.detectores === true;
}
