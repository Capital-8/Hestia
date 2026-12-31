import type { Peca } from '../tipos.ts';
import { puxadorAlca } from './marcenariaKit.ts';

/*
 * Puxador em alça no lugar da barrinha reta das famílias antigas: recebe a peça antiga (chapa de frente, eixo y, com medidas de
 * seção e saliência em número) e devolve a alça do kit na MESMA caixa, com o mesmo id, nome, material, `repetir` e `quando`.
 * A alça vai no grupo das ferragens, então some da lista de corte; a quantidade continua na lista de ferragens da família.
 */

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
  const { repetir, quando, material } = barra;
  return puxadorAlca(barra.id, barra.nome, vertical ? 'vertical' : 'horizontal', x, face, z, vertical ? altura : largura, vertical ? largura : altura, barra.espessura, {
    ...(material === undefined ? {} : { material }), ...(repetir === undefined ? {} : { repetir }), ...(quando === undefined ? {} : { quando }),
  });
}
