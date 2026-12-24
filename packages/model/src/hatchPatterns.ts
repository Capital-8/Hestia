/**
 * Definição ÚNICA dos padrões de hachura: planta (GPU, software e CPU), folha/PDF, DXF, miniaturas e cortes esquemáticos
 * leem daqui. Um padrão é uma lista de camadas; cada camada é um conjunto de famílias de retas (tracejadas ou não),
 * medidas em múltiplos do passo base `p` da vista (0,05 m na tela; 1,5 mm de papel em prancha).
 */
import { HATCH_DATA, type HatchDataKey, type HatchRow } from './hatchPatternData.ts';
import type { TamanhoPeca } from './materialSuperficie.ts';
import type { HatchKind } from './types.ts';

/** Família de retas: a reta `k` passa por `origem + k·deslocamento`, e os traços começam nesse ponto. */
export interface HatchFamily {
  /** Ângulo das retas, em graus. */
  angle: number;
  origin: { x: number; y: number };
  offset: { x: number; y: number };
  /** Comprimentos alternados: > 0 pintado, 0 ponto, < 0 vazio. Vazio = reta contínua. */
  dashes: readonly number[];
  /** Traço com a espessura do ponto (o padrão de pontos). */
  thick?: boolean;
}

export interface HatchLayer {
  /** Nome neutro da camada (a exportação traduz para o nome do padrão no formato de destino). */
  key: HatchDataKey | HatchKind;
  /** Passo base por unidade nativa do padrão (1 nos padrões próprios). */
  scale: number;
  families: readonly HatchFamily[];
}

/** Forma "resolvida" de uma família, pronta para os geradores e o shader (em múltiplos de `p`). */
export interface HatchFamilyResolved {
  cos: number;
  sin: number;
  /** Posição normal e fase ao longo da reta base. */
  s0: number;
  u0: number;
  /** Distância normal entre retas (positiva) e avanço da fase de uma reta para a seguinte. */
  spacing: number;
  shift: number;
  dashes: readonly number[];
  /** Soma dos comprimentos; 0 = reta contínua. */
  period: number;
  thick: boolean;
}

/** Linha própria: `on`/`off` tracejam, `phase` é o início ao longo da reta e `shift` o deslocamento ao lado dela. */
function own(angle: number, pitch: number, extra: { on?: number; off?: number; phase?: number; shift?: number } = {}): HatchFamily {
  const a = (angle * Math.PI) / 180;
  const u = { x: Math.cos(a), y: Math.sin(a) };
  const n = { x: -u.y, y: u.x };
  const { on, off, phase = 0, shift = 0 } = extra;
  return {
    angle,
    origin: { x: n.x * shift + u.x * phase, y: n.y * shift + u.y * phase },
    offset: { x: n.x * pitch, y: n.y * pitch },
    dashes: on !== undefined && off !== undefined ? [on, -off] : [],
  };
}

function fromData(key: HatchDataKey): HatchLayer {
  const d = HATCH_DATA[key];
  const k = d.escala;
  const families = (d.linhas as readonly HatchRow[]).map(([angle, x0, y0, dx, dy, dashes]): HatchFamily => ({
    angle,
    origin: { x: x0 * k, y: y0 * k },
    offset: { x: dx * k, y: dy * k },
    dashes: (dashes ?? []).map((v) => v * k),
  }));
  return { key, scale: k, families };
}

const ownLayer = (key: HatchKind, families: HatchFamily[]): HatchLayer[] => [{ key, scale: 1, families }];

