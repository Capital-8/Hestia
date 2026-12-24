import { polosPelaTensao } from './quadroMontagem.ts';

/** Carga de um circuito para o cálculo da corrente geral do quadro. */
export interface CargaCircuitoQuadro {
  tensao: number;
  /** Potência considerada do circuito (VA). */
  potenciaVA: number;
}

/**
 * Corrente de linha do quadro pela carga dos circuitos, na regra de cada rede:
 *  - uma fase (127 V): carga / tensão;
 *  - duas fases (220 V): carga / tensão entre fases;
 *  - três fases (380 V): carga / (raiz de 3 × tensão entre fases).
 * Nas redes monofásicas de 127 V distribuídas em mais de uma fase, a carga é repartida entre R/S/T pela mesma ordem gulosa
 * da montagem (maior carga primeiro) e vale a fase MAIS carregada — não a soma das fases. A corrente devolvida é o maior
 * valor entre R, S e T (A). Sem carga válida, zero.
 */
export function correnteGeralDoQuadro(cargas: readonly CargaCircuitoQuadro[]): number {
  const validas = cargas
    .map((c, i) => ({ tensao: c.tensao, va: c.potenciaVA, i }))
    .filter((c) => Number.isFinite(c.tensao) && c.tensao > 0 && Number.isFinite(c.va) && c.va > 0)
    .sort((a, b) => b.va - a.va || a.i - b.i);
  if (validas.length === 0) return 0;
  const cargaFase: Record<'R' | 'S' | 'T', number> = { R: 0, S: 0, T: 0 };
  const correnteFase: Record<'R' | 'S' | 'T', number> = { R: 0, S: 0, T: 0 };
  for (const c of validas) {
    const polos = polosPelaTensao(c.tensao);
    if (polos === 3) {
      const corrente = c.va / (Math.sqrt(3) * c.tensao);
      for (const f of ['R', 'S', 'T'] as const) {
        correnteFase[f] += corrente;
        cargaFase[f] += c.va / 3;
      }
      continue;
    }
    const fase = (['R', 'S', 'T'] as const).reduce((menor, f) => (cargaFase[f] < cargaFase[menor] ? f : menor), 'R');
    correnteFase[fase] += c.va / c.tensao;
    cargaFase[fase] += c.va;
  }
  return Math.max(correnteFase.R, correnteFase.S, correnteFase.T);
}
