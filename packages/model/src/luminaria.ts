import type { Familia } from './familia/tipos.ts';
import type { Id, Project } from './types.ts';

/*
 * Altura de inserção das luminárias de teto (ficha W57). A família diz COMO ela se prende ao forro
 * (`Familia.montagemTeto`); a instância nasce com a peça nessa altura, relativa ao nível:
 *   pendurada / sobreposta → z = pé-direito − A (o topo da peça encosta no teto);
 *   embutida              → z = pé-direito − espessura do aro (o aro fica abaixo do forro).
 * Pé-direito = elevação do nível de cima − elevação deste; sem nível acima, `defaults.wallHeight`. Piso e parede não
 * têm `montagemTeto` e continuam em z = 0. Funções puras: quem grava a instância é a ferramenta/painel.
 */

/** Teto do deslocamento: peça mais alta que o pé-direito fica apoiada no piso (z = 0) em vez de afundar. */
const Z_MINIMO = 0;

/** Pé-direito (m) do nível: nível imediatamente acima ou a altura padrão do projeto; sempre positivo. */
export function peDireitoDoNivel(p: Pick<Project, 'levels' | 'defaults'>, levelId: Id): number {
  const nivel = p.levels.find((l) => l.id === levelId);
  const padrao = p.defaults.wallHeight;
  if (!nivel) return padrao;
  let acima: number | null = null;
  for (const l of p.levels) {
    if (l.elevation > nivel.elevation && (acima === null || l.elevation < acima)) acima = l.elevation;
  }
  const pe = acima === null ? padrao : acima - nivel.elevation;
  return Number.isFinite(pe) && pe > 0 ? pe : padrao;
}

/** Valor numérico não negativo do ambiente resolvido (mm), ou `null`. */
function medidaMm(env: Readonly<Record<string, unknown>> | undefined, id: string): number | null {
  const valor = env?.[id];
  return typeof valor === 'number' && Number.isFinite(valor) && valor >= 0 ? valor : null;
}

/**
 * Distância (mm) da origem da família ao plano do forro, ou `null` quando a família não é de teto.
 * `env` é o ambiente resolvido da instância (mm), como o devolvido por `resolverComponente(...).env`.
 */
export function deslocamentoAteOTetoMm(familia: Familia, env?: Readonly<Record<string, unknown>>): number | null {
  const montagem = familia.montagemTeto;
  if (!montagem) return null;
  switch (montagem.modo) {
    case 'pendurada':
    case 'sobreposta':
      return medidaMm(env, 'A');
    case 'embutida': {
      const espessura = montagem.espessuraMm;
      return typeof espessura === 'number' && Number.isFinite(espessura) && espessura >= 0 ? espessura : 0;
    }
    default:
      return null;
  }
}

/**
 * `z` (m) da instância para a luminária nascer presa ao teto do nível, ou `null` quando não se aplica.
 * Arredonda a 1 µm (determinismo) e nunca desce abaixo do piso do nível.
 */
export function zInicialNoNivel(
  p: Pick<Project, 'levels' | 'defaults'>,
  familia: Familia,
  levelId: Id,
  env?: Readonly<Record<string, unknown>>,
): number | null {
  const altura = deslocamentoAteOTetoMm(familia, env);
  if (altura === null) return null;
  const z = peDireitoDoNivel(p, levelId) - altura / 1000;
  return Math.max(Z_MINIMO, Math.round(z * 1e6) / 1e6);
}
