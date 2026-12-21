import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';

/*
 * Espelho interno fechado com janelas por módulo (quadro de distribuição, ficha elet-quadro-real): peças opacas por posição
 * DIN (acima, abaixo e duas laterais) que deixam uma janela da alavanca, mais uma moldura fina em volta. Separado do
 * `mepCorposEletrica.ts` só para manter o arquivo dentro do limite de linhas; as fórmulas são as mesmas do quadro.
 */

export interface OpcoesEspelhoJanelas {
  corpo: (id: string, nome: string, papel: Corpo['papel'], forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3) => Corpo;
  y: (expr: string) => string;
  z: (expr: string) => string;
  /** Condição de visibilidade (interior visível, espelhoInterno ligado, espelho fechado). */
  quando: string;
  material: string;
  face: Ponto3;
}

export function corposEspelhoJanelas(o: OpcoesEspelhoJanelas): Corpo[] {
  const { corpo, y, z, quando, material: BR, face: FACE } = o;
  // Espelho fechado com janelas: cada posição DIN (passo de 18 mm) tem 4 peças opacas (acima, abaixo e duas laterais) que
  // deixam uma janela retangular de 12 × 26 mm: a alavanca tem 10 × 13 mm e percorre ~12 mm entre ligada e desligada; a
  // janela cobre esse curso inteiro. Centro da janela em -17,5 mm a partir do centro do trilho (calibrado na foto: alavanca desligada na base).
  const PASSO_DIN = '18';
  const JANELA_MEIA_L = 6;
  const JANELA_MEIA_A = 13;
  const JANELA_CENTRO = -17.5;
  const PLACA_MEIA_A = 60;
  const colunaJanela = '(floor((i - 1) / posicoesPorTrilho))';
  const colunaX = `(L / 2 - posicoesPorTrilho * ${PASSO_DIN} / 2 + ((i - 1) - ${colunaJanela} * posicoesPorTrilho + 0.5) * ${PASSO_DIN})`;
  const linhaZ = `(A - 70 - ${colunaJanela} * 120)`;
  const janelaPeca = (id: string, nome: string, dx: string, largura: string, dz: number, altura: string): Corpo => ({
    ...corpo(id, nome, 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura, altura, raioCanto: '0.5' },
      comprimento: 'max(1, e)',
    }, [`${colunaX} + (${dx})`, y('8'), z(`${linhaZ} + (${dz})`)], BR, FACE),
    repetir: 'trilhos * posicoesPorTrilho',
    quando,
  });
  const espelhoJanelas: Corpo[] = [
    janelaPeca('espelhoJanelaTopo', 'Espelho: faixa acima da janela', '0', PASSO_DIN, (JANELA_CENTRO + JANELA_MEIA_A + PLACA_MEIA_A) / 2, `${PLACA_MEIA_A - JANELA_CENTRO - JANELA_MEIA_A}`),
    janelaPeca('espelhoJanelaBase', 'Espelho: faixa abaixo da janela', '0', PASSO_DIN, (JANELA_CENTRO - JANELA_MEIA_A - PLACA_MEIA_A) / 2, `${PLACA_MEIA_A + JANELA_CENTRO - JANELA_MEIA_A}`),
    janelaPeca('espelhoJanelaEsq', 'Espelho: lateral esquerda da janela', `-${JANELA_MEIA_L} - 1.5`, '3', JANELA_CENTRO, `${2 * JANELA_MEIA_A}`),
    janelaPeca('espelhoJanelaDir', 'Espelho: lateral direita da janela', `${JANELA_MEIA_L} + 1.5`, '3', JANELA_CENTRO, `${2 * JANELA_MEIA_A}`),
  ];
  // Moldura fina do espelho fechado: quatro filetes em volta de todo o conjunto de janelas.
  const molduraEspelho = (id: string, nome: string, xExpr: string, zExpr: string, largura: string, altura: string): Corpo => ({
    ...corpo(id, nome, 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura, altura, raioCanto: '0.5' },
      comprimento: 'max(1, e)',
    }, [xExpr, y('8'), z(zExpr)], BR, FACE),
    quando,
  });
  const meiaLargura = `(posicoesPorTrilho * ${PASSO_DIN} / 2 + 1)`;
  const espelhoMoldura: Corpo[] = [
    molduraEspelho('espelhoMolduraEsq', 'Moldura do espelho (esquerda)', `L / 2 - ${meiaLargura}`, `A - 70 - (trilhos - 1) * 60 - 0`, '1.5', `${PLACA_MEIA_A * 2} * trilhos`),
    molduraEspelho('espelhoMolduraDir', 'Moldura do espelho (direita)', `L / 2 + ${meiaLargura}`, `A - 70 - (trilhos - 1) * 60 - 0`, '1.5', `${PLACA_MEIA_A * 2} * trilhos`),
    molduraEspelho('espelhoMolduraTopo', 'Moldura do espelho (topo)', 'L / 2', `A - 70 + ${PLACA_MEIA_A}`, `2 * ${meiaLargura}`, '1.5'),
    molduraEspelho('espelhoMolduraBase', 'Moldura do espelho (base)', 'L / 2', `A - 70 - (trilhos - 1) * 120 - ${PLACA_MEIA_A}`, `2 * ${meiaLargura}`, '1.5'),
  ];
  return [...espelhoJanelas, ...espelhoMoldura];
}
