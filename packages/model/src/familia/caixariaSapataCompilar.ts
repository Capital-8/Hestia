import type { Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Sapata de MDF em peça única (ficha M-C2b). Uma tábua em pé, de altura `rodape.altura`, espessura `esp`, sob o corpo (que
 * sobe `altura`, como nos demais rodapés). Material `corpo` (entra no plano de corte), sem fita, veio 'a' como `cx_rodape`.
 * Sentido `largura` (padrão): eixo 'y' (espessura em Y), comprimento L, em x = 0 e y = recuo, z = 0.
 * Sentido `profundidade`: eixo 'x' (espessura em X), comprimento P - recuo, em y = recuo, centrada: x = (L - esp) / 2, z = 0.
 */

/** Peça `cx_sapata` do rodapé `sapata` (vazio para os demais tipos ou altura zero). */
export function compilarSapata(cx: Caixaria): Peca[] {
  if (cx.rodape.tipo !== 'sapata' || !(cx.rodape.altura > 0)) return [];
  const recuo = String(Math.max(0, cx.rodape.recuo));
  const altura = String(cx.rodape.altura);
  const base = { id: 'cx_sapata', nome: 'Sapata', papel: 'rodape' as const, espessura: 'esp', material: 'corpo', veio: 'a' as const };
  if (cx.rodape.sapataSentido === 'profundidade') {
    return [{ ...base, eixo: 'x', origem: ['(L - esp) / 2', recuo, '0'], tamanho: [`P - ${recuo}`, altura] }];
  }
  return [{ ...base, eixo: 'y', origem: ['0', recuo, '0'], tamanho: ['L', altura] }];
}