const LAYERS: Record<HatchKind, () => HatchLayer[]> = {
  none: () => [],
  solid: () => [],
  concrete: () => [fromData('aggregate')],
  rcConcrete: () => [fromData('aggregate'), fromData('ironSpaced')],
  diagonal: () => [fromData('iron')],
  brick: () => [fromData('iron')],
  steel: () => [fromData('steel')],
  aluminum: () => [fromData('lightMetal')],
  stone: () => [fromData('stone')],
  cross: () => [fromData('mesh')],
  gravel: () => [fromData('pebbles')],
  sand: () => [fromData('grains')],
  earth: () => [fromData('soil')],
  insulation: () => [fromData('batt')],
  woolZigzag: () => [fromData('batt')],
  glass: () => [fromData('glass')],
  timber: () => [fromData('wood')],
  water: () => [fromData('water')],
  gesso: () => ownLayer('gesso', [own(0, 1, { on: 10 / 16, off: 6 / 16 })]),
  dots: () => ownLayer('dots', [{ ...own(0, 1, { on: 0.25, off: 0.75, phase: 0.5 }), thick: true }]),
  cmu: () => ownLayer('cmu', [own(0, 3), own(90, 3)]),
  exposedBrick: () => ownLayer('exposedBrick', [own(0, 1.5), own(90, 3, { on: 1.5, off: 1.5 })]),
  eps: () => ownLayer('eps', [own(0, 1.2, { on: 0.3, off: 0.9 })]),
  gypsum: () => ownLayer('gypsum', [own(45, 2, { on: 3, off: 1 })]),
  timberEnd: () => ownLayer('timberEnd', [own(45, 2.4), own(135, 2.4)]),
  horizontal: () => ownLayer('horizontal', [own(0, 1)]),
  vertical: () => ownLayer('vertical', [own(90, 1)]),
  // Juntas ortogonais alinhadas ao mundo (grade de piso): retas a 0° e 90°, passo = largura × altura da peça.
  tileGrid: () => ownLayer('tileGrid', [own(0, 1), own(90, 1)]),
  // Réguas/deck: linhas contínuas no comprimento e juntas de topo em fiadas alternadas (meia régua de defasagem).
  planks: () => ownLayer('planks', [
    own(0, 1),
    own(90, 4, { on: 1, off: 1 }),
    own(90, 4, { on: 1, off: 1, shift: -2, phase: 1 }),
  ]),
  fill: () => ownLayer('fill', [own(45, 1.5, { on: 2, off: 2 }), own(135, 1.5, { on: 2, off: 2, phase: 2 })]),
  grass: () => ownLayer('grass', [
    own(65, 2.4, { on: 0.55, off: 2.45 }),
    own(90, 2.4, { on: 0.65, off: 2.35, phase: 0.25 }),
    own(115, 2.4, { on: 0.55, off: 2.45, phase: 0.5 }),
  ]),
};

/** Todos os tipos de hachura. */
export const HATCH_KINDS = Object.keys(LAYERS) as HatchKind[];

/**
 * Módulo de referência das tramas (pedra, grama, concreto, terra...): 1 m de peça vale 0,05 m de passo base, o mesmo
 * passo do padrão de tela. Assim o tamanho real 1×1 mantém a densidade atual e 2×2 dobra o módulo.
 */
const REF_TRAMA_M = 0.05;

interface EscalaPadrao {
  /** Metros por unidade nativa do padrão em x e y. */
  kx: number;
  ky: number;
}

/**
 * Escala por eixo (metros por unidade do padrão) para o tamanho real da peça. Padrões de peça (grade, régua, fiada,
 * bloco, ponto, diagonal) mapeiam as dimensões pedidas à célula nativa; as tramas usam o módulo de referência.
 */
function escalaDoTamanho(kind: HatchKind, t: TamanhoPeca | undefined): EscalaPadrao | undefined {
  if (!t || !Number.isFinite(t.larguraM) || !Number.isFinite(t.alturaM) || !(t.larguraM > 0) || !(t.alturaM > 0)) return undefined;
  const L = t.larguraM, A = t.alturaM;
  switch (kind) {
    // Régua horizontal: as linhas correm em x (comprimento) e repetem em y na largura da peça.
    case 'horizontal': return { kx: A, ky: L };
    case 'vertical': return { kx: L, ky: A };
    // Grade: passo x = largura, passo y = altura (peça alinhada ao ambiente).
    case 'tileGrid': return { kx: L, ky: A };
    // Réguas: comprimento nativo 4 vira a altura pedida (comprimento da régua) e a largura é a largura entre réguas.
    case 'planks': return { kx: A / 4, ky: L };
    // Fiadas: célula nativa 3×1,5 passos (comprimento × altura da fiada), com juntas alternadas.
    case 'exposedBrick': return { kx: L / 3, ky: A / 1.5 };
    case 'cmu': return { kx: L / 3, ky: A / 3 };
    // Grade cruzada (malha a 45°/135°): passo normal nativo 10/11 do passo base.
    case 'cross': return { kx: (L * 11) / 10, ky: (A * 11) / 10 };
    case 'diagonal':
    case 'brick': return { kx: L, ky: A };
    case 'dots': return { kx: L, ky: A };
    default: return { kx: REF_TRAMA_M * L, ky: REF_TRAMA_M * A };
  }
}

function chaveTamanho(kind: HatchKind, tamanho?: TamanhoPeca): string {
  if (!tamanho || !escalaDoTamanho(kind, tamanho)) return kind;
  return `${kind}|${tamanho.larguraM}|${tamanho.alturaM}`;
}

