import type { ResolvedLevel } from '@hestia/engine';
import { STAMP_PREVENTIVO_ID, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import type { ViewportParts } from './types.ts';
import { planPartsOf } from './viewports.ts';

/* O que a folha muda no desenho das vistas dela. Tela, PDF e worker precisam desenhar e guardar no cache pelo mesmo contexto. */

export interface ContextoDaFolha {
  /** Carimbo do preventivo: planta sem lote/marcas e com os nomes dos ambientes. */
  preventivo: boolean;
  /** A folha tem a tabela de sinalização (muda a tabela de incêndio). */
  comPlacas: boolean;
  /** Folha com vistas do preventivo: a planta padrão mantém os equipamentos preventivos. */
  manterPreventivo: boolean;
}

/** Indica se a folha contém vistas do preventivo (para manter equipamentos preventivos visíveis na planta padrão). */
export function ehFolhaPreventiva(s: Pick<Sheet, 'viewports'>): boolean {
  return s.viewports.some((v) =>
    v.view.kind === 'preventivoTable' ||
    v.view.kind === 'preventivoNotes' ||
    v.view.kind === 'detalhePreventivo' ||
    v.view.kind === 'planoEmergencia' ||
    (v.view.kind === 'mepTable' && v.view.table === 'incendio'),
  );
}

export function contextoDaFolha(s: Pick<Sheet, 'viewports' | 'stamp'>): ContextoDaFolha {
  return {
    preventivo: s.stamp?.templateId === STAMP_PREVENTIVO_ID,
    comPlacas: s.viewports.some((x) => x.view.kind === 'mepTable' && x.view.table === 'placas'),
    manterPreventivo: ehFolhaPreventiva(s),
  };
}

/** Parte do contexto que entra na chave do cache (vazia numa folha comum). */
export function chaveDoContexto(c: ContextoDaFolha): string {
  return `${c.preventivo ? 'preventivo' : ''}${c.comPlacas ? ':comPlacas' : ''}${c.manterPreventivo ? ':mantemPreventivo' : ''}`;
}

/** Planta de uma vista com o contexto da folha. */
export function planDaFolha(p: Project, v: SheetViewport, lang: Lang, c: Partial<ContextoDaFolha> = {}, resolved?: ResolvedLevel): ViewportParts {
  if (v.view.kind !== 'plan') throw new Error('planDaFolha: a vista não é uma planta');
  return planPartsOf(p, v.view.levelId, v, lang, v.view.planId, undefined, {
    ...(c.preventivo ? { semLoteEMarcas: true, exibirNomesAmbientes: true } : {}),
    ...(c.manterPreventivo ? { manterPreventivo: true } : {}),
    ...(resolved ? { resolved } : {}),
  });
}
