/** Resumo curto da casa criada: o bastante para o modelo relatar ao usuário sem consultar elemento por elemento. */

import type { JsonValue } from '@hestia/action-api';
import type { PavimentoCriado } from './materializar.ts';
import type { Escolha } from './programa.ts';

const d2 = (v: number): number => Math.round(v * 100) / 100;
const d1 = (v: number): number => Math.round(v * 10) / 10;

export function resumoDaCasa(escolha: Escolha): { [chave: string]: JsonValue } {
  const s = escolha.solucao;
  const achados = s.nota.achados.slice(0, 4).map((a) => a.texto);
  const alertas = [...achados, ...(s.faltas ?? []).filter((f) => !achados.includes(f))];
  return {
    largura: d2(s.largura),
    profundidade: d2(s.profundidade),
    areaConstruida: d1(s.areaConstruida),
    nota: d1(s.nota.nota),
    medidas: {
      circulacaoPercentual: d1(s.nota.medidas.percentualCirculacao),
      maiorCorredor: d2(s.nota.medidas.maiorCorredor),
      piorProporcao: d2(s.nota.medidas.piorProporcao),
    },
    alertas,
    premissas: escolha.premissas,
    alternativas: Math.max(0, escolha.alternativas - 1),
  };
}

/** Ambientes criados em uma linha cada: nome e área. */
export const linhasDeAmbientes = (pav: PavimentoCriado): JsonValue =>
  pav.ambientes.map((a) => ({ id: a.id, nome: a.nome, area: a.area }));

/** Contagens no lugar das listas de ids. */
export const contagens = (pav: PavimentoCriado): JsonValue => ({
  paredes: pav.paredes.length,
  portas: pav.portas.length,
  janelas: pav.janelas.length,
  pisos: pav.pisos.length,
  forros: pav.forros.length,
  ...(pav.pilares.length ? { pilares: pav.pilares.length } : {}),
  ...(pav.guardaCorpos.length ? { guardaCorpos: pav.guardaCorpos.length } : {}),
});
