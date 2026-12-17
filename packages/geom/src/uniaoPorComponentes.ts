import { GradeDeCaixas } from './gradeDeCaixas.ts';
import { boxOf, type Box, type MultiPolygon } from './polygon.ts';

/** Folga (m) para duas caixas que só se encostam contarem como vizinhas (cobre o ruído de 1 µm das grades). */
const FOLGA = 1e-5;
/** Abaixo disso a união vai inteira: o custo de agrupar não compensa. */
const MIN_OPERANDOS = 12;

/**
 * Agrupa operandos de uma união em componentes por vizinhança de caixas (grade). Polígonos de componentes diferentes
 * têm caixas disjuntas, logo não se tocam: a união do todo é a união de cada componente, uma ao lado da outra. Isso
 * troca uma única união global (superlinear no Clipper e no polygon-clipping, que varrem tudo junto) por muitas uniões
 * pequenas. Devolve os índices de cada componente (em ordem do primeiro operando), ou `null` se não há o que separar.
 */
export function componentesDaUniao(parts: readonly MultiPolygon[]): number[][] | null {
  if (parts.length < MIN_OPERANDOS) return null;
  const caixas: Box[] = parts.map((m) => boxOf(m.flatMap((p) => p.flat())));
  const grade = new GradeDeCaixas(caixas);
  const pai = parts.map((_, i) => i);
  const raiz = (i: number): number => {
    while (pai[i] !== i) {
      pai[i] = pai[pai[i]!]!;
      i = pai[i]!;
    }
    return i;
  };
  for (let i = 0; i < parts.length; i++) {
    for (const j of grade.consulta(caixas[i]!, FOLGA)) {
      if (j <= i) continue;
      const a = raiz(i), b = raiz(j);
      if (a !== b) pai[Math.max(a, b)] = Math.min(a, b);
    }
  }
  const grupos = new Map<number, number[]>();
  parts.forEach((_, i) => {
    const r = raiz(i);
    const g = grupos.get(r);
    if (g) g.push(i);
    else grupos.set(r, [i]);
  });
  return grupos.size > 1 ? [...grupos.values()] : null;
}
