import type { Corpo } from '../tiposCorpo.ts';
import {
  ESPESSURA_PLACA,
  FACE,
  FRENTE_PLACA,
  FUNDO_MODULO,
  MAT_BRANCO_MODULO,
  MAT_CONTATO,
  MAT_METAL,
  MAT_MODULO_VERMELHO,
  MAT_PLACA_BRANCA,
  MAT_PRETO_FURO,
  corpo,
  corposCaixaReaproveitada,
  faceModulo,
  furo,
  led,
  redondo,
  retalho,
  cond,
  type JanelaPlaca,
  type OpcoesSlot,
} from './pecasEletricasPlacas.ts';

/*
 * Ficha elet-oito-modelos (fase 1): tomada 2P+T e interruptor simples com a aparência da referência de catálogo (padrão
 * brasileiro, só os modelos normais). Medidas tiradas da foto de referência (placa 4×2 retrato 76 × 114 mm):
 *  - cantos da placa com raio 5 mm (a referência tem cantos bem arredondados e chanfro leve);
 *  - janela da tomada 50% da largura × 15,5% da altura, quase no centro (1,1 mm acima do meio);
 *  - face da tomada em hexágono achatado: topo e base retos e pontas laterais em 45°, como na foto;
 *  - pinos a 19 mm entre centros (±9,5 mm) na linha do centro; o terra fica 2,7 mm acima, no centro;
 *  - parafusos cromados com fenda em cruz a 76 mm entre centros (±38 mm), não furos pretos;
 *  - tecla do interruptor simples com a mesma janela da tomada; com 2 ou 3 teclas a janela antiga (57% × 57%) é mantida.
 */

/** Raio de canto da placa 4×2 de referência (mm). */
export const RAIO_PLACA_REF = '5';

/** Janela da tomada de referência: 50% da largura × 15,5% da altura, 1,1 mm acima do meio. */
export const JANELA_TOMADA_REF: JanelaPlaca = { largura: 'L * 0.5', altura: 'A * 0.155', dz: 'A * 0.01' };

/**
 * Janela das teclas: uma tecla usa a mesma janela da tomada de referência; 2 ou 3 teclas mantêm a janela antiga de 57% × 57%
 * (duplo e triplo seguem na fase própria). Só aritmética, para a fórmula valer em qualquer instância.
 */
export const JANELA_TECLAS_REF: JanelaPlaca = {
  largura: 'L * (0.5 + 0.07 * (min(teclas, 2) - 1))',
  altura: 'A * (0.155 + 0.415 * (min(teclas, 2) - 1))',
  dz: 'A * 0.01',
};

/** Parafusos de fixação cromados com fenda em cruz, 80 mm entre centros (±40 mm do centro da placa). */
function parafusosReferencia(): Corpo[] {
  const saida: Corpo[] = [];
  const posicoes: Array<[string, string]> = [
    ['1', 'hInst + A / 2 - 40'],
    ['2', 'hInst + A / 2 + 40'],
  ];
  for (const [n, z] of posicoes) {
    saida.push(
      redondo(`furo_fixacao_${n}`, `Parafuso de fixação ${n}`, 'generico', 'L / 2', '-6.5', z, '5.6', '0.5', MAT_METAL, '16', FACE),
      retalho(`furo_fixacao_${n}_fenda_a`, `Fenda do parafuso ${n} (horizontal)`, 'generico', 'L / 2', '-6.55', z, '3.6', '0.8', '0.1', MAT_PRETO_FURO, '0', FACE),
      retalho(`furo_fixacao_${n}_fenda_b`, `Fenda do parafuso ${n} (vertical)`, 'generico', 'L / 2', '-6.55', z, '0.8', '3.6', '0.1', MAT_PRETO_FURO, '0', FACE),
    );
  }
  return saida;
}

/** Moldura metálica fina em volta da janela (a linha cinza da referência), saindo 0,2 mm da face da placa. */
function molduraJanela(janela: JanelaPlaca): Corpo {
  return corpo(
    'molduraJanela',
    'Moldura da janela',
    'tampa',
    {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: `(${janela.largura}) + 1.2`, altura: `(${janela.altura}) + 1.2`, espessura: '0.5', raioCanto: '0.5' },
      comprimento: '0.25',
    },
    ['L / 2', '-6.25', `hInst + A / 2 + (${janela.dz})`],
    MAT_METAL,
    FACE,
  );
}

/** Placa maciça 4×2 com cantos de raio 5 (sem anel vazado, para não sobrar contorno atrás da janela), moldura, caixa e parafusos. */
function placaMaciçaReferencia(): Corpo {
  return corpo(
    'espelho',
    'Espelho branco fosco 4×2',
    'tampa',
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: RAIO_PLACA_REF }, comprimento: ESPESSURA_PLACA, chanfrarArestas: '1' },
    ['L / 2', FRENTE_PLACA, 'hInst + A / 2'],
    MAT_PLACA_BRANCA,
    FACE,
  );
}

/** Placa de referência: placa maciça, moldura da janela, caixa 4×2 reaproveitada e parafusos. */
function corposPlacaReferencia(janela: JanelaPlaca): Corpo[] {
  return [
    placaMaciçaReferencia(),
    molduraJanela(janela),
    ...corposCaixaReaproveitada(),
    ...parafusosReferencia(),
  ];
}

/** Frente dos módulos de referência: 0,2 mm à frente da face da placa maciça (a face fica rente à moldura). */
const FRENTE_MODULO_REF = '-6.2';

