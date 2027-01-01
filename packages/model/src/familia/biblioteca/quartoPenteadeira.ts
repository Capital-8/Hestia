import type { Familia, Parametro } from '../tipos.ts';
import { comCorposNo3d, MADEIRA, opcao, OPCOES_ESTRUTURA } from './geradoresApoio.ts';
import { ACAB_CORPO, ACAB_PORTA, parametroAcabPuxador } from './moveisChapa.ts';
import { corposDe, pecasDe } from './moveisMadeira.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import { chapa, comprimento, derivado, enumerado, inteiro, nova } from './novosApoio.ts';
import { ACABAMENTOS_QUARTO } from './quartoAcabamentos.ts';
import { corposDoEspelho, FITA_LED, LAMPADAS, LUZ, partesDoEspelho, pecasDoEspelho, REDONDO } from './quartoPenteadeiraEspelho.ts';
import { ACAB_DISCO, ACAB_TAMPO_PENT, MAD, NOS_PES, partesDaPenteadeira, puxadores } from './quartoPenteadeiraMovel.ts';

/*
 * Penteadeira com espelho. Referências: modelo de pés de madeira com 2 gavetas e espelho redondo, 1180 × 450 mm (pés de 640 mm);
 * modelo de 1 gaveta com corrediça telescópica e espelho retangular, 1000 × 530 × 1718 mm, MDF de 15 mm; camarim de 1103 × 450 ×
 * 1800 mm com espelho de 863 × 788 mm numa moldura de 1016 × 890 × 75 mm. Tampo entre 750 e 770 mm nos modelos lidos.
 *
 * Gavetas entre as laterais, com a frente embutida; um painel em pé atrás trava a caixa e segura o espelho, colado. Vão para as
 * pernas: 637 mm de altura no padrão e a largura toda entre os apoios (orientação ergonômica lida: 700 mm de largura e 450 de
 * profundidade nos joelhos). Divisão interna, folgas e ferragens são estimativas do Hestia. Medidas em mm.
 */

const acabamento = (id: string, nome: string, padrao: string): Parametro => opcao(id, nome, padrao, ACABAMENTOS_QUARTO);

