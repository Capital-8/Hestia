import { memo, type ReactElement } from 'react';
import { hachuraSimplificada, type HachuraDeTela, type SheetGroup, type ViewportParts } from '@hestia/render';

/** Número para o SVG, sem ruído de ponto flutuante. */
export const n = (v: number): string => (Math.round(v * 1000) / 1000).toString();

/** Mistura duas cores #rrggbb por `t` (0..1): é a cor média da hachura sobre o preenchimento de base. */
function misturar(a: string, b: string, t: number): string {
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
 * tracejado recomeça a cada subcaminho, como antes. Reduz milhares de nós SVG por vista a algumas centenas.
 */
export function strokeRuns(paths: readonly SheetGroup['paths'][number][], h: number): StrokeRun[] {
  const out: StrokeRun[] = [];
  let cur: StrokeRun | null = null;
  let key = '';
  for (const s of paths) {
    const dash = s.dashMm ? `${n(s.dashMm[0])} ${n(s.dashMm[1])}` : undefined;
    const k = `${s.color}|${s.widthMm}|${dash ?? ''}`;
    const d = `M${s.pts.map((q) => at(q, h)).join(' L')}${s.closed ? 'Z' : ''}`;
    if (cur && k === key) {
      cur.d += ` ${d}`;
    } else {
      cur = { d, color: s.color, widthMm: s.widthMm, dash };
      key = k;
      out.push(cur);
    }
  }
  return out;
}

type Conteudo = Pick<SheetGroup, 'fills' | 'paths' | 'texts' | 'images'> & Pick<ViewportParts, 'hachuras'>;

/** Textos de caminho (`d`) de um grupo, prontos para o React: guardados por objeto de partes para não serem refeitos. */
interface LayerStrings {
  h: number;
  fills: string[];
  /** Traços das hachuras (prefixo dos `paths`), separados para a tela poder trocá-los pela cor média no zoom baixo. */
  hatchRuns: StrokeRun[];
  runs: StrokeRun[];
  /** Caminho `d` da região das hachuras sobre fundo transparente (sem preenchimento de base para reaproveitar). */
  fallbackD: (string | undefined)[];
}
const stringsOf = new WeakMap<object, LayerStrings>();

export function layerStrings(g: Conteudo, h: number): LayerStrings {
  const hit = stringsOf.get(g);
  if (hit && hit.h === h) return hit;
  const hachuras = g.hachuras ?? [];
  let nHatchPaths = 0;
  for (const x of hachuras) nHatchPaths = Math.max(nHatchPaths, x.pathStart + x.pathCount);
  const v: LayerStrings = {
    h,
    fills: g.fills.map((f) => f.polygons.map((poly) => ringsD(poly, h)).join(' ')),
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
  return (
    <>
      {algumaSimples ? antesDosFills : null}
      {g.fills.map((f, k) => {
        if (pularFill.has(k) || aposHachura(k)) return null;
        return <path key={`f${k}`} d={st.fills[k]} fill={corDoFill.get(k) ?? f.color} fillRule="evenodd" stroke="none" />;
      })}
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

