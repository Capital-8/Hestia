import type { Familia } from './familia/tipos.ts';
import type { Id, Project } from './types.ts';

/*
 * Ponto de inserção no CENTRO (ficha elet-posicao-teto): as peças elétricas de forro/teto listadas aqui passam a nascer
 * centradas no ponto clicado. O insertor compensa o centro da caixa local (sem mudar a geometria nem a pose gravada); na
 * leitura de projeto antigo a família só ganha `origem: 'centro'`, preservando a posição já salva dos componentes.
 */

/** Famílias cujo ponto de inserção é o centro da peça (id estável da biblioteca). */
export const FAMILIAS_ORIGEM_CENTRO: ReadonlySet<Id> = new Set<Id>([
  'fam_luz_plafon',
  'fam_luminaria_plafon_redondo',
  'fam_luminaria_plafon_quadrado',
  'fam_luminaria_painel_led_redondo',
  'fam_luminaria_painel_led_quadrado',
  'fam_luminaria_painel_led_retangular',
  'fam_luminaria_forro_modular',
  'fam_caixa_octogonal',
  'fam_caixa_luminaria',
  'fam_luminaria_ponto_luz_teto',
]);

/** Família com o ponto de inserção no centro; devolve a própria família quando nada muda. */
export function normalizarFamiliaOrigemCentro(f: Familia): Familia {
  if (!FAMILIAS_ORIGEM_CENTRO.has(f.id) || f.origem === 'centro') return f;
  return { ...f, origem: 'centro' };
}

/**
 * Projeto com as famílias conhecidas marcadas com origem no centro. Não reescreve posições de componente nem geometria:
 * um componente salvo com a origem antiga no canto fica exatamente onde estava (a ferramenta de inserção compensa apenas
 * as instâncias novas).
 */
export function normalizarOrigemCentroDoProjeto(p: Project): Project {
  const familias = p.componentFamilies;
  if (!familias) return p;
  let mudou = false;
  const normalizadas: NonNullable<Project['componentFamilies']> = {};
  for (const [id, familia] of Object.entries(familias)) {
    const normalizada = normalizarFamiliaOrigemCentro(familia);
    if (normalizada !== familia) mudou = true;
    normalizadas[id] = normalizada;
  }
  return mudou ? { ...p, componentFamilies: normalizadas } : p;
}
