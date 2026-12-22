/**
 * Defeitos de moradia que reprovam a planta por melhor que seja o resto: pilar solto no meio de um ambiente, braço
 * estreito sem uso, espaço fechado sem ambiente e área de circulação grande demais.
 */

import { pointInPolygon } from '@hestia/geom';
import { AREA_CAUDA, areaEstreita, CIRCULACAO_COBRADA, CIRCULACAO_COBRADA_TERREA, CIRCULACAO_MAXIMA, FORMA_QUARTO_MINIMA, LARGURA_APROVEITAVEL, LARGURA_CAUDA, PILAR_SOLTO, SOBRA_TOLERADA, TETO_REPROVADO, cabeQuadrado, SALA_LIVRE } from '../notaArquitetonica.ts';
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
      if (ids.length === 0 || total <= 0 || livre <= (ctx.planta.pavimentos.filter((p) => p.ambientes.length > 0).length > 1 ? CIRCULACAO_COBRADA : CIRCULACAO_COBRADA_TERREA) || livre / total <= CIRCULACAO_MAXIMA) return [];
      return [
        reprovar(
          problema(CIRCULACAO_GRANDE, pav, {
            ambienteIds: ids,
            medido: livre / total,
            recomendado: CIRCULACAO_MAXIMA,
            mensagem: `Circulação de ${m2(livre)} sem contar a escada (${pct(livre / total)} do pavimento): área demais só para passar.`,
            sugestao: 'Encurtar ou estreitar a circulação e devolver a área aos ambientes.',
          }),
        ),
      ];
    });
  },
};

export const QUARTO_RECORTADO: Regra = {
  id: 'dim.quarto_recortado',
  familia: 'dimensoes',
  titulo: 'Quarto em L ou com cauda de corredor',
  nivelPadrao: 'importante',
  aplica: temQuarto,
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      pav.ambientes.flatMap((a) => {
        if (a.uso !== 'quarto') return [];
        const anel = a.poligono[0]!;
        const rets = retangulosDoContorno(anel);
        if (rets.length < 2) return [];
        const xs = anel.map((q) => q.x);
        const ys = anel.map((q) => q.y);
        const area = rets.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0);
        const forma = area / ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)));
        const cauda = areaEstreita(rets, LARGURA_CAUDA);
        if (forma >= FORMA_QUARTO_MINIMA && cauda <= AREA_CAUDA) return [];
        return [
          reprovar(
            problema(QUARTO_RECORTADO, pav, {
              ambienteIds: [a.id],
              medido: forma,
              recomendado: FORMA_QUARTO_MINIMA,
              mensagem:
                forma < FORMA_QUARTO_MINIMA
                  ? `${nomeDe(a)} ocupa só ${pct(forma)} do retângulo que o envolve: quarto em L.`
                  : `${nomeDe(a)} tem ${m2(cauda)} em faixa estreita: um trecho de corredor dentro do quarto.`,
              sugestao: 'Regularizar o quarto num retângulo, levando a sobra para closet, banheiro ou vizinho.',
            }),
          ),
        ];
      }),
    );
  },
};

/** Folga entre a projeção da escada e um vão de janela na parede em que ela encosta (m). */
const FOLGA_ESCADA_JANELA = 0.1;
/** Distância (m) da projeção da escada ao eixo da parede para ela contar como encostada. */
const ESCADA_ENCOSTADA = 0.45;

