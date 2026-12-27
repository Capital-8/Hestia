/** Do traçado em pixels à curva limpa em mm: quinas, alisamento e poucos pontos de controle. */

import { ActionError } from '@hestia/action-api';
import { tracar } from './contorno.ts';
import { acharQuinas, alisar, comprimento, reamostrar, resumir } from './curva.ts';
import type { V2, V3 } from './linear.ts';
import { doEspaco, noEspaco, pixelNoPlano } from './planos.ts';
import { bordaDe, type Curva, type Plano, type Referencia } from './sessao.ts';

export interface PedidoLinha {
  id: string;
  /** [u, v] ou [u, v, 1] para quina. */
  pontos: number[][];
  plano?: Plano;
  fechada?: boolean;
  livre?: boolean;
  faixa?: number;
  maxPontos?: number;
}

const PASSO = 2;

export function decalcar(ref: Referencia, pedido: PedidoLinha): Curva & { apoio: number } {
  const { raster, vista } = ref;
  const fechada = pedido.fechada === true;
  const marcados = pedido.pontos.map((p): V2 => [p[0]!, p[1]!]);
  for (const [u, v] of marcados) {
    if (!(u >= -2 && v >= -2 && u <= raster.largura + 2 && v <= raster.altura + 2)) {
      throw new ActionError('invalid_params', `linha "${pedido.id}": o ponto [${u}, ${v}] está fora da imagem de ${raster.largura}×${raster.altura} px`);
    }
  }
  const dentro = marcados.map((p): V2 => [Math.max(0, Math.min(raster.largura - 1, p[0])), Math.max(0, Math.min(raster.altura - 1, p[1]))]);
  const faixa = pedido.faixa ?? Math.max(8, raster.largura * 0.009);
  const marcadas = new Set(pedido.pontos.flatMap((p, i) => (p[2] === 1 ? [i] : [])));
  const t = tracar(bordaDe(ref), dentro, { faixa, fechado: fechada, livre: pedido.livre === true, quinas: marcadas });

  // Passo constante, para as quinas e o alisamento não dependerem do caminho em escada.
  const n = Math.max(8, Math.min(1500, Math.round(comprimento(t.pontos, fechada) / PASSO)));
  const denso = reamostrar(t.pontos, n, fechada);
  const perto = (q: number[]): number => denso.reduce((m, p, i) => (Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!) < Math.hypot(denso[m]![0]! - q[0]!, denso[m]![1]! - q[1]!) ? i : m), 0);
  const pedidas = pedido.pontos.flatMap((p, i) => (p[2] === 1 ? [perto(t.pontos[t.marcas[i]!]!)] : []));
  const achadas = acharQuinas(alisar(denso, 2, new Set(pedidas), fechada), 6, 40, fechada).filter((i) => pedidas.every((j) => Math.abs(i - j) > 14));
  const quinas = [...pedidas, ...achadas].sort((a, b) => a - b);
  const limpo = alisar(denso, 3, new Set(quinas), fechada) as V2[];

  const curva: Curva & { apoio: number } = { id: pedido.id, refId: ref.id, px: limpo, fechada, apoio: t.apoio };
  if (!pedido.plano) return curva;
  if (!vista) throw new ActionError('invalid_params', `a referência "${ref.id}" não tem câmera nem escala: abra com "pontos" (foto) ou "orto" (desenho)`);
  const plano = pedido.plano;
  const mm = limpo.map((p): V3 => {
    const q = pixelNoPlano(vista, p, plano);
    if (!q) throw new ActionError('invalid_params', `linha "${pedido.id}": o plano ${plano.eixo}=${plano.valor} é visto quase de perfil nesta foto; escolha outro plano ou outra foto`);
    return q;
  });
  const no2d = mm.map((q) => doEspaco(q, plano.eixo));
  // Tolerância de 1,5 px, levada para mm pela escala média da curva.
  const mmPorPx = comprimento(mm, fechada) / Math.max(1, comprimento(limpo, fechada));
  const controle = resumir(no2d, quinas, mmPorPx * 1.5, pedido.maxPontos ?? 24, fechada);
  return { ...curva, plano, mm: mm.map((q) => noEspaco(doEspaco(q, plano.eixo), plano)), controle: controle.map((c) => ({ p: c.p as V2, quina: c.quina })) };
}
