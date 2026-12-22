/**
 * Defeitos de moradia que reprovam a planta por melhor que seja o resto: pilar solto no meio de um ambiente, braço
 * estreito sem uso, espaço fechado sem ambiente e área de circulação grande demais.
 */

import { pointInPolygon } from '@hestia/geom';
import { areaEstreita, LARGURA_APROVEITAVEL, PILAR_SOLTO, SOBRA_TOLERADA, TETO_REPROVADO } from '../notaArquitetonica.ts';
import { retangulosDoContorno } from '../notaDoProjeto.ts';
import type { ContextoRegra, PavimentoAnalisavel, ProblemaCritico, Regra } from '../tipos.ts';
import { m2, nomeDe, pct, porPavimento, problema } from './util.ts';

const temQuarto = (c: ContextoRegra): boolean => c.planta.pavimentos.some((p) => p.ambientes.some((a) => a.uso === 'quarto'));
const reprovar = (p: ProblemaCritico): ProblemaCritico => ({ ...p, tetoNota: TETO_REPROVADO });

/** Área do trecho de escada que ocupa a circulação deste pavimento (pé ou chegada). */
function areaDeEscada(ctx: ContextoRegra, pav: PavimentoAnalisavel): number {
  const circulacao = new Set(pav.ambientes.filter((a) => a.zona === 'circulacao').map((a) => a.id));
  return ctx.planta.pavimentos
    .flatMap((p) => p.escadas)
    .filter((e) => (e.ambienteBaseId !== null && circulacao.has(e.ambienteBaseId)) || (e.ambienteTopoId !== null && circulacao.has(e.ambienteTopoId)))
    .reduce((soma, e) => {
      const pts = e.contorno.flat();
      if (pts.length === 0) return soma;
      const xs = pts.map((q) => q.x);
      const ys = pts.map((q) => q.y);
      return soma + (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    }, 0);
}

export const PILAR_NO_MIOLO: Regra = {
  id: 'rac.pilar_solto',
  familia: 'racionalidade',
  titulo: 'Pilar solto no meio do ambiente',
  nivelPadrao: 'importante',
  aplica: temQuarto,
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      pav.ambientes.flatMap((a) => {
        const rets = retangulosDoContorno(a.poligono[0]!);
        const soltos = (pav.pilares ?? []).filter((c) =>
          [-1, 1].every((dx) => [-1, 1].every((dy) => pointInPolygon({ x: c.at.x + dx * PILAR_SOLTO, y: c.at.y + dy * PILAR_SOLTO }, a.poligono))),
        );
        if (soltos.length === 0 || rets.length === 0) return [];
        return [
          reprovar(
            problema(PILAR_NO_MIOLO, pav, {
              ambienteIds: [a.id],
              elementoIds: soltos.map((c) => c.id),
              medido: soltos.length,
              recomendado: 0,
              mensagem: `${nomeDe(a)} tem ${soltos.length === 1 ? 'um pilar solto' : `${soltos.length} pilares soltos`} no meio: atrapalha o uso e a circulação.`,
              sugestao: 'Levar o apoio para uma parede ou para o contorno, vencendo o vão com viga.',
            }),
          ),
        ];
      }),
    );
  },
};

export const SOBRA_ESTREITA: Regra = {
  id: 'dim.sobra_estreita',
  familia: 'dimensoes',
  titulo: 'Braço ou nicho estreito sem uso',
  nivelPadrao: 'importante',
  aplica: temQuarto,
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      pav.ambientes.flatMap((a) => {
        if (['circulacao', 'escada', 'varanda', 'garagem', 'outro'].includes(a.uso)) return [];
        const sobra = areaEstreita(retangulosDoContorno(a.poligono[0]!), LARGURA_APROVEITAVEL);
        if (sobra <= SOBRA_TOLERADA) return [];
        return [
          reprovar(
            problema(SOBRA_ESTREITA, pav, {
              ambienteIds: [a.id],
              medido: sobra,
              recomendado: 0,
              mensagem: `${nomeDe(a)} tem ${m2(sobra)} em braço ou nicho estreito demais para usar: sobra de planta.`,
              sugestao: 'Deslocar a parede para incorporar a sobra ao ambiente vizinho ou alargar o trecho.',
            }),
          ),
        ];
      }),
    );
  },
};

export const AREA_SEM_AMBIENTE: Regra = {
  id: 'dim.area_sem_ambiente',
  familia: 'dimensoes',
  titulo: 'Área fechada sem ambiente',
  nivelPadrao: 'importante',
  aplica: temQuarto,
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      (pav.vazios ?? []).map((v) =>
        reprovar(
          problema(AREA_SEM_AMBIENTE, pav, {
            medido: v.area,
            recomendado: 0,
            mensagem: `Há ${m2(v.area)} fechados por paredes sem ambiente nem uso.`,
            sugestao: 'Incorporar a área a um ambiente vizinho ou dar a ela um uso.',
          }),
        ),
      ),
    );
  },
};

/** Acima desta fração do pavimento (sem a escada) a circulação reprova a planta. */
const CIRCULACAO_REPROVA = 0.12;
const CIRCULACAO_MINIMA = 10;

export const CIRCULACAO_GRANDE: Regra = {
  id: 'circ.excesso',
  familia: 'circulacao',
  titulo: 'Circulação grande demais',
  nivelPadrao: 'importante',
  aplica: temQuarto,
  verifica(ctx) {
    return porPavimento(ctx, (pav) => {
      const ids = pav.ambientes.filter((a) => a.zona === 'circulacao' && !a.comum).map((a) => a.id);
      const livre = pav.areaCirculacao - areaDeEscada(ctx, pav);
      const total = pav.areaAmbientes;
      if (ids.length === 0 || total <= 0 || livre <= CIRCULACAO_MINIMA || livre / total <= CIRCULACAO_REPROVA) return [];
      return [
        reprovar(
          problema(CIRCULACAO_GRANDE, pav, {
            ambienteIds: ids,
            medido: livre / total,
            recomendado: CIRCULACAO_REPROVA,
            mensagem: `Circulação de ${m2(livre)} sem contar a escada (${pct(livre / total)} do pavimento): área demais só para passar.`,
            sugestao: 'Encurtar ou estreitar a circulação e devolver a área aos ambientes.',
          }),
        ),
      ];
    });
  },
};

export const REGRAS_REPROVACAO: readonly Regra[] = [PILAR_NO_MIOLO, SOBRA_ESTREITA, AREA_SEM_AMBIENTE, CIRCULACAO_GRANDE];
