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

/** Categoria elétrica da luminária (0.2.9). A categoria antiga `iluminacao` continua válida só na leitura de arquivos. */
export const CATEGORIA_DE_LUMINARIA = 'luminaria' as const;
/** Categoria de iluminação dos projetos antigos, normalizada para `luminaria` na abertura (sem mudar `SCHEMA_VERSION`). */
export const CATEGORIA_DE_LUMINARIA_LEGADA = 'iluminacao' as const;

/**
 * Família de luminária lida de um projeto antigo: a categoria `iluminacao` (Arquitetura) vira a categoria elétrica
 * `luminaria`, com disciplina `eletrico`, sem tocar no resto da família. Demais categorias passam intactas. Puro: devolve
 * a própria família quando não há nada a mudar; nunca perde dado.
 */
export function normalizarFamiliaDeLuminaria(f: Familia): Familia {
  if (f.categoria !== CATEGORIA_DE_LUMINARIA_LEGADA) return f;
  return { ...f, categoria: CATEGORIA_DE_LUMINARIA, disciplina: 'eletrico' };
}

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

/** Valor de um parâmetro numérico (mm): ambiente resolvido, depois padrão da família; `null` se não existir. */
function valorParametroMm(familia: Familia, env: Readonly<Record<string, unknown>> | undefined, id: string): number | null {
  if (!familia.parametros.some((p) => p.id === id)) return null;
  const doEnv = medidaMm(env, id);
  if (doEnv !== null) return doEnv;
  const padrao = familia.parametros.find((p) => p.id === id)?.padrao;
  return typeof padrao === 'number' && Number.isFinite(padrao) && padrao >= 0 ? padrao : 0;
}

/**
 * Família de caixa orientada pela parede (geometria local em X×Z, profundidade em +Y) que também é de teto:
 * no forro gira para o eixo vertical (boca para baixo).
 */
export function eixoLocalYNoTeto(familia: Pick<Familia, 'hospedagem' | 'montagemTeto'>): boolean {
  return familia.hospedagem === 'parede' && familia.montagemTeto !== undefined;
}

/** Inclinação 3D (`[inclinação, giro]`) que leva a geometria local de eixo Y para vertical (boca para baixo). */
export function inclinacaoNoTeto(familia: Pick<Familia, 'hospedagem' | 'montagemTeto'>): [number, number] | undefined {
  return eixoLocalYNoTeto(familia) ? [Math.PI / 2, Math.PI / 2] : undefined;
}

/**
 * Faixa vertical local (mm) ocupada pela peça de teto antes da pose: em z para as luminárias (a partir de `hInst`,
 * quando a família tem o parâmetro), ou em y (profundidade) para as caixas de geometria de parede.
 */
export function medidasVerticaisNoTetoMm(
  familia: Familia,
  env?: Readonly<Record<string, unknown>>,
): { minMm: number; maxMm: number } | null {
  if (!familia.montagemTeto) return null;
  const A = medidaMm(env, 'A');
  if (A === null) return null;
  if (eixoLocalYNoTeto(familia)) {
    const P = valorParametroMm(familia, env, 'P');
    if (P === null) return null;
    return { minMm: 0, maxMm: P };
  }
  const base = valorParametroMm(familia, env, 'hInst') ?? 0;
  const extra = valorParametroMm(familia, env, 'HC') ?? 0;
  return { minMm: base, maxMm: base + A + extra };
}

/**
 * Distância (mm) da origem da família ao plano do forro, ou `null` quando a família não é de teto.
 * `env` é o ambiente resolvido da instância (mm), como o devolvido por `resolverComponente(...).env`.
 */
export function deslocamentoAteOTetoMm(familia: Familia, env?: Readonly<Record<string, unknown>>): number | null {
  const montagem = familia.montagemTeto;
  if (!montagem) return null;
  const medidas = medidasVerticaisNoTetoMm(familia, env);
  if (!medidas) return null;
  switch (montagem.modo) {
    case 'pendurada':
    case 'sobreposta':
      return medidas.maxMm;
    case 'embutida': {
      const espessura = montagem.espessuraMm;
      const esp = typeof espessura === 'number' && Number.isFinite(espessura) && espessura >= 0 ? espessura : 0;
      return medidas.minMm + esp;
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
