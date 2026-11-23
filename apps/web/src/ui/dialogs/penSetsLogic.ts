import { PEN_SETS, graphicsOf, levelGraphicsOf, lineWeightMm, penSetMatching, sectionGraphicsOf, type PenSet, type Project } from '@hestia/model';
import { fmtNum, type Lang } from '../../editor/i18n.ts';

/**
 * JSON com as chaves de objeto em ordem: a ordem de inserção (que difere entre o padrão e os conjuntos) não pode
 * decidir se dois gráficos são iguais.
 */
function jsonCanonico(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  );
}

/**
 * Conjunto em uso agora: dentre os conjuntos com os mesmos pesos e categorias do projeto, escolhe o que combina com o
 * estado do estilo de prancha (ligado em algum nível ou no corte). `standard` e `sheet` têm os mesmos dados, então a
 * comparação dos dados sozinha devolveria sempre `standard`. Sem correspondência, `null` (conjunto personalizado).
 */
export function emUso(p: Project): PenSet['id'] | null {
  const g = graphicsOf(p);
  if (penSetMatching(g) === null) return null;
  const pesos = jsonCanonico(g.lineWeights);
  const categorias = jsonCanonico(g.categories);
  const candidatos = PEN_SETS.filter(
    (s) => jsonCanonico(s.lineWeights) === pesos && jsonCanonico(s.categories) === categorias,
  );
  if (candidatos.length === 0) return null;
  const estiloLigado = p.levels.some((l) => levelGraphicsOf(p, l.id).estiloPrancha === true)
    || sectionGraphicsOf(p).estiloPrancha === true;
  return (candidatos.find((s) => s.estiloPrancha === estiloLigado) ?? candidatos[0]!).id;
}

/** Espessura de corte da parede em mm de papel na escala pedida (denominador), com o separador decimal do idioma. */
export function paredeCortada(set: PenSet, scale: number, lang: Lang): string {
  return `${fmtNum(lineWeightMm(set.lineWeights, set.categories.wall.cutWeight, scale), 2, lang)} mm`;
}
