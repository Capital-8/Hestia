/**
 * Nome em ordem numérica (natural): blocos de dígitos comparados pelo valor e os demais pelo texto. É o critério único
 * para ordenar circuitos e nomear peças: C1, C2, C10 — nunca C1, C10, C2.
 */
export function compararNomeEmOrdemNumerica(a: string, b: string): number {
  const ax = a.match(/\d+|\D+/g) ?? [];
  const bx = b.match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.min(ax.length, bx.length); i++) {
    const x = ax[i]!, y = bx[i]!;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) {
      const d = Number(x) - Number(y);
      if (d !== 0) return d;
    } else {
      const d = x.localeCompare(y);
      if (d !== 0) return d;
    }
  }
  return ax.length - bx.length;
}
