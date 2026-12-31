import type { Parametro, Peca } from '../tipos.ts';
import { derivado } from './geralApoio.ts';
import { puxadorAlca } from './marcenariaKit.ts';

/*
 * Puxador em alça no lugar da barrinha reta das famílias antigas: recebe a peça antiga (chapa de frente, eixo y, com medidas de
 * seção e saliência em número) e devolve a alça do kit na MESMA caixa, com o mesmo id, nome e material.
 * A alça vai no grupo das ferragens, então some da lista de corte; a quantidade continua na lista de ferragens da família.
 * Com uma alça por porta, a repetição vem por parâmetro DERIVADO (`N_PUXADORES`): a peça de ferragem fica fora das escolhas por clique.
 */

/** Derivado que repete a alça uma vez por porta. */
export const N_PUXADORES: Parametro = derivado('nPux', 'Puxadores', 'nPortas');

const SO_NUMERO = /^-?\d+(\.\d+)?$/;

/** Alça na caixa da barra: o sentido é o da medida que não é a seção (a seção é a única escrita como número simples). */
export function emAlca(barra: Peca): Peca {
  const [largura, altura] = barra.tamanho;
  const [x, y, z] = barra.origem;
  const vertical = SO_NUMERO.test(largura);
  if (barra.eixo !== 'y' || vertical === SO_NUMERO.test(altura) || !SO_NUMERO.test(y) || !SO_NUMERO.test(barra.espessura)) {
    throw new Error(`Puxador ${barra.id}: a barra precisa ser de frente, com uma seção e uma saliência em número`);
  }
  const face = Number(y) + Number(barra.espessura);
  const { material } = barra;
  const porPorta = barra.repetir === 'nPortas';
  const repetir = porPorta ? N_PUXADORES.id : barra.repetir;
  const quando = porPorta ? undefined : barra.quando;
  return puxadorAlca(barra.id, barra.nome, vertical ? 'vertical' : 'horizontal', x, face, z, vertical ? altura : largura, vertical ? largura : altura, barra.espessura, {
    ...(material === undefined ? {} : { material }), ...(repetir === undefined ? {} : { repetir }), ...(quando === undefined ? {} : { quando }),
  });
}
