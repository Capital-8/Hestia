/* Chamada numerada do preventivo na planta, com cache por instância. */
import { caixaDoComponente, resolverComponente } from '@hestia/engine';
import { levelElevation, type Component, type Lang, type Project, unitsOf } from '@hestia/model';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { dadosAnotacaoEmergencia, desenharChamadaPreventivo, textoAnotacaoEmergencia } from '@hestia/model';
import { chamadaPreventivoEmPlanta } from './planChamadasPreventivo.ts';

interface ResultadoChamadaPlanta {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/** Cache por instância e opções: mover/redesenhar outro item reaproveita a chamada já montada. */
const CACHE_CHAMADA_PLANTA = new WeakMap<Component, { familias: unknown; cota: number; porChave: Map<string, ResultadoChamadaPlanta> }>();
const TETO_CACHE_CHAMADA_PLANTA = 8;
const estatisticasChamada = { calculos: 0, acertos: 0 };

/** Contadores para os testes de fluidez: chamadas numeradas efetivamente montadas na planta. */
export function estatisticasChamadaPreventivaPlanta(): { calculos: number; acertos: number } {
  return { ...estatisticasChamada };
}

export function zerarEstatisticasChamadaPreventivaPlanta(): void {
  estatisticasChamada.calculos = 0;
  estatisticasChamada.acertos = 0;
}

export function chamadaPreventivaEmCache(
  p: Project,
  e: Component,
  lang: Lang,
  escala: number,
  numero: number,
  theme: PlanTheme,
): ResultadoChamadaPlanta {
  const familias = p.componentFamilies;
  const cota = levelElevation(p, e.levelId);
  const unidades = unitsOf(p, lang);
  const chave = `${lang}|${escala}|${numero}|${theme.ink}|${JSON.stringify(unidades.length)}|${unidades.decimalSymbol}`;
  const guardado = CACHE_CHAMADA_PLANTA.get(e);
  if (guardado && guardado.familias === familias && guardado.cota === cota) {
    const entrada = guardado.porChave.get(chave);
    if (entrada) {
      estatisticasChamada.acertos += 1;
      return entrada;
    }
  }
  estatisticasChamada.calculos += 1;
  const res = resolverComponente(p, e);
  const caixa = caixaDoComponente(p, e, res);
  const ancora: [number, number] = caixa
    ? [(caixa.min[0] + caixa.max[0]) / 2, (caixa.min[1] + caixa.max[1]) / 2]
    : [e.x, e.y];
  const familia = familias?.[e.familyId];
  const dadosEmerg = familia ? dadosAnotacaoEmergencia(familia, res.env, lang) : null;
  const anotacao = dadosEmerg && dadosEmerg.mostrar ? textoAnotacaoEmergencia(dadosEmerg, lang, unidades) : null;
  const chamada = desenharChamadaPreventivo(e, {
    ancora,
    escala,
    numero,
    lang,
    corTinta: theme.ink,
    anotacao,
  });
  const resultado = chamadaPreventivoEmPlanta(chamada, { escala, theme });
  const porChave = guardado && guardado.familias === familias && guardado.cota === cota ? guardado.porChave : new Map<string, ResultadoChamadaPlanta>();
  if (!guardado || guardado.familias !== familias || guardado.cota !== cota) {
    CACHE_CHAMADA_PLANTA.set(e, { familias, cota, porChave });
  }
  porChave.set(chave, resultado);
  if (porChave.size > TETO_CACHE_CHAMADA_PLANTA) {
    const maisAntiga = porChave.keys().next().value;
    if (maisAntiga !== undefined) porChave.delete(maisAntiga);
  }
  return resultado;
}