/** Escala a camada nativa (em passos base) para metros, preservando a direção e o comprimento dos traços. */
function escalarCamada(layer: HatchLayer, kx: number, ky: number): HatchLayer {
  return {
    key: layer.key,
    scale: 1,
    families: layer.families.map((f): HatchFamily => {
      const a = (f.angle * Math.PI) / 180;
      const c = Math.cos(a), s = Math.sin(a);
      const kLinha = Math.hypot(kx * c, ky * s);
      return {
        angle: (Math.atan2(ky * s, kx * c) * 180) / Math.PI,
        origin: { x: f.origin.x * kx, y: f.origin.y * ky },
        offset: { x: f.offset.x * kx, y: f.offset.y * ky },
        dashes: f.dashes.map((v) => v * kLinha),
        ...(f.thick ? { thick: true } : {}),
      };
    }),
  };
}

const layerCache = new Map<string, readonly HatchLayer[]>();

/** Camadas do padrão (vazio para `none`, `solid` e tipo desconhecido). Com `tamanho`, as coordenadas saem em metros. */
export function hatchLayers(kind: HatchKind, tamanho?: TamanhoPeca): readonly HatchLayer[] {
  const key = chaveTamanho(kind, tamanho);
  let out = layerCache.get(key);
  if (!out) {
    const base = LAYERS[kind]?.() ?? [];
    const esc = escalaDoTamanho(kind, tamanho);
    out = esc ? base.map((l) => escalarCamada(l, esc.kx, esc.ky)) : base;
    layerCache.set(key, out);
  }
  return out;
}

/** Resolve uma família; `undefined` se as retas não se afastam (padrão degenerado). */
export function resolveHatchFamily(f: HatchFamily): HatchFamilyResolved | undefined {
  const a = (f.angle * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  let spacing = -sin * f.offset.x + cos * f.offset.y;
  let shift = cos * f.offset.x + sin * f.offset.y;
  // O conjunto de retas é o mesmo com o deslocamento invertido: o passo fica sempre positivo.
  if (spacing < 0) { spacing = -spacing; shift = -shift; }
  if (!(spacing > 1e-6)) return undefined;
  return {
    cos,
    sin,
    s0: -sin * f.origin.x + cos * f.origin.y,
    u0: cos * f.origin.x + sin * f.origin.y,
    spacing,
    shift,
    dashes: f.dashes,
    period: f.dashes.reduce((t, v) => t + Math.abs(v), 0),
    thick: f.thick === true,
  };
}

const familyCache = new Map<string, readonly HatchFamilyResolved[]>();
const stats = { builds: 0, hits: 0 };

/** Contadores do cache de padrões (para testes de fluidez: padrão já calculado não é refeito). */
export function estatisticasPadraoHachura(): { builds: number; hits: number } {
  return { ...stats };
}

/** Zera os contadores do cache de padrões. */
export function zerarEstatisticasPadraoHachura(): void {
  stats.builds = 0;
  stats.hits = 0;
}

/** Famílias resolvidas de todas as camadas do padrão, em cache por tipo (e tamanho real, em metros, quando informado). */
export function hatchFamilies(kind: HatchKind, tamanho?: TamanhoPeca): readonly HatchFamilyResolved[] {
  const key = chaveTamanho(kind, tamanho);
  let out = familyCache.get(key);
  if (!out) {
    stats.builds++;
    out = hatchLayers(kind, tamanho).flatMap((l) => l.families.flatMap((f) => resolveHatchFamily(f) ?? []));
    familyCache.set(key, out);
  } else stats.hits++;
  return out;
}

/** Menor passo do padrão (entre retas e períodos de traço), em metros com `tamanho` ou em passos base sem ele. */
export function hatchMinPitch(kind: HatchKind, tamanho?: TamanhoPeca): number {
  let min = Infinity;
  for (const f of hatchFamilies(kind, tamanho)) {
    if (f.spacing > 0 && f.spacing < min) min = f.spacing;
    if (f.period > 0 && f.period < min) min = f.period;
  }
  return Number.isFinite(min) ? min : 0;
}

export interface HatchDensity {
  /** Comprimento pintado por área, em 1/p: cobertura = linhas × largura/p. */
  lines: number;
  /** Pontos por área, em 1/p²: cobertura = pontos × (lado/p)². */
  dots: number;
}

/** Densidade do padrão, para a cor média de longe. */
export function hatchDensity(kind: HatchKind, tamanho?: TamanhoPeca): HatchDensity {
  let lines = 0;
  let dots = 0;
  for (const f of hatchFamilies(kind, tamanho)) {
    if (f.period <= 0) { lines += 1 / f.spacing; continue; }
    const painted = f.dashes.reduce((t, v) => t + Math.max(0, v), 0);
    lines += painted / f.period / f.spacing;
    dots += f.dashes.filter((v) => v === 0).length / (f.period * f.spacing);
  }
  return { lines, dots };
}
