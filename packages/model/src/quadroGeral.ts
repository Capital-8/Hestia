import { CORRENTES_CAIXA_MOLDADA, CORRENTES_DISJUNTOR_DIN } from './moduloDinPotenciaDados.ts';
import type { Project } from './types.ts';

/* Disjuntor geral do quadro: a mesma conta para a montagem automática, o diagrama unifilar e o quadro de cargas. */

/** Menor geral sugerido (A), quando o cabo de alimentação o comporta. */
const GERAL_MINIMO_A = 40;

export interface GeralEscolhido {
  tipo: 'GERAL' | 'CAIXA_MOLDADA';
  corrente: number;
  /** Capacidade (A) do cabo de alimentação declarado, quando ele não comporta nenhum geral que atenda a carga. */
  caboInsuficienteA?: number;
}

/**
 * O geral nunca fica abaixo da corrente do quadro. Com cabo de alimentação declarado, fica dentro da capacidade dele; se
 * nenhum valor atende as duas pontas, vale a carga e a capacidade volta em `caboInsuficienteA` para virar aviso.
 */
export function escolherGeralAutomatico(
  _p: Pick<Project, 'dimensionamentoEletrico'>,
  correnteQuadroA: number,
  capacidadeCondutorA: number | null,
  usarMoldada: boolean,
  tabelaDisjuntores: readonly number[],
): GeralEscolhido {
  const tabela = tabelaDisjuntores.filter((x) => Number.isFinite(x) && x > 0);
  const moldadas: readonly number[] = CORRENTES_CAIXA_MOLDADA;
  // Acima do fim da tabela do projeto a lista segue com os valores de mercado.
  const acima = CORRENTES_DISJUNTOR_DIN.filter((x) => x > Math.max(0, ...tabela));
  const candidatos = [...new Set([...tabela, ...acima, ...moldadas])].sort((a, b) => a - b);
  const minimo = Math.max(correnteQuadroA, GERAL_MINIMO_A) - 1e-9;
  const daCarga = candidatos.find((x) => x >= minimo) ?? candidatos[candidatos.length - 1]!;
  const capacidade = capacidadeCondutorA !== null && Number.isFinite(capacidadeCondutorA) && capacidadeCondutorA > 0 ? capacidadeCondutorA : null;
  let corrente = daCarga;
  let caboInsuficienteA: number | undefined;
  if (capacidade !== null) {
    const cabe = candidatos.filter((x) => x <= capacidade + 1e-9);
    const maior = cabe[cabe.length - 1];
    const dentro = cabe.find((x) => x >= minimo) ?? (maior !== undefined && maior >= correnteQuadroA - 1e-9 ? maior : undefined);
    if (dentro === undefined) caboInsuficienteA = capacidade;
    else corrente = dentro;
  }
  const soMoldada = moldadas.includes(corrente) && !tabela.includes(corrente);
  const tipo = usarMoldada && (soMoldada || correnteQuadroA > 125) ? 'CAIXA_MOLDADA' : 'GERAL';
  return { tipo, corrente, ...(caboInsuficienteA === undefined ? {} : { caboInsuficienteA }) };
}

export const avisoDoCaboDeAlimentacao = (correnteA: number, geralA: number, caboA: number): string =>
  `A corrente do quadro (${correnteA.toFixed(1).replace('.', ',')} A) pede geral de ${geralA} A, acima do que o cabo de alimentação declarado suporta (${caboA} A).`; // units-ok: corrente em ampères num aviso só em português; não é medida do projeto
