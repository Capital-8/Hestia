import { PEN_KEYS, penKeysOfCategory, penMm, type GraphicsCategory, type PenKey, type PenTable } from '@hestia/model';
import { espessuraDePapel } from './espessura.ts';
import type { Espessura } from './types.ts';

/**
 * Espessuras de papel da tabela única de penas já resolvidas para a escala e o zoom de construção: a MESMA conta para a
 * tela, a prancha (PDF) e o DXF (o DXF usa `penMm` do modelo). Projeto sem tabela não passa por aqui.
 */
export type PenEspessuras = Readonly<Record<PenKey, Espessura>>;

export function penEspessuras(table: PenTable, zoom: number, scale: number): PenEspessuras {
  const out = {} as Record<PenKey, Espessura>;
  for (const k of PEN_KEYS) out[k] = espessuraDePapel(penMm(table, k, scale), zoom, scale);
  return out;
}

/** Espessuras de corte, vista e "de dentro" de uma categoria gráfica, pela tabela. */
export function penDaCategoria(pen: PenEspessuras, c: GraphicsCategory): { cut: Espessura; proj: Espessura; inner?: Espessura } {
  const k = penKeysOfCategory(c);
  return { cut: pen[k.cut], proj: pen[k.view], ...(k.inner ? { inner: pen[k.inner] } : {}) };
}

/** mm de papel de uma linha da tabela no estilo da categoria, ou `fallback` quando o projeto ainda usa a tabela antiga. */
export function penOuMm(pt: { pen?: PenEspessuras } | undefined, key: PenKey, fallback: number): number {
  return pt?.pen?.[key]?.papel?.mm ?? fallback;
}

export { espessuraDoPoligono } from '@hestia/model';
