import type { Familia } from '../tipos.ts';
import { bloco, comprimento, derivado, nova, placaX } from './novosApoio.ts';
import { FAMILIA_POLTRONA, FAMILIA_SOFA, FAMILIA_SOFA_L } from './sofas.ts';

export { FAMILIA_POLTRONA, FAMILIA_SOFA, FAMILIA_SOFA_L };

/*
 * Camas da Biblioteca (solteiro a king) e beliche, e a lista que junta com os estofados de `sofas.ts`. Medidas em mm.
 */

const E = 'comp_tecido_linho';

const CAMA_MESMO = 'comp_carvalho';

export const FAMILIA_CAMA: Familia = nova({
  id: 'fam_cama',
  nome: 'Cama',
  categoria: 'mobiliario',
  descricao: 'Cama de solteiro, casal, queen ou king: cabeceira em painel, base de madeira sobre pés e colchão (bloco reto). A profundidade inclui 60 mm de cabeceira.',
  parametros: [
    comprimento('L', 'Largura', 1380, 880, 2000),
    comprimento('A', 'Altura da cabeceira', 1000, 700, 1300),
    comprimento('P', 'Comprimento', 1940, 1900, 2150),
    comprimento('hp', 'Altura dos pés', 120, 60, 200),
    comprimento('hBase', 'Altura da base', 180, 100, 300),
    comprimento('hColchao', 'Altura do colchão', 250, 150, 350),
  ],
  pecas: [
    bloco('pe1', 'Pé frontal esquerdo', '0', '0', '0', '60', '60', 'hp', CAMA_MESMO),
    bloco('pe2', 'Pé frontal direito', 'L - 60', '0', '0', '60', '60', 'hp', CAMA_MESMO),
    bloco('base', 'Base de madeira', '0', '0', 'hp', 'L', 'P - 60', 'hBase', CAMA_MESMO),
    bloco('colchao', 'Colchão', '0', '0', 'hp + hBase', 'L', 'P - 60', 'hColchao', E),
    { id: 'cabeceira', nome: 'Cabeceira', papel: 'painel', eixo: 'y', origem: ['0', 'P - 60', '0'], tamanho: ['L', 'A'], espessura: '60', material: 'mat_porta', veio: 'livre' },
  ],
  ferragens: [{ id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' }, { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '12' }],
  tipos: [
    { id: 'solteiro', nome: 'Solteiro (880 × 1940)', valores: { L: 880, P: 1940 } },
    { id: 'casal', nome: 'Casal (1380 × 1940)', valores: { L: 1380, P: 1940 } },
    { id: 'queen', nome: 'Queen (1580 × 2040)', valores: { L: 1580, P: 2040 } },
    { id: 'king', nome: 'King (1930 × 2090)', valores: { L: 1930, P: 2090 } },
  ],
  tipoPadrao: 'casal',
});

export const FAMILIA_BELICHE: Familia = nova({
  id: 'fam_beliche',
  nome: 'Beliche',
  categoria: 'mobiliario',
  descricao: 'Beliche de dois colchões com 4 montantes, estrados e grade de proteção na cama de cima. Não inclui escada (use um bloco importado ou a escada da Biblioteca de estruturas).',
  parametros: [
    comprimento('L', 'Largura', 1000, 800, 1100),
    comprimento('A', 'Altura total', 1650, 1500, 1900),
    comprimento('P', 'Comprimento', 2000, 1900, 2150),
    derivado('zCima', 'Altura do estrado de cima', 'A - 500'),
  ],
  pecas: [
    bloco('m1', 'Montante frontal esquerdo', '0', '0', '0', '60', '60', 'A', CAMA_MESMO),
    bloco('m2', 'Montante frontal direito', 'L - 60', '0', '0', '60', '60', 'A', CAMA_MESMO),
    bloco('m3', 'Montante traseiro esquerdo', '0', 'P - 60', '0', '60', '60', 'A', CAMA_MESMO),
    bloco('m4', 'Montante traseiro direito', 'L - 60', 'P - 60', '0', '60', '60', 'A', CAMA_MESMO),
    bloco('estradoBaixo', 'Estrado de baixo', '60', '0', '250', 'L - 120', 'P', '30', CAMA_MESMO),
    bloco('colchaoBaixo', 'Colchão de baixo', '60', '0', '280', 'L - 120', 'P', '200', E),
    bloco('estradoCima', 'Estrado de cima', '60', '0', 'zCima', 'L - 120', 'P', '30', CAMA_MESMO),
    bloco('colchaoCima', 'Colchão de cima', '60', '0', 'zCima + 30', 'L - 120', 'P', '200', E),
    placaX('grade', 'Grade de proteção', 'lateral', 'L - 60', '60', 'zCima + 30', 'P - 120', '240', '18', CAMA_MESMO),
  ],
  ferragens: [{ id: 'minifix', nome: 'Parafuso minifix', quantidade: '16' }, { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '24' }],
  tipos: [
    { id: 'beliche_solteiro', nome: 'Beliche solteiro (1000 × 2000)', valores: { L: 1000, P: 2000, A: 1650 } },
    { id: 'beliche_alto', nome: 'Beliche alto (1000 × 2000 × 1800)', valores: { L: 1000, P: 2000, A: 1800 } },
  ],
  tipoPadrao: 'beliche_solteiro',
});

export const SOFAS_CAMAS: Familia[] = [FAMILIA_SOFA, FAMILIA_SOFA_L, FAMILIA_POLTRONA, FAMILIA_CAMA, FAMILIA_BELICHE];
