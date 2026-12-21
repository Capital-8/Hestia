import { formatarChamadaBarra, type DadosChamadaBarra, type PosicaoBarra } from '@hestia/model';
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