/** Módulo da tomada: janela retangular de fundo e, sobre ela, um módulo oval (pílula achatada) branco em 127 V e vermelho em 220 V. */
function faceTomadaOval(op: OpcoesSlot): Corpo[] {
  const p = op.prefixo;
  const larg = `(${op.largura}) * 0.95`;
  const alt = `(${op.altura}) * 0.9`;
  const comp = `max(0.2, (${FUNDO_MODULO}) - (${FRENTE_MODULO_REF}))`;
  const perfil = { tipo: 'retangulo' as const, largura: larg, altura: alt, raioCanto: `(${alt}) / 2` };
  const origem: [string, string, string] = [op.x, FRENTE_MODULO_REF, op.z];
  // Fundo retangular da janela (cantos da janela ficam claros, sem a caixa atrás).
  const fundo = corpo(`${p}_fundo_janela`, 'Fundo da janela da tomada', 'tampa', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: op.largura!, altura: op.altura!, raioCanto: '0' }, comprimento: `max(0.2, (${FUNDO_MODULO}) - (-6.1))` }, [op.x, '-6.1', op.z], MAT_BRANCO_MODULO, FACE);
  return [
    fundo,
    corpo(`${p}_face_clara`, 'Face da tomada (127 V)', 'tampa', { tipo: 'extrusao', perfil, comprimento: comp }, origem, MAT_PLACA_BRANCA, FACE, { quando: cond(op.quando, 'tensao == 127')! }),
    corpo(`${p}_face_vermelha`, 'Face da tomada (220 V)', 'tampa', { tipo: 'extrusao', perfil, comprimento: comp }, origem, MAT_MODULO_VERMELHO, FACE, { quando: cond(op.quando, 'tensao == 220')! }),
  ];
}

/** Pinos (±9,5 mm na linha do centro) e terra 2,7 mm acima, no centro da face; contatos de latão dentro dos furos. */
function furosTomadaReferencia(op: OpcoesSlot, corrente: 10 | 20): Corpo[] {
  const d = corrente === 20 ? '5.6' : '4.8';
  const posicoes: Array<[string, string, string]> = [
    ['pino_esq', `(${op.x}) - 9.5`, `${op.z}`],
    ['pino_dir', `(${op.x}) + 9.5`, `${op.z}`],
    ['terra', op.x, `(${op.z}) + 2.7`],
  ];
  const saida: Corpo[] = [];
  for (const [id, x, z] of posicoes) {
    saida.push(furo(op, id, x, z, d));
    saida.push(redondo(`${op.prefixo}_contato_${id}`, 'Contato da tomada', 'generico', x, `(${op.frente}) - 0.25`, z, '2.4', '0.1', MAT_CONTATO, '12', FACE));
  }
  return saida;
}

/** Tomada 2P+T (10 A ou 20 A) em placa 4×2 com a aparência da referência. */
export function corposTomadaReferencia(corrente: 10 | 20 = 10): Corpo[] {
  const op: OpcoesSlot = {
    prefixo: 't1',
    x: 'L / 2',
    z: `hInst + A / 2 + (${JANELA_TOMADA_REF.dz})`,
    largura: JANELA_TOMADA_REF.largura,
    altura: JANELA_TOMADA_REF.altura,
    frente: FRENTE_MODULO_REF,
    moderno: true,
  };
  return [...corposPlacaReferencia(JANELA_TOMADA_REF), ...faceTomadaOval(op), ...furosTomadaReferencia(op, corrente), ...led(op)];
}

/**
 * Teclas do interruptor: retângulos largos e planos com cantos arredondados e um relevo de 0,35 mm (sombra na borda).
 * Com 2 ou 3 teclas empilhadas na mesma janela (mesmas fórmulas de antes).
 */
function teclasReferencia(op: OpcoesSlot): Corpo[] {
  const p = op.prefixo;
  const alt = op.altura ?? '40';
  const altura = `((${alt}) - (n - 1)) / n`;
  const z = `(${op.z}) + (((n + 1) / 2 - i) * (${altura} + 1))`;
  const extra = { repetir: 'teclas' };
  return [
    retalho(`${p}_tecla_clara`, 'Tecla do interruptor (127 V)', 'tampa', op.x, '-6.35', z, op.largura ?? '24', altura, '0.35', MAT_PLACA_BRANCA, '1.2', FACE, { ...extra, quando: cond(op.quando, 'tensao == 127')! }),
    retalho(`${p}_tecla_vermelha`, 'Tecla do interruptor (220 V)', 'tampa', op.x, '-6.35', z, op.largura ?? '24', altura, '0.35', MAT_MODULO_VERMELHO, '1.2', FACE, { ...extra, quando: cond(op.quando, 'tensao == 220')! }),
  ];
}

/** Interruptor de 1 a 3 teclas em placa 4×2 com a aparência da referência (a tecla simples segue a janela da tomada). */
export function corposInterruptorReferencia(): Corpo[] {
  const op: OpcoesSlot = {
    prefixo: 'interruptor',
    x: 'L / 2',
    z: `hInst + A / 2 + (${JANELA_TECLAS_REF.dz})`,
    largura: JANELA_TECLAS_REF.largura,
    altura: JANELA_TECLAS_REF.altura,
    frente: FRENTE_MODULO_REF,
    moderno: true,
  };
  return [...corposPlacaReferencia(JANELA_TECLAS_REF), ...faceModulo({ ...op, frente: '-6.2' }), ...teclasReferencia(op), ...led(op)];
}
