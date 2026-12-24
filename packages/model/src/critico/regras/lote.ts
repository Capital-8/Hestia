/** Implantação no lote: a construção fechada respeita o recuo de cada lado. */

import type { Vec2 } from '@hestia/geom';
import { TETO_REPROVADO } from '../notaArquitetonica.ts';
import type { PlantaAnalisavel, Regra } from '../tipos.ts';
import { m1, porPavimento, problema } from './util.ts';

/** O recuo é medido até o eixo da parede: meia parede de tolerância. */
const TOLERANCIA = 0.11;

const temQuarto = (c: { planta: PlantaAnalisavel }): boolean => c.planta.pavimentos.some((p) => p.ambientes.some((a) => a.uso === 'quarto'));

/** Distância do ponto ao lado `a→b`, positiva para dentro de um contorno anti-horário. */
function paraDentro(q: Vec2, a: Vec2, b: Vec2): number {
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / L;
}

export const RECUO: Regra = {
  id: 'impl.recuo',
  familia: 'racionalidade',
  titulo: 'Construção dentro do recuo',
  nivelPadrao: 'importante',
  aplica: (c) => temQuarto(c) && !!c.planta.lotes?.length,
  verifica(ctx) {
    const lote = ctx.planta.lotes![0]!;
    return porPavimento(ctx, (pav) => {
      const pontos = pav.ambientes.filter((a) => a.uso !== 'varanda').flatMap((a) => a.poligono[0]!);
      if (pontos.length === 0) return [];
      return lote.lados.flatMap((lado, i) => {
        const a = lote.contorno[i]!;
        const b = lote.contorno[(i + 1) % lote.contorno.length]!;
        const menor = Math.min(...pontos.map((q) => paraDentro(q, a, b)));
        if (lado.recuo <= 0 || menor >= lado.recuo - TOLERANCIA) return [];
        const nome = lado.papel === 'frente' ? 'de frente' : lado.papel === 'fundo' ? 'de fundos' : 'lateral';
        return [
          {
            ...problema(RECUO, pav, {
              elementoIds: [lote.id],
              medido: menor,
              recomendado: lado.recuo,
              mensagem: `Recuo ${nome} de ${m1(Math.max(0, menor))}, menor que os ${m1(lado.recuo)} do lote.`,
              sugestao: 'Recuar a construção ou rever o recuo do lote.',
            }),
            tetoNota: TETO_REPROVADO,
          },
        ];
      });
    });
  },
};

export const REGRAS_LOTE: readonly Regra[] = [RECUO];
