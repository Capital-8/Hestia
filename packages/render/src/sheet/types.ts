import type { MultiPolygon } from '@hestia/geom';

/**
 * Lista de desenho de uma prancha (decisão 0022), em mm de papel: origem no canto inferior esquerdo da folha e y para
 * cima, como o PDF. Cada grupo é pintado em ordem; grupo com `clip` só aparece dentro do retângulo (a caixa da vista).
 */
export interface SheetPoint {
  x: number;
  y: number;
}

export interface SheetRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SheetFill {
  polygons: MultiPolygon;
  /** Cor já misturada com o branco do papel (a transparência não sai no papel). */
  color: string;
  /** Papel na composição (ex.: `armadura:dot` é desenhado por cima das hachuras). */
  role?: string;
}

export interface SheetPath {
  pts: SheetPoint[];
  closed: boolean;
  widthMm: number;
  /** Traço afinado para caber no papel: a largura (mm) da pena definida; `widthMm` é a que sai. */
  afinadaDeMm?: number;
  color: string;
  /** [traço, vão] em mm. */
  dashMm?: [number, number];
  /** Papel na composição (ex.: `hatch` é a hachura do preenchimento; os demais traços vêm depois). */
  role?: string;
}

export interface SheetText {
  at: SheetPoint;
  text: string;
  sizeMm: number;
  /** Graus, anti-horário (como o PDF). */
  rotation: number;
  center: boolean;
  color: string;
  /** Letra em negrito (ausente = normal). */
  bold?: boolean;
  /** Texto de anotação que precisa ficar inteiro dentro do quadro da vista (empurrado para dentro na montagem). */
  limitarAoQuadro?: boolean;
}

/** Imagem raster na folha (logotipo, imagem livre): caixa em mm de papel, y para cima, `src` em data URL PNG/JPEG. */
export interface SheetImage {
  at: SheetPoint;
  w: number;
  h: number;
  src: string;
}

export interface SheetGroup {
  clip: SheetRect | null;
  fills: SheetFill[];
  paths: SheetPath[];
  texts: SheetText[];
  /** Imagens do grupo (ausente = nenhuma). */
  images?: SheetImage[];
}

/**
 * Hachura vetorial de uma vista na tela: guarda o passo em mm de papel e a região para a SVG trocar as linhas densas
 * (período em pixels abaixo de `HATCH_MIN_PX`) por uma cor média leve, sem cobrir o desenho de linhas. Os índices
 * apontam para as listas de `ViewportParts`: os traços da hachura ficam no começo de `paths` e os pontos/trechos em
 * `fills[fillStart .. fillStart+fillCount)`. Não entra na lista de papel/PDF/DXF.
 */
export interface HachuraDeTela {
  /** Passo entre linhas paralelas, em mm de papel. */
  pitchMm: number;
  /** Cor da hachura já misturada ao papel. */
  color: string;
  /** Fração média pintada pelo padrão (0..1), usada como opacidade da cor média. */
  cobertura: number;
  /** Polígonos da região hachurada, em mm de papel (regra par-ímpar). */
  polygons: MultiPolygon;
  /** Preenchimento de base depois do qual a cor média entra na ordem dos `fills` (-1 = antes de todos). */
  afterFill: number;
  /** Primeiro preenchimento de pontos da hachura em `fills`. */
  fillStart: number;
  /** Quantidade de preenchimentos de pontos da hachura em `fills`. */
  fillCount: number;
  /** Primeiro traço da hachura em `paths`. */
  pathStart: number;
  /** Quantidade de traços da hachura em `paths`. */
  pathCount: number;
  /** Padrão de tamanho real: abaixo do período mínimo na tela é omitido (não vira cor média/mancha). */
  omitir?: boolean;
}

export interface SheetDrawList {
  widthMm: number;
  heightMm: number;
  groups: SheetGroup[];
}

/** Partes de uma vista já na coordenada da folha (mm), antes de entrarem num grupo com recorte. */
export type ViewportParts = Pick<SheetGroup, 'fills' | 'paths' | 'texts' | 'images'> & {
  /** Hachuras vetoriais da vista para a tela escolher entre linhas e cor média pelo zoom (não vai para PDF/DXF). */
  hachuras?: HachuraDeTela[];
};

export const emptyParts = (): ViewportParts => ({ fills: [], paths: [], texts: [] });