export const ESCADA_NA_JANELA: Regra = {
  id: 'esc.janela',
  familia: 'verticais',
  titulo: 'Escada passando na frente de janela',
  nivelPadrao: 'importante',
  aplica: (c) => c.planta.pavimentos.some((p) => p.escadas.length > 0),
  verifica(ctx) {
    const escadas = ctx.planta.pavimentos.flatMap((p) => p.escadas.filter((e) => e.tipo === 'escada'));
    return porPavimento(ctx, (pav) =>
      pav.aberturas.flatMap((o) => {
        if (o.tipo !== 'janela' || !o.paraExterior) return [];
        const daqui = escadas.filter((e) => e.pavimentoBaseId === pav.id || e.pavimentoTopoId === pav.id);
        const bate = daqui.some((e) => {
          const cantos = [
            { x: e.caixa.minX, y: e.caixa.minY },
            { x: e.caixa.maxX, y: e.caixa.maxY },
          ];
          const ao = cantos.map((q) => (q.x - o.centro.x) * o.u.x + (q.y - o.centro.y) * o.u.y);
          const fora = cantos.map((q) => (q.x - o.centro.x) * o.n.x + (q.y - o.centro.y) * o.n.y);
          const perto = Math.min(...fora) <= ESCADA_ENCOSTADA && Math.max(...fora) >= -ESCADA_ENCOSTADA;
          return perto && Math.min(...ao) - FOLGA_ESCADA_JANELA < o.largura / 2 - 0.01 && Math.max(...ao) + FOLGA_ESCADA_JANELA > -o.largura / 2 + 0.01;
        });
        if (!bate) return [];
        return [
          reprovar(
            problema(ESCADA_NA_JANELA, pav, {
              ambienteIds: o.ambienteInterno ? [o.ambienteInterno] : [],
              elementoIds: [o.id],
              mensagem: 'A escada passa na frente de uma janela.',
              sugestao: 'Deslocar a janela para fora da projeção da escada ou mudar a escada de parede.',
            }),
          ),
        ];
      }),
    );
  },
};

export const VARANDA_SEM_PORTA: Regra = {
  id: 'acesso.varanda_sem_porta',
  familia: 'circulacao',
  titulo: 'Varanda sem acesso por dentro',
  nivelPadrao: 'importante',
  aplica: temQuarto,
  verifica(ctx) {
    return porPavimento(ctx, (pav) =>
      pav.ambientes.flatMap((a) => {
        if (a.uso !== 'varanda') return [];
        if (pav.conexoes.some((c) => (c.a === a.id && c.b !== 'exterior') || (c.b === a.id && c.a !== 'exterior'))) return [];
        return [
          reprovar(
            problema(VARANDA_SEM_PORTA, pav, {
              ambienteIds: [a.id],
              mensagem: `${nomeDe(a)} não tem porta nem passagem a partir da casa.`,
              sugestao: 'Abrir uma porta de um ambiente vizinho para ela, ou eliminá-la.',
            }),
          ),
        ];
      }),
    );
  },
};

export const ESCADA_TOMA_A_SALA: Regra = {
  id: 'esc.sala',
  familia: 'verticais',
  titulo: 'Escada tomando a sala',
  nivelPadrao: 'importante',
  aplica: (c) => c.planta.pavimentos.some((p) => p.escadas.length > 0),
  verifica(ctx) {
    const escadas = ctx.planta.pavimentos.flatMap((p) => p.escadas.filter((e) => e.tipo === 'escada'));
    return porPavimento(ctx, (pav) => {
      const salas = pav.ambientes.filter((a) => a.uso === 'sala');
      const caixas = escadas
        .filter((e) => e.pavimentoBaseId === pav.id)
        .map((e) => ({ x0: e.caixa.minX, y0: e.caixa.minY, x1: e.caixa.maxX, y1: e.caixa.maxY }));
      const comEscada = salas.filter((a) => caixas.some((c) => pointInPolygon({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, a.poligono)));
      if (!comEscada.length || salas.some((a) => cabeQuadrado(retangulosDoContorno(a.poligono[0]!), caixas, SALA_LIVRE))) return [];
      return [
        reprovar(
          problema(ESCADA_TOMA_A_SALA, pav, {
            ambienteIds: comEscada.map((a) => a.id),
            mensagem: `Fora da projeção da escada, ${nomeDe(comEscada[0]!)} não tem um espaço de estar de ${m2(SALA_LIVRE * SALA_LIVRE)}.`,
            sugestao: 'Tirar a escada da sala, alargar a sala ou abrir mão da garagem fechada.',
          }),
        ),
      ];
    });
  },
};

export const REGRAS_REPROVACAO: readonly Regra[] = [PILAR_NO_MIOLO, SOBRA_ESTREITA, AREA_SEM_AMBIENTE, CIRCULACAO_GRANDE, QUARTO_RECORTADO, ESCADA_NA_JANELA, VARANDA_SEM_PORTA, ESCADA_TOMA_A_SALA];
