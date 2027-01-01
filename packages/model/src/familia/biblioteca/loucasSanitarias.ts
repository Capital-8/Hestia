import type { Familia } from '../tipos.ts';
import { bloco, comprimento, nova } from './novosApoio.ts';
import { corposBide, corposMictorio, simboloBidePlanta, simboloMictorioPlanta } from './loucasEsculpidas.ts';
import { corposBaciaSanitaria } from './mepCorposLoucas.ts';
import { simboloBaciaSanitariaPlanta } from './mepSimbolosSanitaria.ts';

/*
 * Novas louças sanitárias paramétricas realistas (ficha F7):
 * - Bacia sanitária com caixa acoplada (`fam_bacia_caixa_acoplada`)
 * - Mictório de louça (`fam_mictorio`)
 * - Bidê com misturador (`fam_bide`)
 */

const CE = 'mat_ceramica';

function pecaNominal(detalhe: ('grosso' | 'medio' | 'fino')[] = ['grosso']) {
  return { ...bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', CE), detalhe3d: detalhe };
}

export const FAMILIA_BACIA_CAIXA_ACOPLADA: Familia = {
  ...nova({
    id: 'fam_bacia_caixa_acoplada',
    nome: 'Bacia sanitária com caixa acoplada',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao: 'Bacia sanitária de louça com pedestal esculpido, bojo côncavo, assento anatômico e caixa acoplada traseira com acionamento duplo.',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 370, 340, 440, 5),
      comprimento('P', 'Profundidade total', 680, 600, 760, 5),
      comprimento('A', 'Altura total (caixa)', 770, 700, 840, 5),
      comprimento('hB', 'Altura da bacia', 400, 360, 440, 5),
    ],
    pecas: [pecaNominal()],
    tipos: [
      { id: 'padrao', nome: 'Bacia caixa acoplada 370 × 680 × 770', valores: { L: 370, P: 680, A: 770, hB: 400 } },
      { id: 'compacta', nome: 'Bacia compacta 360 × 650 × 750', valores: { L: 360, P: 650, A: 750, hB: 390 } },
    ],
    tipoPadrao: 'padrao',
  }),
  corpos: corposBaciaSanitaria(true, 'P * 0.72'),
  corposSubstituemPecas3d: true,
  ligacoes: [
    { id: 'esgoto', nome: 'Saída de esgoto', dominio: 'esgoto', sistema: 'Esgoto primário', secao: 'redonda', posicao: ['L / 2', 'P - 300', '0'], direcao: ['0', '0', '-1'], diametro: '100', fluxo: 'saida' },
    { id: 'agua', nome: 'Entrada de água fria', dominio: 'agua_fria', sistema: 'Água fria', secao: 'redonda', posicao: ['L * 0.15', 'P', '200'], direcao: ['0', '1', '0'], diametro: '20', fluxo: 'entrada' },
  ],
  simbolos: [simboloBaciaSanitariaPlanta('0.72', true)],
  ifc: { classe: 'IFCSANITARYTERMINAL' },
};

export const FAMILIA_MICTORIO: Familia = {
  ...nova({
    id: 'fam_mictorio',
    nome: 'Mictório de louça',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao: 'Mictório suspenso de louça em peça única, com concha aberta na frente, abas laterais, borda enrolada, grelha no fundo e válvula de descarga cromada aparente.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 340, 280, 420, 5),
      comprimento('P', 'Profundidade', 320, 260, 400, 5),
      comprimento('A', 'Altura do corpo', 560, 450, 700, 5),
      comprimento('hInst', 'Altura da base', 600, 400, 800, 10),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'A', CE), detalhe3d: ['grosso'] }],
    tipos: [{ id: 'padrao', nome: 'Mictório 340 × 320 × 560', valores: { L: 340, P: 320, A: 560, hInst: 600 } }],
    tipoPadrao: 'padrao',
  }),
  corposSubstituemPecas3d: true,
  corpos: corposMictorio(),
  ligacoes: [
    { id: 'agua', nome: 'Entrada de água fria', dominio: 'agua_fria', sistema: 'Água fria', secao: 'redonda', posicao: ['L / 2', 'P', 'hInst + A'], direcao: ['0', '1', '0'], diametro: '20', fluxo: 'entrada' },
    { id: 'esgoto', nome: 'Saída de esgoto', dominio: 'esgoto', sistema: 'Esgoto primário', secao: 'redonda', posicao: ['L / 2', 'P', 'hInst + 60'], direcao: ['0', '1', '0'], diametro: '40', fluxo: 'saida' },
  ],
  simbolos: [simboloMictorioPlanta()],
  ifc: { classe: 'IFCSANITARYTERMINAL' },
};

export const FAMILIA_BIDE: Familia = {
  ...nova({
    id: 'fam_bide',
    nome: 'Bidê de louça',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao: 'Bidê de piso em peça única, com pé em curva contínua até a borda, concha oval, ladrão, ralo com grelha e misturador cromado de três furos.',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 370, 330, 420, 5),
      comprimento('P', 'Profundidade', 560, 500, 640, 5),
      comprimento('A', 'Altura', 390, 350, 430, 5),
    ],
    pecas: [pecaNominal()],
    tipos: [{ id: 'padrao', nome: 'Bidê 370 × 560 × 390', valores: { L: 370, P: 560, A: 390 } }],
    tipoPadrao: 'padrao',
  }),
  corposSubstituemPecas3d: true,
  corpos: corposBide(),
  ligacoes: [
    { id: 'esgoto', nome: 'Saída de esgoto', dominio: 'esgoto', sistema: 'Esgoto primário', secao: 'redonda', posicao: ['L / 2', 'P * 0.45', '0'], direcao: ['0', '0', '-1'], diametro: '40', fluxo: 'saida' },
    { id: 'agua_fria', nome: 'Entrada de água fria', dominio: 'agua_fria', sistema: 'Água fria', secao: 'redonda', posicao: ['L / 2 - 60', 'P', '180'], direcao: ['0', '1', '0'], diametro: '20', fluxo: 'entrada' },
    { id: 'agua_quente', nome: 'Entrada de água quente', dominio: 'agua_quente', sistema: 'Água quente', secao: 'redonda', posicao: ['L / 2 + 60', 'P', '180'], direcao: ['0', '1', '0'], diametro: '22', fluxo: 'entrada' },
  ],
  simbolos: [simboloBidePlanta()],
  ifc: { classe: 'IFCSANITARYTERMINAL' },
};

export const LOUCAS_SANITARIAS: Familia[] = [FAMILIA_BACIA_CAIXA_ACOPLADA, FAMILIA_MICTORIO, FAMILIA_BIDE];
