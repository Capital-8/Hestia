import { dragDivider, dragOuterEdge, lockedTracks, setTrackSizes, trackSizes, type GridAxis, type StampGridEl } from '@hestia/model';
import { snapMm } from './stampEditorModel.ts';

/**
 * Arraste de uma divisa (índice 1..n−1) ou da borda externa (índice n). `deltaMm` é positivo para a direita ou para
 * baixo. A medida resultante cai na grade; sem movimento que valha um passo, o quadro não muda (nada salta).
 * Com `alone` (Shift), só a faixa antes da divisa muda e o total acompanha.
 */
export function dragTrackLine(g: StampGridEl, axis: GridAxis, index: number, deltaMm: number, step: number, alone = false): StampGridEl {
  const sizes = trackSizes(g, axis);
  const before = sizes[index - 1];
  if (before === undefined) return g;
  if (step > 0 && Math.abs(deltaMm) < step / 2) return g;
  const delta = step > 0 ? snapMm(before + deltaMm, step) - before : deltaMm;
  if (alone && index < sizes.length) return lockedTracks(g, axis).includes(index - 1) ? g : setTrackSizes(g, axis, [index - 1], before + delta);
  return index === sizes.length ? dragOuterEdge(g, axis, delta) : dragDivider(g, axis, index, delta);
}

/** Medida como texto, com vírgula fora do inglês. */
export const formatMm = (v: number, lang: string): string => {
  const s = String(Math.round(v * 100) / 100);
  return lang === 'en' ? s : s.replace('.', ','); // units-ok: medida do selo, sempre em mm de papel
};

/** Lê o que foi digitado (vírgula ou ponto); null se não for um número positivo. */
export function parseMm(text: string): number | null {
  const t = text.trim().replace(/\s*mm$/i, '').replace(',', '.');
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(t)) return null;
  const v = Number(t);
  return v > 0 && v <= 5000 ? v : null;
}
