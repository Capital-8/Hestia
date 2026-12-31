import type { Familia } from '../tipos.ts';
import { corposBoxCorrer, simboloBoxCorrer } from './boxCorpos.ts';
import { bloco, comprimento, derivado, material, nova, placaX, placaY } from './novosApoio.ts';

/*
 * Box de vidro de canto para a área de banho: painel fixo lateral, meio fundo fixo e porta de correr que passa por dentro dele.
 * As paredes ficam em y = 0 e x = L; os vidros, em x = 0 e y = P. Vidro temperado de 8 mm, perfis U de alumínio, trilho com
 * roldanas aparentes e puxador passante (corpos em `boxCorpos.ts`). Medidas em mm; valor típico de mercado (conferir).
 */

const FUNDO = 8;

export const FAMILIA_BOX_VIDRO: Familia = {
  ...nova({
    id: 'fam_box_vidro',
    nome: 'Box de vidro de canto com porta de correr',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao:
      'Box de vidro de canto com painel lateral fixo, metade do fundo fixa e porta de correr com roldanas aparentes, presa num trilho de 25 mm. Vidro de 8 mm; a porta cobre a metade do vão mais 30 mm para fechar o box. As paredes ficam em y = 0 e à direita. Largura e profundidade são parâmetros do box.',
    parametros: [
      comprimento('L', 'Largura', 900, 700, 1200, 10),
      comprimento('P', 'Profundidade', 900, 700, 1200, 10),
      comprimento('A', 'Altura do vidro', 1950, 1800, 2100, 10),
      derivado('wPorta', 'Largura da porta de correr', 'L / 2 + 30'),
      material('matVidro', 'Vidro', 'comp_vidro_incolor'),
      material('matPerfil', 'Perfis e puxador', 'comp_aluminio'),
    ],
    pecas: [
      placaY('fixoFundo', 'Painel fixo de fundo', 'painel', FUNDO, `P - ${FUNDO}`, '0', `L / 2 + 30 - ${FUNDO}`, 'A', FUNDO, 'matVidro'),
      placaX('fixoLateral', 'Painel fixo lateral', 'painel', '0', '0', '0', 'P', 'A', FUNDO, 'matVidro'),
      placaY('portaCorrer', 'Porta de correr', 'porta', 'L - wPorta', 'P - 38', '12', 'wPorta', 'A - 26', FUNDO, 'matVidro'),
      bloco('trilhoSup', 'Perfil superior do trilho', FUNDO, 'P - 42', 'A - 14', `L - ${FUNDO}`, '12', '14', 'matPerfil'),
      bloco('trilhoInf', 'Perfil inferior do trilho', FUNDO, 'P - 42', '0', `L - ${FUNDO}`, '12', '12', 'matPerfil'),
      bloco('puxador', 'Puxador da porta', 'L - 73', 'P - 68', 'A * 0.5 - 130', '16', '30', '260', 'matPerfil'),
    ],
    ferragens: [
      { id: 'roldana_box', nome: 'Roldanas da porta', quantidade: '4' },
      { id: 'vedacao_box', nome: 'Perfil de vedação', quantidade: 'ceil(2 * A / 1000)' },
    ],
    tipos: [
      { id: 'padrao', nome: 'Box de canto 900 × 900 (1,95 m)', valores: { L: 900, P: 900, A: 1950 } },
      { id: 'compacto', nome: 'Box de canto 800 × 800 (1,95 m)', valores: { L: 800, P: 800, A: 1950 } },
      { id: 'grande', nome: 'Box de canto 1200 × 1200 (2,10 m)', valores: { L: 1200, P: 1200, A: 2100 } },
    ],
    tipoPadrao: 'padrao',
  }),
  corpos: corposBoxCorrer(),
  corposSubstituemPecas3d: true,
  simbolos: [simboloBoxCorrer()],
  ifc: { classe: 'IFCFURNITURE' },
};

/** Box de vidro da área de banho (registrado na biblioteca base). */
export const BOX_BANHO: Familia[] = [FAMILIA_BOX_VIDRO];

