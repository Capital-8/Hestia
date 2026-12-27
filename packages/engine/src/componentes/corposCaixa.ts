/** Caixa envolvente dos corpos sólidos, em metros, no sistema da família. */
export interface CaixaCorpos {
  min: [number, number, number];
  max: [number, number, number];
}

/** Caixa envolvente dos vértices da malha (x, y, z por vértice, em m). */
export function caixaDaMalha(posicoes: readonly number[]): CaixaCorpos | null {
  if (posicoes.length < 3) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < posicoes.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = posicoes[i + k];
      if (v === undefined) continue;
      min[k] = Math.min(min[k]!, v);
      max[k] = Math.max(max[k]!, v);
    }
  }
  return { min, max };
}
