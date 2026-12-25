import { memo, type ReactElement } from 'react';
import { hachuraSimplificada, type HachuraDeTela, type SheetGroup, type ViewportParts } from '@hestia/render';

/** Número para o SVG, sem ruído de ponto flutuante. */
export const n = (v: number): string => (Math.round(v * 1000) / 1000).toString();

/** Mistura duas cores #rrggbb por `t` (0..1): é a cor média da hachura sobre o preenchimento de base. */
export function misturar(a: string, b: string, t: number): string {
  const hex = (c: string): number => {
    const v = parseInt(c.slice(1, 7), 16);
    return Number.isFinite(v) ? v : 0;
  };
  if (!/^#[0-9a-fA-F]{6}$/.test(a) || !/^#[0-9a-fA-F]{6}$/.test(b)) return a;
  const k = Math.max(0, Math.min(1, t));
  const ca = hex(a), cb = hex(b);
  const canais = [16, 8, 0].map((s) => Math.round(((ca >> s) & 255) * (1 - k) + ((cb >> s) & 255) * k));
  return `#${canais.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** O papel tem origem no canto inferior esquerdo e y para cima; o SVG tem y para baixo. */
export const at = (q: { x: number; y: number }, h: number): string => `${n(q.x)} ${n(h - q.y)}`;

const ringsD = (rings: { x: number; y: number }[][], h: number): string => rings.map((ring) => `M${ring.map((q) => at(q, h)).join(' L')}Z`).join(' ');

/** Sequência de traços consecutivos de mesmo estilo (cor, espessura, tracejado), fundidos num só `<path>`. */
export interface StrokeRun {
  d: string;
  color: string;
  widthMm: number;
  dash: string | undefined;
}

/**
 * Funde traços CONSECUTIVOS de mesmo estilo num único elemento: a ordem de pintura não muda (só se juntam vizinhos) e o
 * tracejado recomeça a cada subcaminho, como antes. Acumula em array para evitar concatenação quadrática em vistas grandes.
 */
/** Máximo de subcaminhos por `<path>` para evitar travamentos longos de rasterização em vistas densas. */
export const MAX_SUBPATHS_POR_RUN = 350;

export function strokeRuns(paths: readonly SheetGroup['paths'][number][], h: number, maxSubpaths = MAX_SUBPATHS_POR_RUN): StrokeRun[] {
  const out: StrokeRun[] = [];
  let parts: string[] = [];
  let cur: Omit<StrokeRun, 'd'> | null = null;
  let key = '';
  const flush = (): void => {
    if (!cur) return;
    out.push({ d: parts.join(' '), ...cur });
    parts = [];
  };
  for (const s of paths) {
    const dash = s.dashMm ? `${n(s.dashMm[0])} ${n(s.dashMm[1])}` : undefined;
    const k = `${s.color}|${s.widthMm}|${dash ?? ''}`;
    const d = `M${s.pts.map((q) => at(q, h)).join(' L')}${s.closed ? 'Z' : ''}`;
    if (cur && k === key && parts.length < maxSubpaths) {
      parts.push(d);
    } else {
      flush();
      cur = { color: s.color, widthMm: s.widthMm, dash };
      key = k;
      parts.push(d);
    }
  }
  flush();
  return out;
}

export interface FillRun {
  key: string;
  d: string;
  color: string;
}

interface FillBox { x0: number; y0: number; x1: number; y1: number; }

function fillBoxOf(f: SheetGroup['fills'][number]): FillBox {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of f.polygons) {
    for (const ring of poly) {
      for (const q of ring) {
        if (q.x < x0) x0 = q.x;
        if (q.y < y0) y0 = q.y;
        if (q.x > x1) x1 = q.x;
        if (q.y > y1) y1 = q.y;
      }
    }
  }
  return { x0, y0, x1, y1 };
}

function caixasDisjuntas(a: FillBox, b: FillBox): boolean {
  return a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0;
}

/**
 * Funde preenchimentos CONSECUTIVOS de mesma cor com caixas disjuntas (evita cancelamento de área do `evenodd`).
 * Preserva a ordem exata de pintura e nunca junta índices pulados ou referenciados por hachura simplificada.
 */
export function fillRuns(
  fills: readonly SheetGroup['fills'][number][],
  ds: readonly string[],
  boxes: readonly FillBox[],
  prefix: string,
  incluir: (k: number) => boolean,
  corDe: (k: number) => string,
  protegidos?: ReadonlySet<number>,
): FillRun[] {
  const out: FillRun[] = [];
  let parts: string[] = [];
  let color = '';
  let key = '';
  let uniao: FillBox | null = null;
  let caixasGrupo: FillBox[] = [];
  const flush = (): void => {
    if (parts.length === 0) return;
    out.push({ key, d: parts.join(' '), color });
    parts = [];
    caixasGrupo = [];
    uniao = null;
  };
  for (let k = 0; k < fills.length; k++) {
    if (!incluir(k)) { flush(); continue; }
    const c = corDe(k);
    const b = boxes[k]!;
    const podeFundir = !protegidos?.has(k) && uniao !== null && c === color && (caixasDisjuntas(uniao, b) || caixasGrupo.every((x) => caixasDisjuntas(x, b)));
    if (podeFundir && uniao) {
      parts.push(ds[k]!);
      caixasGrupo.push(b);
      uniao = {
        x0: Math.min(uniao.x0, b.x0),
        y0: Math.min(uniao.y0, b.y0),
        x1: Math.max(uniao.x1, b.x1),
        y1: Math.max(uniao.y1, b.y1),
      };
    } else {
      flush();
      color = c;
      key = `${prefix}${k}`;
      parts.push(ds[k]!);
      if (!protegidos?.has(k)) {
        caixasGrupo.push(b);
        uniao = b;
      }
    }
  }
  flush();
  return out;
}

export type ConteudoGrupo = Pick<SheetGroup, 'fills' | 'paths' | 'texts' | 'images'> & Pick<ViewportParts, 'hachuras'>;
type Conteudo = ConteudoGrupo;

/** Textos de caminho (`d`) de um grupo, prontos para o React: guardados por objeto de partes para não serem refeitos. */
export interface LayerStrings {
  h: number;
  fills: string[];
  fillBoxes: FillBox[];
  fillRunsBase: FillRun[];
  /** Traços das hachuras (prefixo dos `paths`), separados para a tela poder trocá-los pela cor média no zoom baixo. */
  hatchRuns: StrokeRun[];
  runs: StrokeRun[];
  /** Caminho `d` da região das hachuras sobre fundo transparente (sem preenchimento de base para reaproveitar). */
  fallbackD: (string | undefined)[];
}
const stringsOf = new WeakMap<object, LayerStrings>();

export function temLayerStrings(g: Conteudo, h: number): boolean {
  const hit = stringsOf.get(g);
  return hit !== undefined && hit.h === h;
}

export interface ConstrutorLayerStrings {
  /** Avança a montagem de `LayerStrings` respeitando `orcamentoMs`. Devolve `true` enquanto restar trabalho. */
  avancar(orcamentoMs?: number): boolean;
  readonly concluido: boolean;
  readonly resultado: LayerStrings | null;
}

/**
 * Monta exatamente o mesmo `LayerStrings` de `layerStrings(g, h)` em fatias, sem bloquear um quadro inteiro em vistas
 * grandes. Ao concluir, armazena o resultado em `stringsOf` para acerto O(1) no render do `<svg>`.
 */
export function criarConstrutorLayerStrings(
  g: Conteudo,
  h: number,
  relogio: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
): ConstrutorLayerStrings {
  const hit = stringsOf.get(g);
  if (hit && hit.h === h) {
    return {
      avancar: () => false,
      get concluido() { return true; },
      get resultado() { return hit; },
    };
  }

  const hachuras = g.hachuras ?? [];
  let nHatchPaths = 0;
  for (const x of hachuras) nHatchPaths = Math.max(nHatchPaths, x.pathStart + x.pathCount);
  const hatchEnd = Math.min(nHatchPaths, g.paths.length);
  const aposHachura = (k: number): boolean => (g.fills[k]?.role ?? '').startsWith('armadura:');

  const fills: string[] = new Array(g.fills.length);
  const fillBoxes: FillBox[] = new Array(g.fills.length);
  const fillRunsBase: FillRun[] = [];
  const hatchRuns: StrokeRun[] = [];
  const runs: StrokeRun[] = [];
  const fallbackD: (string | undefined)[] = new Array(hachuras.length);

  // Estado para strokeRuns incremental (hatchRuns e runs).
  let sParts: string[] = [];
  let sCur: Omit<StrokeRun, 'd'> | null = null;
  let sKey = '';
  const flushStroke = (destino: StrokeRun[]): void => {
    if (!sCur) return;
    destino.push({ d: sParts.join(' '), ...sCur });
    sParts = [];
    sCur = null;
    sKey = '';
  };
  const pushStroke = (destino: StrokeRun[], s: SheetGroup['paths'][number]): void => {
    const dash = s.dashMm ? `${n(s.dashMm[0])} ${n(s.dashMm[1])}` : undefined;
    const k = `${s.color}|${s.widthMm}|${dash ?? ''}`;
    const d = `M${s.pts.map((q) => at(q, h)).join(' L')}${s.closed ? 'Z' : ''}`;
    if (sCur && k === sKey && sParts.length < MAX_SUBPATHS_POR_RUN) {
      sParts.push(d);
    } else {
      flushStroke(destino);
      sCur = { color: s.color, widthMm: s.widthMm, dash };
      sKey = k;
      sParts.push(d);
    }
  };

  // Estado para fillRuns incremental (evita bloquear 1 quadro em vistas com milhares de preenchimentos).
  let fParts: string[] = [];
  let fColor = '', fKey = '';
  let fUniao: FillBox | null = null;
  let fCaixas: FillBox[] = [];
  const flushFill = (): void => {
    if (fParts.length === 0) return;
    fillRunsBase.push({ key: fKey, d: fParts.join(' '), color: fColor });
    fParts = []; fCaixas = []; fUniao = null;
  };
  // Etapas: 0=fills+boxes, 1=fillRunsBase, 2=hatchRuns, 3=runs, 4=fallbackD, 5=fim
  let etapa = 0;
  let idx = 0;
  let done = false;
  let res: LayerStrings | null = null;

  return {
    get concluido(): boolean { return done; },
    get resultado(): LayerStrings | null { return res; },
    avancar(orcamentoMs = 6): boolean {
      if (done) return false;
      const t0 = relogio();
      let passos = 0;
      const deveCeder = (): boolean => {
        if (++passos < 32 && orcamentoMs > 0) return false;
        passos = 0;
        return relogio() - t0 >= orcamentoMs;
      };

      while (etapa < 5) {
        if (etapa === 0) {
          if (idx >= g.fills.length) { etapa = 1; idx = 0; continue; }
          const f = g.fills[idx]!;
          fills[idx] = f.polygons.map((poly) => ringsD(poly, h)).join(' ');
          fillBoxes[idx] = fillBoxOf(f);
          idx++;
          if (deveCeder()) return true;
        } else if (etapa === 1) {
          if (idx >= g.fills.length) { flushFill(); etapa = 2; idx = 0; continue; }
          if (aposHachura(idx)) { flushFill(); idx++; continue; }
          const c = g.fills[idx]!.color;
          const b = fillBoxes[idx]!;
          if (fUniao !== null && c === fColor && (caixasDisjuntas(fUniao, b) || fCaixas.every((x) => caixasDisjuntas(x, b)))) {
            fParts.push(fills[idx]!); fCaixas.push(b);
            fUniao = { x0: Math.min(fUniao.x0, b.x0), y0: Math.min(fUniao.y0, b.y0), x1: Math.max(fUniao.x1, b.x1), y1: Math.max(fUniao.y1, b.y1) };
          } else { flushFill(); fColor = c; fKey = `f${idx}`; fParts.push(fills[idx]!); fCaixas.push(b); fUniao = b; }
          idx++;
          if (deveCeder()) return true;
        } else if (etapa === 2) {
          if (idx >= hatchEnd) { flushStroke(hatchRuns); etapa = 3; idx = hatchEnd; continue; }
          pushStroke(hatchRuns, g.paths[idx++]!);
          if (deveCeder()) return true;
        } else if (etapa === 3) {
          if (idx >= g.paths.length) { flushStroke(runs); etapa = 4; idx = 0; continue; }
          pushStroke(runs, g.paths[idx++]!);
          if (deveCeder()) return true;
        } else if (etapa === 4) {
          if (idx >= hachuras.length) { etapa = 5; break; }
          const x = hachuras[idx]!;
          fallbackD[idx] = x.afterFill < 0 ? x.polygons.map((poly) => ringsD(poly, h)).join(' ') : undefined;
          idx++;
          if (deveCeder()) return true;
        }
      }

      const v: LayerStrings = { h, fills, fillBoxes, fillRunsBase, hatchRuns, runs, fallbackD };
      stringsOf.set(g, v);
      res = v;
      done = true;
      return false;
    },
  };
}

export function layerStrings(g: Conteudo, h: number): LayerStrings {
  const hit = stringsOf.get(g);
  if (hit && hit.h === h) return hit;
  const hachuras = g.hachuras ?? [];
  let nHatchPaths = 0;
  for (const x of hachuras) nHatchPaths = Math.max(nHatchPaths, x.pathStart + x.pathCount);
  const fills = g.fills.map((f) => f.polygons.map((poly) => ringsD(poly, h)).join(' '));
  const fillBoxes = g.fills.map(fillBoxOf);
  const aposHachura = (k: number): boolean => (g.fills[k]?.role ?? '').startsWith('armadura:');
  const fillRunsBase = fillRuns(g.fills, fills, fillBoxes, 'f', (k) => !aposHachura(k), (k) => g.fills[k]!.color);
  const v: LayerStrings = {
    h,
    fills,
    fillBoxes,
    fillRunsBase,
    hatchRuns: nHatchPaths > 0 ? strokeRuns(g.paths.slice(0, nHatchPaths), h) : [],
    runs: strokeRuns(nHatchPaths > 0 ? g.paths.slice(nHatchPaths) : g.paths, h),
    fallbackD: hachuras.map((x) => (x.afterFill < 0 ? x.polygons.map((poly) => ringsD(poly, h)).join(' ') : undefined)),
  };
  stringsOf.set(g, v);
  return v;
}

/** Prepara os textos de caminho de uma vista (ao arrastá-la do Navegador): o soltar só cria os elementos. */
export function warmLayerStrings(g: Conteudo, h: number): void {
  layerStrings(g, h);
}

/** Conteúdo de um grupo (preenchimentos, traços e textos) já em mm de papel. Não muda durante um arraste. */
export const GroupContent = memo(function GroupContent({ g, h, zoomPxPorMm }: { g: Conteudo; h: number; zoomPxPorMm?: number }): ReactElement {
  const st = layerStrings(g, h);
  const hachuras = g.hachuras;
  const simplificadas = zoomPxPorMm !== undefined && hachuras && hachuras.length > 0
    ? hachuras.map((x) => hachuraSimplificada(x.pitchMm, zoomPxPorMm))
    : null;
  const algumaSimples = simplificadas?.some(Boolean) ?? false;
  const pularFill = new Set<number>();
  /** Cor média aplicada ao próprio preenchimento de base (sem criar nó extra). */
  const corDoFill = new Map<number, string>();
  /** Hachuras sobre fundo transparente (sem preenchimento de base): recebem uma cobertura média leve. */
  const mediosSemBase: { cor: HachuraDeTela; indice: number }[] = [];
  if (algumaSimples && hachuras && simplificadas) {
    hachuras.forEach((x, i) => {
      if (!simplificadas[i]) return;
      for (let k = x.fillStart; k < x.fillStart + x.fillCount; k++) pularFill.add(k);
      if (x.omitir) return;
      if (x.afterFill >= 0) {
        const base = corDoFill.get(x.afterFill) ?? g.fills[x.afterFill]?.color ?? '#ffffff';
        corDoFill.set(x.afterFill, misturar(base, x.color, x.cobertura));
      } else mediosSemBase.push({ cor: x, indice: i });
    });
  }
  const antesDosFills = mediosSemBase.map(({ cor, indice }) => {
    const d = st.fallbackD[indice];
    return d ? <path key={`h${indice}`} d={d} fill={cor.color} fillOpacity={cor.cobertura} fillRule="evenodd" stroke="none" /> : null;
  });
  const mostrarHachuraVetorial = !algumaSimples;
  const aposHachura = (k: number): boolean => (g.fills[k]?.role ?? '').startsWith('armadura:');
  const baseRuns = algumaSimples
    ? fillRuns(g.fills, st.fills, st.fillBoxes, 'f', (k) => !pularFill.has(k) && !aposHachura(k), (k) => corDoFill.get(k) ?? g.fills[k]!.color, corDoFill.size > 0 ? new Set(corDoFill.keys()) : undefined)
    : st.fillRunsBase;
  return (
    <>
      {algumaSimples ? antesDosFills : null}
      {baseRuns.map((r) => (
        <path key={r.key} d={r.d} fill={r.color} fillRule="evenodd" stroke="none" />
      ))}
      {(g.images ?? []).map((im, k) => (
        <image key={`i${k}`} href={im.src} x={n(im.at.x)} y={n(h - im.at.y - im.h)} width={n(im.w)} height={n(im.h)} preserveAspectRatio="none" />
      ))}
      {mostrarHachuraVetorial ? st.hatchRuns.map((r, k) => (
        <path key={`hp${k}`} d={r.d} fill="none" stroke={r.color} strokeWidth={r.widthMm} strokeDasharray={r.dash} />
      )) : null}
      {g.fills.map((f, k) => {
        if (pularFill.has(k) || !aposHachura(k)) return null;
        return <path key={`fa${k}`} d={st.fills[k]} fill={corDoFill.get(k) ?? f.color} fillRule="evenodd" stroke="none" />;
      })}
      {st.runs.map((r, k) => (
        <path key={`p${k}`} d={r.d} fill="none" stroke={r.color} strokeWidth={r.widthMm} strokeDasharray={r.dash} />
      ))}
      {g.texts.map((t, k) => (
        <text
          key={`t${k}`}
          x={n(t.at.x)}
          y={n(h - t.at.y)}
          transform={t.rotation ? `rotate(${n(-t.rotation)} ${n(t.at.x)} ${n(h - t.at.y)})` : undefined}
          fontSize={t.sizeMm}
          fill={t.color}
          textAnchor={t.center ? 'middle' : 'start'}
          fontFamily="Helvetica, Arial, sans-serif"
        >
          {t.text}
        </text>
      ))}
    </>
  );
});

