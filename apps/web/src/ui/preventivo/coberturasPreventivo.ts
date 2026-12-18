import type { Id, Project } from '@hestia/model';
import type { PreviewItem } from '@hestia/tools';
import { previasDeCoberturaDaVista, previasDeDetectores, previasDeExtintores, previasDeHidrantes } from '@hestia/render';

import type { CoberturaPreventivo } from './preventivoStore.ts';

/** Quem calcula a pintura de cada cobertura; a fonte única das geometrias está no render. */
export const COBERTURAS_PREVENTIVO: Record<CoberturaPreventivo, (p: Project, nivelId: Id) => { previas: PreviewItem[]; passoAumentado: boolean }> = {
  extintores: previasDeExtintores,
  hidrantes: previasDeHidrantes,
  detectores: previasDeDetectores,
};

export { previasDeCoberturaDaVista };