const PENTEADEIRA: Familia = nova({
  id: 'fam_penteadeira',
  nome: 'Penteadeira com espelho',
  categoria: 'mobiliario',
  descricao: 'Penteadeira montada como na marcenaria: tampo, caixa baixa com 1 ou 2 gavetas completas em corrediça telescópica, pés de madeira ou laterais até o piso e painel atrás que segura o espelho retangular ou redondo. Iluminação opcional por lâmpadas em volta do espelho ou fita de LED, só a forma, sem ponto elétrico. O painel deve ser parafusado na parede.',
  parametros: [
    comprimento('L', 'Largura', 1100, 800, 1400),
    comprimento('A', 'Altura total, com o espelho', 1450, 1300, 1900),
    comprimento('P', 'Profundidade', 450, 420, 600),
    comprimento('hT', 'Altura do tampo', 770, 760, 800),
    inteiro('gavetas', 'Número de gavetas', 2, 1, 2),
    enumerado('apoio', 'Apoio', 'pes', [['pes', 'Pés de madeira'], ['laterais', 'Laterais até o piso']]),
    enumerado('espelho', 'Espelho', 'redondo', [['redondo', 'Redondo'], ['retangular', 'Retangular']]),
    comprimento('wQ', 'Largura do quadro do espelho retangular', 700, 500, 1400),
    enumerado('luz', 'Iluminação (no redondo, sempre fita)', 'nenhuma', [['nenhuma', 'Sem luz'], ['lampadas', 'Lâmpadas em volta'], ['fita', 'Fita de LED']]),
    chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18']),
    chapa('tampoChapa', 'Chapa do tampo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']),
    chapa('gavetaChapa', 'Chapa da caixa das gavetas', 'mdf15', ['mdf15', 'mdf18']),
    acabamento(ACAB_CORPO, 'Acabamento do corpo e do painel', 'comp_branco'),
    acabamento(ACAB_PORTA, 'Acabamento das frentes', 'comp_branco'),
    acabamento(ACAB_TAMPO_PENT, 'Acabamento do tampo', MADEIRA),
    acabamento(ACAB_DISCO, 'Acabamento da moldura do espelho', MADEIRA),
    opcao(MAD, 'Acabamento dos pés', MADEIRA, OPCOES_ESTRUTURA),
    parametroAcabPuxador(),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('espT', 'Espessura do tampo', 'tampoChapa.esp'),
    derivado('espG', 'Espessura da caixa das gavetas', 'gavetaChapa.esp'),
    derivado('hCx', 'Altura da caixa das gavetas', '115'),
    derivado('zTp', 'Face de baixo do tampo', 'hT - espT'),
    derivado('zCx', 'Altura livre para as pernas', 'zTp - hCx'),
    derivado('zL', 'Base das laterais', `${NOS_PES} ? zCx : 0`),
    derivado('yF', 'Face das frentes de gaveta', '24'),
    derivado('yP', 'Frente do painel de trás', 'P - esp'),
    derivado('yTr', 'Frente da travessa de trás', 'yP - esp'),
    derivado('wG', 'Largura de cada vão de gaveta', '(L - (gavetas + 1) * esp) / gavetas'),
    derivado('cG', 'Comprimento da caixa da gaveta', 'floor((yTr - yF - 18 - 8) / 50) * 50'),
    derivado('hG', 'Altura da caixa da gaveta', 'hCx - esp - 18'),
    derivado('lG', 'Largura interna da gaveta', 'wG - 26 - 2 * espG'),
    derivado('wE', 'Largura do painel do espelho', `${REDONDO} ? 240 : min(wQ, L)`),
    derivado('xE', 'Início do painel do espelho', '(L - wE) / 2'),
    derivado('zE', 'Base do espelho', 'hT + 60'),
    derivado('hE', 'Altura do espelho com a moldura', 'A - zE'),
    derivado('dE', 'Diâmetro do espelho redondo com a moldura', 'min(hE, L - 100)'),
    derivado('wS', 'Largura do espelho em planta', `${REDONDO} ? dE : wE`),
    derivado('bE', 'Largura da moldura', `${LAMPADAS} ? 95 : (${FITA_LED} ? 60 : 45)`),
    derivado('pCx', 'Profundidade da caixa de luz', `${LUZ} ? 40 : 0`),
    derivado('nV', 'Lâmpadas de cada lado', 'clamp(round((hE - 95) / 190), 2, 6) + 1'),
    derivado('nH', 'Lâmpadas entre os cantos de cima', 'max(1, round((wE - 95) / 190) - 1)'),
  ],
  pecas: [...pecasDe([...partesDaPenteadeira, ...partesDoEspelho]), ...pecasDoEspelho],
  corpos: [...corposDe([...partesDaPenteadeira, ...partesDoEspelho]), ...corposDoEspelho, ...puxadores],
  ferragens: [
    { id: 'corredica', nome: 'Corrediça telescópica do comprimento da gaveta (300 a 500 mm)', quantidade: 'gavetas' },
    { id: 'pux_botao_30', nome: 'Puxador botão 30 mm', quantidade: '2' },
    { id: 'minifix', nome: 'Parafuso minifix (base, divisão, travessa e tampo)', quantidade: '12 + 2 * (gavetas - 1)' },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16' },
    { id: 'pe', nome: 'Sapata regulável', quantidade: '4' },
  ],
  tipos: [
    { id: 'simples', nome: 'Simples, 1 gaveta e espelho retangular (900 × 450)', valores: { L: 900, A: 1500, gavetas: 1, espelho: 'retangular', wQ: 600 } },
    { id: 'redondo', nome: 'Espelho redondo, 2 gavetas (1100 × 450)', valores: { L: 1100, A: 1450, gavetas: 2, espelho: 'redondo' } },
    { id: 'camarim', nome: 'Camarim com lâmpadas, 2 gavetas (1100 × 450)', valores: {
      L: 1100, A: 1700, gavetas: 2, apoio: 'laterais', espelho: 'retangular', wQ: 1000, luz: 'lampadas', [ACAB_TAMPO_PENT]: 'comp_branco', [ACAB_DISCO]: 'comp_branco',
    } },
    { id: 'camarim_led', nome: 'Camarim com fita de LED, 2 gavetas (1200 × 500)', valores: {
      L: 1200, A: 1650, P: 500, gavetas: 2, apoio: 'laterais', espelho: 'retangular', wQ: 800, luz: 'fita', [ACAB_CORPO]: 'comp_freijo', [ACAB_TAMPO_PENT]: 'comp_freijo', [ACAB_DISCO]: 'comp_freijo', [ACAB_PORTA]: 'comp_offwhite',
    } },
  ],
  tipoPadrao: 'redondo',
});

export const FAMILIA_PENTEADEIRA: Familia = comCorposNo3d({
  ...PENTEADEIRA,
  simbolos: [simboloPlantaMovel([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], [
    linha('0', 'yP', 'L', 'yP'),
    { tipo: 'mascara', pontos: [['L / 2 - wS / 2', 'yP - 34'], ['L / 2 + wS / 2', 'yP - 34'], ['L / 2 + wS / 2', 'yP'], ['L / 2 - wS / 2', 'yP']], borda: true },
    linha('0', 'yF', 'L', 'yF', true),
  ])],
});

/** Penteadeira com espelho. */
export const PENTEADEIRAS: Familia[] = [FAMILIA_PENTEADEIRA];
