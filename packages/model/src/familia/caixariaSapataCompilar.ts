import { FITA_CAIXARIA } from './caixariaAfim.ts';
import type { Peca } from './tipos.ts';
import type { Caixaria, LadoSapata } from './tiposCaixaria.ts';

/*
 * Sapata de MDF em peça única (ficha M-C2b). Uma tábua em pé, de altura `rodape.altura`, espessura `esp`, sob o corpo (que
 * sobe `altura`, como nos demais rodapés). Material `corpo` (entra no plano de corte), fita só nas pontas que aparecem, veio 'a' como `cx_rodape`.
 * Sapata antiga (sem `sapataLados`): uma peça `cx_sapata`. Sentido `largura` (padrão): eixo 'y' (espessura em Y), comprimento L,
 * em x = 0 e y = recuo, z = 0. Sentido `profundidade`: eixo 'x' (espessura em X), comprimento P - recuo, em y = recuo, centrada:
 * x = (L - esp) / 2, z = 0.
 * Com `sapataLados` (sapata por lados): uma peça por lado escolhido, `cx_sapata_frente|fundo|esq|dir`. Frente e fundo cobrem a
 * largura toda (cantos); esquerda e direita ficam entre eles. Sem sobreposição; `sapataSentido` é ignorado.
 */

/** Lados da sapata na ordem em que as peças saem. */
export const LADOS_SAPATA: readonly LadoSapata[] = ['frente', 'fundo', 'esquerda', 'direita'];

const SUFIXO_LADO: Record<LadoSapata, string> = { frente: 'frente', fundo: 'fundo', esquerda: 'esq', direita: 'dir' };

/** Pontas de uma tábua que corre na largura. */
const PONTAS = { l: FITA_CAIXARIA, o: FITA_CAIXARIA };

/** Peça de um lado da sapata; `recuo` e `altura` já em texto (mm). */
function pecaDeLado(lado: LadoSapata, recuo: string, altura: string): Peca {
  const base = { id: `cx_sapata_${SUFIXO_LADO[lado]}`, nome: 'Sapata', papel: 'rodape' as const, espessura: 'esp', material: 'corpo', veio: 'a' as const };
  switch (lado) {
    case 'frente':
      return { ...base, eixo: 'y', origem: ['0', recuo, '0'], tamanho: ['L', altura], fita: PONTAS };
    case 'fundo':
      return { ...base, eixo: 'y', origem: ['0', 'P - esp', '0'], tamanho: ['L', altura], fita: PONTAS };
    case 'esquerda':
      return { ...base, eixo: 'x', origem: ['0', `${recuo} + esp`, '0'], tamanho: [`P - ${recuo} - 2 * esp`, altura] };
    case 'direita':
      return { ...base, eixo: 'x', origem: ['L - esp', `${recuo} + esp`, '0'], tamanho: [`P - ${recuo} - 2 * esp`, altura] };
  }
}

/** Peças da sapata do rodapé `sapata` (vazio para os demais tipos ou altura zero). */
export function compilarSapata(cx: Caixaria): Peca[] {
  if (cx.rodape.tipo !== 'sapata' || !(cx.rodape.altura > 0)) return [];
  const recuo = String(Math.max(0, cx.rodape.recuo));
  const altura = String(cx.rodape.altura);
  const lados = cx.rodape.sapataLados;
  if (lados !== undefined) {
    return LADOS_SAPATA.filter((lado) => lados.includes(lado)).map((lado) => pecaDeLado(lado, recuo, altura));
  }
  const base = { id: 'cx_sapata', nome: 'Sapata', papel: 'rodape' as const, espessura: 'esp', material: 'corpo', veio: 'a' as const };
  if (cx.rodape.sapataSentido === 'profundidade') {
    return [{ ...base, eixo: 'x', origem: ['(L - esp) / 2', recuo, '0'], tamanho: [`P - ${recuo}`, altura], fita: { o: FITA_CAIXARIA } }];
  }
  return [{ ...base, eixo: 'y', origem: ['0', recuo, '0'], tamanho: ['L', altura], fita: PONTAS }];
}
