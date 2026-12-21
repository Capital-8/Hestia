import { formatarChamadaBarra, type ArmaduraBarra, type DadosChamadaBarra, type PosicaoBarra } from '@hestia/model';
import type { PapelTraco } from './estilo.ts';
import type { Lang } from '../i18n.ts';

/**
 * Chamada de barra `qtd N pos ø bitola c/esp C=cm` montada pelo formatador único da tabela de ferros, no idioma do
 * desenho (o símbolo decimal acompanha o idioma, igual ao da tabela). `quantidade` troca a do grupo (estribos de uma zona).
 */
export function chamadaDaPosicao(posicao: PosicaoBarra, lang: Lang, quantidade: number = posicao.quantidade, espacamentoCm: number | undefined = posicao.espacamentoCm): string {
  const d: DadosChamadaBarra & { lang?: Lang } = {
    quantidade,
    posicao: posicao.numero,
    bitolaMm: posicao.bitolaMm,
    comprimentoM: posicao.comprimentoUnitarioM,
    lang,
    ...(espacamentoCm !== undefined ? { espacamentoCm } : {}),
  };
  return formatarChamadaBarra(d);
}

/**
 * Papel de traço (cor de família) de uma posição: a MESMA cor na tabela de ferros, no detalhe de dobramento e nas
 * plantas. Malha da face superior é negativa; nas vigas, quem sabe se a posição é negativa passa `negativa`.
 */
export function papelDaPosicao(posicao: PosicaoBarra, barra?: ArmaduraBarra, negativa = false): PapelTraco {
  if (posicao.papel === 'arranque') return 'barra-arranque';
  if (posicao.papel === 'estribo' || posicao.papel === 'estriboVertical') return 'estribo-corte';
  if (negativa || (posicao.papel === 'malha' && barra?.face === 'superior')) return 'barra-negativa';
  return 'barra';
}
