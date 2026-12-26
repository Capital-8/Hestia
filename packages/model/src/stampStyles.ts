import type { StampElement, StampTemplate } from './stamp.ts';
import type { StampGridCell, StampGridEl } from './stampGrid.ts';
import { gridCells } from './stampGrid.ts';

/**
 * Estilos prontos do selo: mudam negrito, cor, fundo e espessura das linhas do selo inteiro, sem mexer no conteúdo nem
 * nas medidas. As cores têm contraste alto e continuam legíveis em impressão preto e branco.
 */
export type StampStyleId = 'technical' | 'highlight' | 'light' | 'dark';

export interface StampStyle {
  id: StampStyleId;
  /** Chave do nome no dicionário da interface. */
  textKey: string;
}

export const STAMP_STYLES: readonly StampStyle[] = [
  { id: 'technical', textKey: 'selo_estilo_tecnico' },
  { id: 'highlight', textKey: 'selo_estilo_destaque' },
  { id: 'light', textKey: 'selo_estilo_leve' },
  { id: 'dark', textKey: 'selo_estilo_escuro' },
];

/** Papel da célula dentro do selo, pelo campo que ela mostra. */
type Role = 'work' | 'title' | 'number' | 'other';

const roleOf = (c: StampGridCell): Role => {
  switch (c.field) {
    case 'project':
    case 'preventiveTitle':
      return 'work';
    case 'sheetName':
    case 'sheetTitle':
      return 'title';
    case 'sheetNumber':
      return 'number';
    default:
      return 'other';
  }
};

type Paint = Partial<Pick<StampGridCell, 'bold' | 'color' | 'fill'>>;

interface Look {
  gridMm: number;
  frameMm: number;
  /** Papel dado à primeira linha quando o selo não tem campo principal; ausente = o estilo não pinta célula principal. */
  lead?: Role;
  cell: (role: Role) => Paint;
}

const LOOKS: Record<StampStyleId, Look> = {
  technical: { gridMm: 0.25, frameMm: 0.7, cell: (r) => (r === 'other' ? {} : { bold: true }) },
  highlight: {
    lead: 'title',
    gridMm: 0.25,
    frameMm: 0.7,
    cell: (r) => (r === 'number' || r === 'title' ? { bold: true, color: '#0b2545', fill: '#d6e0ec' } : r === 'work' ? { bold: true, color: '#0b2545' } : {}),
  },
  light: { gridMm: 0.13, frameMm: 0.35, cell: (r) => (r === 'number' ? { bold: true, color: '#2b3036' } : { color: '#2b3036' }) },
  dark: { lead: 'work', gridMm: 0.25, frameMm: 0.7, cell: (r) => (r === 'work' || r === 'number' ? { bold: true, color: '#ffffff', fill: '#1f2933' } : r === 'title' ? { bold: true } : {}) },
};

/** Célula que não diz nada além da posição: não precisa ficar na lista. */
const isBare = (c: StampGridCell): boolean => Object.keys(c).every((k) => k === 'r' || k === 'c');

/**
 * `firstRow`: selo sem campo de obra, título ou número. Destaque e Escuro pintam então a primeira linha do quadro, como
 * a célula principal de cada um, para o clique ter sempre efeito visível.
 */
function paintGrid(g: StampGridEl, look: Look, firstRow: boolean): StampGridEl {
  const cells = gridCells(g).flatMap((cell): StampGridCell[] => {
    const next: StampGridCell = { ...cell };
    delete next.bold;
    delete next.color;
    delete next.fill;
    const role = firstRow && next.r === 0 && look.lead !== undefined ? look.lead : roleOf(next);
    const painted = { ...next, ...look.cell(role) };
    return isBare(painted) ? [] : [painted];
  });
  return { ...g, cells, widthMm: g.widthMm === 0 ? 0 : look.gridMm };
}

export function aplicarEstiloDoSelo(template: StampTemplate, estilo: StampStyleId): StampTemplate {
  const look = LOOKS[estilo];
  if (!look) return template;
  const first = template.elements.find((e) => e.kind === 'grid');
  const noRole = !template.elements.some((e) => e.kind === 'grid' && e.cells.some((c) => roleOf(c) !== 'other'));
  const elements = template.elements.map((e): StampElement => {
    if (e.kind === 'grid') return paintGrid(e, look, noRole && e === first);
    if ((e.kind === 'line' || e.kind === 'rect') && e.widthMm > 0) return { ...e, widthMm: look.gridMm };
    return e;
  });
  return { ...template, elements, frameMm: template.frameMm === 0 ? 0 : look.frameMm };
}
