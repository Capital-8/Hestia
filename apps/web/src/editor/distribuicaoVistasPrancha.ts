import {
  escalaDaParteDetalheArmadura,
  kindDoSeletorDetalheArmadura,
  sheetDimsMm,
  stampBoxOf,
  type Id,
  type Project,
  type Sheet,
  type SheetViewSource,
  type SheetViewport,
} from '@hestia/model';
import {
  armaduraDetailContentMm,
  distribuirVistas,
  ESCALAS_PADRAO_DISTRIBUICAO,
  type FolhaEntrada,
  type OpcoesDistribuicao,
  type RetanguloMm,
  type ResultadoDistribuicao,
  type VistaDistribuivel,
} from '@hestia/render';

/*
 * Ponte entre as pranchas do app e o distribuidor puro de vistas (`distribuirVistas`): mede a folha com margens e selo
 * reais do projeto, monta as vistas de armadura com os tamanhos em todas as escalas padrão e tabelas em papel, e
 * devolve posição e escala prontas para virarem `SheetViewport`.
 */

export type VistaArmadura = Extract<SheetViewSource, { kind: 'armaduraDetail' }>;

export function folhaDaPrancha(
  p: Project,
  sheet: Pick<Sheet, 'size' | 'orientation' | 'margin' | 'margins' | 'paperMm' | 'titleBlock' | 'revisions'> & Partial<Pick<Sheet, 'stamp'>>,
  obstaculos?: readonly RetanguloMm[],
): FolhaEntrada {
  const dims = sheetDimsMm(sheet);
  const selo = stampBoxOf(p, sheet);
  return {
    larguraMm: dims.w,
    alturaMm: dims.h,
    margem: sheet.margin,
    ...(sheet.margins ? { margens: sheet.margins } : {}),
    selo,
    ...(obstaculos && obstaculos.length > 0 ? { obstaculos } : {}),
  };
}

export function obstaculosDosViewports(viewports: readonly SheetViewport[]): RetanguloMm[] {
  return viewports.map((v) => ({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h }));
}

export function vistaDeArmaduraDistribuivel(
  p: Project,
  view: VistaArmadura,
  id: string,
  elemento?: string,
): VistaDistribuivel {
  const kind = kindDoSeletorDetalheArmadura(p, view);
  const escala = escalaDaParteDetalheArmadura(kind ?? 'beam', view.part);
  const dimensoes: Record<number, { w: number; h: number }> = {};
  for (const s of ESCALAS_PADRAO_DISTRIBUICAO) {
    const size = armaduraDetailContentMm(p, view, s);
    dimensoes[s] = { w: size.w, h: size.h };
  }
  const base = dimensoes[escala] ?? armaduraDetailContentMm(p, view, escala);
  const tipo = view.part === 'elevation' ? 'elevacao' : view.part === 'section' ? 'corte' : 'planta';
  return {
    id,
    tipo,
    ...(elemento !== undefined ? { elemento } : {}),
    w: base.w,
    h: base.h,
    escala,
    dimensoes,
  };
}

export function vistaDeTabelaDistribuivel(
  size: { w: number; h: number },
  id: string,
  elemento?: string,
): VistaDistribuivel {
  return {
    id,
    tipo: 'tabela',
    ...(elemento !== undefined ? { elemento } : {}),
    w: size.w,
    h: size.h,
    escala: 100,
    escalavel: false,
  };
}

export function distribuirVistasDaPrancha(
  vistas: readonly VistaDistribuivel[],
  folha: FolhaEntrada,
  opcoes: OpcoesDistribuicao = {},
): ResultadoDistribuicao {
  return distribuirVistas(vistas, folha, opcoes);
}

/** Prancha nova no mesmo formato/molde da primeira, com numeração seguinte do projeto. */
export function novaPranchaDoMolde(base: Sheet, novo: Sheet): Sheet {
  return {
    ...novo,
    name: base.name,
    size: base.size,
    orientation: base.orientation,
    margin: base.margin,
    margins: base.margins ? { ...base.margins } : undefined,
    ...(base.paperMm ? { paperMm: { ...base.paperMm } } : {}),
    ...(base.stamp ? { stamp: { ...base.stamp } } : {}),
    ...(base.discipline ? { discipline: base.discipline } : {}),
    titleBlock: { ...base.titleBlock },
    viewports: [],
  };
}

export function viewportDaVistaDistribuida(
  v: { x: number; y: number; w: number; h: number; escala: number },
  view: SheetViewSource,
  id: Id,
): SheetViewport {
  return {
    id,
    view,
    at: { x: v.x, y: v.y },
    size: { w: v.w, h: v.h },
    scale: v.escala,
  };
}
