import { hatchLayers, type HatchKind, type HatchLayer } from '@hestia/model';
import type { DxfPoint } from './dxf.ts';

/**
 * Hachuras da região preenchida no DXF (entidade HATCH). Os padrões são os de `@hestia/model` (os mesmos da tela e da
 * prancha); aqui só viram os códigos do arquivo e ganham o nome do padrão correspondente no AutoCAD.
 */
export interface DxfPatternLine {
  /** Ângulo da reta, em graus. */
  angle: number;
  /** Deslocamento entre retas sucessivas: vetor no desenho (códigos 45 e 46), já girado. */
  offset: { x: number; y: number };
  /** Tracejado: comprimento pintado (positivo), ponto (0) e vazio (negativo), em metros; vazio = reta contínua. */
  dashes: number[];
  /** Origem da reta base (metros de desenho). */
  base?: { x: number; y: number };
}

/** Nome do padrão no AutoCAD por camada de `hatchLayers`; as demais saem como `HESTIA_<TIPO>`. */
const NOMES_EXPORTACAO: Readonly<Partial<Record<string, string>>> = {
  aggregate: 'AR-CONC',
  grains: 'AR-SAND',
  pebbles: 'GRAVEL',
  iron: 'ANSI31',
  ironSpaced: 'ANSI31',
  steel: 'ANSI32',
  stone: 'ANSI33',
  mesh: 'ANSI37',
  lightMetal: 'ANSI38',
  soil: 'EARTH',
  batt: 'INSUL',
  glass: 'GLASS',
  wood: 'WOOD1',
  water: 'WATER',
};

/**
 * Hachura (HATCH) de contornos fechados, o primeiro é o externo e os demais são furos. `solid` pinta com a cor; senão o
 * padrão vai pelas retas de `lines` (o AutoCAD guarda o padrão no próprio arquivo) girado de `angle` graus.
 */
export interface DxfHatchEntity {
  kind: 'hatch';
  layer: string;
  loops: ReadonlyArray<readonly DxfPoint[]>;
  /** Nome do padrão (`SOLID` ou o do tipo). */
  pattern: string;
  solid?: boolean;
  /** Giro do padrão, em graus (código 52). */
  angle?: number;
  lines?: readonly DxfPatternLine[];
  /** Escala do padrão (código 41): unidades de desenho por unidade do padrão. */
  scale?: number;
  /** Cor própria `#rrggbb` (cor verdadeira, código 420); ausente = ByLayer. */
  rgb?: string;
}

/** Uma HATCH a gravar: nome do padrão, escala e linhas. */
export interface DxfHatchPattern {
  pattern: string;
  scale: number;
  lines: DxfPatternLine[];
}

function linesOf(layer: HatchLayer, p: number, angleDeg: number): DxfPatternLine[] {
  const g = (angleDeg * Math.PI) / 180;
  const c = Math.cos(g);
  const s = Math.sin(g);
  const turn = (v: { x: number; y: number }): { x: number; y: number } => ({ x: (c * v.x - s * v.y) * p, y: (s * v.x + c * v.y) * p });
  return layer.families.map((f): DxfPatternLine => {
    const base = turn(f.origin);
    return {
      angle: (((f.angle + angleDeg) % 360) + 360) % 360,
      offset: turn(f.offset),
      dashes: f.dashes.map((v) => v * p),
      ...(base.x !== 0 || base.y !== 0 ? { base } : {}),
    };
  });
}

/**
 * As HATCH do padrão `kind` para o passo base `p` (metros de desenho), giradas de `angleDeg`: uma por camada (concreto
 * armado são duas, o agregado e as diagonais). Vazio para `solid` e `none`.
 */
export function dxfHatchPatterns(kind: HatchKind, p: number, angleDeg = 0): DxfHatchPattern[] {
  return hatchLayers(kind).map((layer) => ({
    pattern: NOMES_EXPORTACAO[layer.key] ?? `HESTIA_${kind.toUpperCase()}`,
    scale: layer.scale * p,
    lines: linesOf(layer, p, angleDeg),
  }));
}

/** Todas as retas do padrão `kind` (as camadas juntas). */
export function dxfPatternLines(kind: HatchKind, p: number, angleDeg = 0): DxfPatternLine[] {
  return dxfHatchPatterns(kind, p, angleDeg).flatMap((h) => h.lines);
}

/** Corpo da entidade HATCH (depois do cabeçalho comum e do ponto de elevação): padrão, contornos e linhas do padrão. */
export function writeHatch(
  e: DxfHatchEntity,
  handle: string,
  common: (handle: string, type: string) => void,
  rec: (code: number, value: string | number) => void,
  len: (v: number) => string,
  fmt: (v: number) => string,
): void {
  common(handle, 'HATCH');
  if (e.rgb && /^#[0-9a-fA-F]{6}$/.test(e.rgb)) rec(420, parseInt(e.rgb.slice(1), 16));
  rec(100, 'AcDbHatch');
  rec(10, len(0));
  rec(20, len(0));
  rec(30, len(0));
  rec(210, fmt(0));
  rec(220, fmt(0));
  rec(230, fmt(1));
  rec(2, e.pattern);
  rec(70, e.solid === true ? 1 : 0);
  rec(71, 0);
  rec(91, e.loops.length);
  e.loops.forEach((loop, i) => {
    // Contorno de polilinha (flag 2); o primeiro é o externo (flag 1 junto).
    rec(92, i === 0 ? 3 : 2);
    rec(72, 0);
    rec(73, 1);
    rec(93, loop.length);
    for (const pt of loop) { rec(10, len(pt.x)); rec(20, len(pt.y)); }
    rec(97, 0);
  });
  rec(75, 0);
  rec(76, 1);
  if (e.solid !== true) {
    rec(52, fmt(e.angle ?? 0));
    rec(41, fmt(e.scale ?? 1));
    rec(77, 0);
    const lines = e.lines ?? [];
    rec(78, lines.length);
    for (const ln of lines) {
      rec(53, fmt(ln.angle));
      rec(43, len(ln.base?.x ?? 0));
      rec(44, len(ln.base?.y ?? 0));
      rec(45, len(ln.offset.x));
      rec(46, len(ln.offset.y));
      rec(79, ln.dashes.length);
      for (const d of ln.dashes) rec(49, len(d));
    }
  }
  rec(47, fmt(1));
  rec(98, 0);
}
