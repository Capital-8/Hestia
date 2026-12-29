import { memo, type ReactElement } from 'react';
import { hachuraSimplificada, type ViewportParts } from '@hestia/render';
import { fillRuns, misturar, n, type ConteudoGrupo, type LayerStrings, type StrokeRun } from './SheetGroupContent.tsx';

/** Elemento individual de uma fatia `<svg>` na mesma ordem exata de pintura do `GroupContent`. */
export type ItemFatiaSvg =
  | { tipo: 'fallback'; key: string; d: string; color: string; opacity: number }
  | { tipo: 'fill'; key: string; d: string; color: string }
  | { tipo: 'image'; key: string; im: NonNullable<ConteudoGrupo['images']>[number] }
  | { tipo: 'stroke'; key: string; r: StrokeRun }
  | { tipo: 'text'; key: string; t: ConteudoGrupo['texts'][number] };

export type FatiaSvg = ItemFatiaSvg[];

/**
 * Monta as fatias `<svg>` de uma camada preservando rigorosamente a ordem de pintura do `GroupContent`.
 * Vistas leves ficam em 1 única fatia; vistas densas são divididas em fatias menores para eliminar pausas longas
 * no parse/rasterização do SVG sem usar `<canvas>` e sem perder nitidez nem segmentos.
 */
export function fatiasDoGrupoSvg(
  st: LayerStrings,
  g: Pick<ViewportParts, 'fills' | 'paths' | 'texts' | 'images' | 'hachuras'>,
  zoomPxPorMm?: number,
  maxPorFatia = 600,
  maxBytesD = 320_000,
): FatiaSvg[] {
  const hachuras = g.hachuras;
  const simplificadas = zoomPxPorMm !== undefined && hachuras && hachuras.length > 0
    ? hachuras.map((x) => hachuraSimplificada(x.pitchMm, zoomPxPorMm))
    : null;
  const algumaSimples = simplificadas?.some(Boolean) ?? false;
  const pularFill = new Set<number>();
  const corDoFill = new Map<number, string>();
  const itens: ItemFatiaSvg[] = [];

  if (algumaSimples && hachuras && simplificadas) {
    hachuras.forEach((x, i) => {
      if (!simplificadas[i]) return;
      for (let k = x.fillStart; k < x.fillStart + x.fillCount; k++) pularFill.add(k);
      if (x.omitir) return;
      if (x.afterFill >= 0) {
        const base = corDoFill.get(x.afterFill) ?? g.fills[x.afterFill]?.color ?? '#ffffff';
        corDoFill.set(x.afterFill, misturar(base, x.color, x.cobertura));
      } else {
        const d = st.fallbackD[i];
        if (d) itens.push({ tipo: 'fallback', key: `h${i}`, d, color: x.color, opacity: x.cobertura });
      }
    });
  }

  const aposHachura = (k: number): boolean => (g.fills[k]?.role ?? '').startsWith('armadura:');
  const baseRuns = algumaSimples
    ? fillRuns(g.fills, st.fills, st.fillBoxes, 'f', (k) => !pularFill.has(k) && !aposHachura(k), (k) => corDoFill.get(k) ?? g.fills[k]!.color, corDoFill.size > 0 ? new Set(corDoFill.keys()) : undefined)
    : st.fillRunsBase;

  for (const r of baseRuns) itens.push({ tipo: 'fill', key: r.key, d: r.d, color: r.color });
  (g.images ?? []).forEach((im, k) => itens.push({ tipo: 'image', key: `i${k}`, im }));
  if (!algumaSimples) {
    st.hatchRuns.forEach((r, k) => itens.push({ tipo: 'stroke', key: `hp${k}`, r }));
  }
  g.fills.forEach((f, k) => {
    if (pularFill.has(k) || !aposHachura(k)) return;
    itens.push({ tipo: 'fill', key: `fa${k}`, d: st.fills[k]!, color: corDoFill.get(k) ?? f.color });
  });
  st.runs.forEach((r, k) => itens.push({ tipo: 'stroke', key: `p${k}`, r }));
  g.texts.forEach((t, k) => itens.push({ tipo: 'text', key: `t${k}`, t }));

  if (itens.length === 0) return [];
  const peso = (it: ItemFatiaSvg): number =>
    it.tipo === 'fill' || it.tipo === 'fallback' ? it.d.length : it.tipo === 'stroke' ? it.r.d.length : 64;
  const pesoTotal = itens.reduce((acc, it) => acc + peso(it), 0);
  if (itens.length <= 900 && pesoTotal <= maxBytesD) return [itens];

  const fatias: FatiaSvg[] = [];
  let atual: FatiaSvg = [];
  let bytes = 0;
  for (const it of itens) {
    const b = peso(it);
    if (atual.length > 0 && (atual.length >= maxPorFatia || bytes + b > maxBytesD)) {
      fatias.push(atual);
      atual = [];
      bytes = 0;
    }
    atual.push(it);
    bytes += b;
  }
  if (atual.length > 0) fatias.push(atual);
  return fatias;
}

/** Renderiza uma fatia `<svg>` individual mantendo exatamente os mesmos atributos de `GroupContent`. */
export const FatiaSvgContent = memo(function FatiaSvgContent({ fatia, h }: { fatia: FatiaSvg; h: number }): ReactElement {
  return (
    <>
      {fatia.map((it) => {
        if (it.tipo === 'fallback') {
          return <path key={it.key} d={it.d} fill={it.color} fillOpacity={it.opacity} fillRule="evenodd" stroke="none" />;
        }
        if (it.tipo === 'fill') {
          return <path key={it.key} d={it.d} fill={it.color} fillRule="evenodd" stroke="none" />;
        }
        if (it.tipo === 'image') {
          return <image key={it.key} href={it.im.src} x={n(it.im.at.x)} y={n(h - it.im.at.y - it.im.h)} width={n(it.im.w)} height={n(it.im.h)} preserveAspectRatio="none" />;
        }
        if (it.tipo === 'stroke') {
          return <path key={it.key} d={it.r.d} fill="none" stroke={it.r.color} strokeWidth={it.r.widthMm} strokeDasharray={it.r.dash} />;
        }
        const t = it.t;
        return (
          <text
            key={it.key}
            x={n(t.at.x)}
            y={n(h - t.at.y)}
            transform={t.rotation ? `rotate(${n(-t.rotation)} ${n(t.at.x)} ${n(h - t.at.y)})` : undefined}
            fontSize={t.sizeMm}
            fill={t.color}
            textAnchor={t.center ? 'middle' : 'start'}
            fontFamily="Helvetica, Arial, sans-serif"
            fontWeight={t.bold ? 700 : undefined}
          >
            {t.text}
          </text>
        );
      })}
    </>
  );
});
