/**
 * Geometria de papel usada pelas ações de prancha (docs/ia/PLANO.md §5, frente a2).
 *
 * Espelha as funções puras de `editor/sheetActions.ts` (`nextSheetNumber`, `defaultViewSize`, `clampedAt`, `freeSpot`)
 * para a ação continuar headless, sem depender de i18n, `@hestia/render` ou do controlador. As regras são as mesmas:
 * primeira posição livre na grade de 10 mm, longe do carimbo; vista encaixada na área de desenho.
 */

import {
  projectSheets,
  sheetInnerBox,
  stampBoxOf,
  type Project,
  type Sheet,
  type SheetViewSource,
} from '@hestia/model';

const PASSO_GRADE = 10;
export const STAMP_W = 120;
const STAMP_H = 44;
const STAMP_ROW = 8;

type Folha = Pick<Sheet, 'size' | 'orientation' | 'margin'>;
type Tamanho = { w: number; h: number };
type Caixa = { x: number; y: number; w: number; h: number };

const TAMANHO_PADRAO: Record<SheetViewSource['kind'], Tamanho> = {
  plan: { w: 180, h: 130 },
  areaPlan: { w: 180, h: 130 },
  esquemaQuadro: { w: 200, h: 250 },
  areaTable: { w: 120, h: 120 },
  scheduleTable: { w: 200, h: 120 },
  armaduraDetail: { w: 180, h: 130 },
  sheetList: { w: 180, h: 100 },
  mepLegend: { w: 130, h: 60 },
  loadSchedule: { w: 230, h: 120 },
  mepTable: { w: 210, h: 140 },
  preventivoTable: { w: 200, h: 60 },
  preventivoNotes: { w: 200, h: 80 },
  tabelaDimensionamentoHidraulico: { w: 180, h: 130 },
  unifilar: { w: 160, h: 110 },
  section: { w: 180, h: 100 },
  familyDetail: { w: 180, h: 130 },
  detalhePreventivo: { w: 180, h: 130 },
  planoEmergencia: { w: 250, h: 170 },
  '3d': { w: 180, h: 130 },
  freeText: { w: 80, h: 30 },
  freeImage: { w: 50, h: 50 },
};

/** Número seguinte da prancha: A-101, A-102, … a partir do que já existe. */
export function proximoNumeroPrancha(p: Pick<Project, 'sheets'>): string {
  const usados = new Set(projectSheets(p).map((s) => s.number));
  let n = 101 + projectSheets(p).length;
  while (usados.has(`A-${n}`)) n++;
  return `A-${n}`;
}

/** Altura do carimbo: cabeçalho e quatro linhas, mais uma linha por revisão. */
export const alturaCarimbo = (s: Pick<Sheet, 'revisions'>): number =>
  STAMP_H + (s.revisions?.length ?? 0) * STAMP_ROW;

function sobrepoe(a: Caixa, b: Caixa): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Caixa do carimbo na folha (canto inferior direito, crescendo com as revisões). */
function caixaCarimbo(s: Pick<Sheet, 'size' | 'orientation' | 'margin' | 'revisions'> & Partial<Pick<Sheet, 'paperMm'>>): Caixa {
  const box = sheetInnerBox(s);
  return { x: box.x1 - STAMP_W, y: box.y0, w: STAMP_W, h: alturaCarimbo(s) };
}

/** Tamanho padrão de uma vista, reduzido para caber na área de desenho. */
export function tamanhoPadraoVista(s: Folha, kind: SheetViewSource['kind']): Tamanho {
  const box = sheetInnerBox(s);
  const quer = TAMANHO_PADRAO[kind];
  return { w: Math.min(quer.w, box.x1 - box.x0), h: Math.min(quer.h, box.y1 - box.y0) };
}

/** Limita a posição para a caixa da vista ficar inteira dentro da área de desenho. */
export function encaixarNaFolha(s: Folha, size: Tamanho, at: { x: number; y: number }): { x: number; y: number } {
  const box = sheetInnerBox(s);
  return {
    x: Math.min(Math.max(at.x, box.x0), box.x1 - size.w),
    y: Math.min(Math.max(at.y, box.y0), box.y1 - size.h),
  };
}

/**
 * Primeiro lugar da grade (10 mm, de baixo para cima) em que a caixa cabe na área de desenho sem tocar as vistas
 * existentes nem o carimbo. Sem lugar livre, o canto inferior esquerdo.
 */
export function pontoLivre(
  s: Pick<Sheet, 'size' | 'orientation' | 'margin' | 'viewports' | 'revisions'> & Partial<Pick<Sheet, 'paperMm' | 'stamp'>>,
  size: Tamanho,
  p?: Pick<Project, 'stampTemplates'>,
): { x: number; y: number } {
  const box = sheetInnerBox(s);
  const carimbo = p && s.stamp ? stampBoxOf(p, { ...s, stamp: s.stamp }) : caixaCarimbo(s);
  const ocupado = (r: Caixa): boolean =>
    sobrepoe(r, carimbo) || s.viewports.some((v) => sobrepoe(r, { x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h }));
  for (let y = box.y0; y + size.h <= box.y1 + 1e-6; y += PASSO_GRADE) {
    for (let x = box.x0; x + size.w <= box.x1 + 1e-6; x += PASSO_GRADE) {
      if (!ocupado({ x, y, w: size.w, h: size.h })) return { x, y };
    }
  }
  return { x: box.x0, y: box.y0 };
}
