import type { Familia } from '../tipos.ts';
import { bloco, chapaZ, comprimento, contornoElipse, contornoOval, derivado, material, nova, placaX, placaY } from './novosApoio.ts';
import { MAT } from './decoracaoMateriais.ts';

/* Famílias de decoração de banheiro: toalhas, tapete, kit de bancada e cesto (ficha W77b). */

export const FAMILIA_TOALHA_DOBRADA: Familia = nova({
  id: 'fam_toalha_dobrada',
  nome: 'Toalha dobrada',
  categoria: 'mobiliario',
  descricao: 'Toalha dobrada em três camadas sobre a bancada, com fita de acabamento no topo; três tamanhos de catálogo.',
  parametros: [
    comprimento('L', 'Largura', 320, 240, 450),
    comprimento('A', 'Altura da pilha', 90, 50, 140),
    comprimento('P', 'Profundidade', 220, 160, 320),
    material('materialToalha', 'Material da toalha', MAT.tecido),
    derivado('hCam', 'Altura de cada dobra', '(A - 3) / 3'),
  ],
  pecas: [
    chapaZ('camada1', 'Camada inferior', 'generica', '0', '0', '0', 'L', 'P', 'hCam', 'materialToalha'),
    chapaZ('camada2', 'Camada média', 'generica', '10', '10', 'hCam', 'L - 20', 'P - 20', 'hCam', 'materialToalha'),
    chapaZ('camada3', 'Camada superior', 'generica', '20', '20', '2 * hCam', 'L - 40', 'P - 40', 'hCam', 'materialToalha'),
    chapaZ('fita', 'Fita de acabamento', 'generica', 'L / 2 - 40', '10', '3 * hCam', '80', 'P - 20', 'A - 3 * hCam', MAT.areia),
  ],
  conectores: [],
  tipos: [
    { id: 'toalhaRosto', nome: 'Toalha de rosto', valores: { L: 300, P: 200, A: 60 } },
    { id: 'toalhaBanho', nome: 'Toalha de banho', valores: { L: 450, P: 300, A: 90 } },
    { id: 'toalhaDupla', nome: 'Toalha dupla', valores: { L: 380, P: 260, A: 120 } },
  ],
  tipoPadrao: 'toalhaBanho',
});

/** Toalha pendurada em barra de parede, com panos nas duas faces da barra. */
export const FAMILIA_TOALHA_PENDURADA: Familia = nova({
  id: 'fam_toalha_pendurada',
  nome: 'Toalha pendurada',
  categoria: 'mobiliario',
  hospedagem: 'parede',
  descricao: 'Toalha pendurada em barra de parede com dois suportes; os panos caem nas duas faces da barra, em três tamanhos.',
  parametros: [
    comprimento('L', 'Comprimento da barra', 600, 400, 900),
    comprimento('A', 'Altura total', 700, 500, 900),
    comprimento('P', 'Profundidade', 90, 90, 140),
    material('materialToalha', 'Material da toalha', MAT.tecido),
  ],
  pecas: [
    bloco('suporteE', 'Suporte esquerdo', '0', '0', 'A - 21', '40', 'P - 55', '20', MAT.metal),
    bloco('suporteD', 'Suporte direito', 'L - 40', '0', 'A - 21', '40', 'P - 55', '20', MAT.metal),
    placaX('barra', 'Barra', 'generica', '0', 'P - 55', 'A - 22', '22', '22', 'L', MAT.metal, { contorno: contornoElipse('22', '22', 12) }),
    placaY('panoFrente', 'Pano frontal', 'generica', '40', 'P - 33', '0', 'L - 80', 'A - 11', '33', 'materialToalha'),
    placaY('panoFundo', 'Pano de fundo', 'generica', '40', 'P - 77', '40', 'L - 80', 'A - 51', '22', 'materialToalha'),
  ],
  conectores: [],
  tipos: [
    { id: 'toalhaRostoPar', nome: 'Toalha de rosto 400', valores: { L: 400, P: 90, A: 500 } },
    { id: 'toalhaBanhoPar', nome: 'Toalha de banho 600', valores: { L: 600, P: 90, A: 700 } },
    { id: 'toalhaGrandePar', nome: 'Toalha grande 800', valores: { L: 800, P: 110, A: 900 } },
  ],
  tipoPadrao: 'toalhaBanhoPar',
});

/** Tapete de banheiro de tecido, com pontas arredondadas. */
export const FAMILIA_TAPETE_BANHEIRO: Familia = nova({
  id: 'fam_tapete_banheiro',
  nome: 'Tapete de banheiro',
  categoria: 'mobiliario',
  descricao: 'Tapete de banheiro de tecido com pontas arredondadas (contorno oval), apoiado no piso; três tamanhos de catálogo.',
  parametros: [
    comprimento('L', 'Comprimento', 600, 500, 1000),
    comprimento('A', 'Espessura', 18, 10, 30, 1),
    comprimento('P', 'Largura', 400, 350, 500),
    material('materialTapete', 'Material do tapete', MAT.tecido),
  ],
  pecas: [
    chapaZ('tapete', 'Tapete', 'generica', '0', '0', '0', 'L', 'P', 'A', 'materialTapete', { contorno: contornoOval('L', 'P') }),
  ],
  conectores: [],
  tipos: [
    { id: 'tapete600', nome: 'Tapete 600 × 400', valores: { L: 600, P: 400, A: 18 } },
    { id: 'tapete800', nome: 'Tapete 800 × 500', valores: { L: 800, P: 500, A: 22 } },
    { id: 'tapete500', nome: 'Tapete 500 × 350', valores: { L: 500, P: 350, A: 14 } },
  ],
  tipoPadrao: 'tapete600',
});

// ───────────────────────── banheiro ─────────────────────────

/** Kit de bancada de banheiro: bandeja, saboneteira com sabonete, porta-escovas com duas escovas e frasco com válvula. */
export const FAMILIA_KIT_BANHEIRO: Familia = nova({
  id: 'fam_kit_banheiro',
  nome: 'Kit de bancada de banheiro',
  categoria: 'mobiliario',
  descricao: 'Kit de bancada de banheiro em bandeja oval: saboneteira com sabonete, porta-escovas com duas escovas e frasco com válvula.',
  parametros: [
    comprimento('L', 'Largura', 340, 260, 420),
    comprimento('A', 'Altura das escovas', 200, 180, 260),
    comprimento('P', 'Profundidade', 160, 120, 200),
    material('materialKit', 'Material das peças', MAT.metal),
  ],
  pecas: [
    chapaZ('bandeja', 'Bandeja', 'base', '0', '0', '0', 'L', 'P', '15', 'materialKit', { contorno: contornoOval('L', 'P') }),
    chapaZ('saboneteira', 'Saboneteira', 'generica', 'L * 0.06', '(P - 90) / 2', '15', 'L * 0.32', '90', '25', 'materialKit'),
    chapaZ('sabonete', 'Sabonete', 'generica', 'L * 0.06 + 10', '(P - 70) / 2', '40', 'L * 0.32 - 20', '70', '20', MAT.areia),
    chapaZ('portaEscovas', 'Porta-escovas', 'generica', 'L * 0.42', '(P - L * 0.24) / 2', '15', 'L * 0.24', 'L * 0.24', '85', 'materialKit', {
      contorno: contornoElipse('L * 0.24', 'L * 0.24', 16),
    }),
    bloco('escova1', 'Escova 1', 'L * 0.42 + L * 0.06', '(P - 12) / 2', '100', '12', '12', 'A - 100', MAT.petroleo),
    bloco('escova2', 'Escova 2', 'L * 0.42 + L * 0.156', '(P - 12) / 2', '100', '12', '12', 'A - 118', MAT.areia),
    chapaZ('frasco', 'Frasco', 'generica', 'L * 0.8', '(P - L * 0.18) / 2', '15', 'L * 0.18', 'L * 0.18', '85', MAT.porcelanato, {
      contorno: contornoElipse('L * 0.18', 'L * 0.18', 16),
    }),
    chapaZ('gargalo', 'Gargalo', 'generica', 'L * 0.8 + L * 0.09 - 10', '(P - 20) / 2', '100', '20', '20', '20', MAT.porcelanato, { contorno: contornoElipse('20', '20', 12) }),
    bloco('valvula', 'Válvula', 'L * 0.8 + L * 0.09 - 25', '(P - 16) / 2', '120', '50', '16', '16', 'materialKit'),
  ],
  conectores: [],
  tipos: [
    { id: 'kitCompleto', nome: 'Kit completo 340', valores: { L: 340, P: 160, A: 200 } },
    { id: 'kitCompacto', nome: 'Kit compacto 260', valores: { L: 260, P: 120, A: 180 } },
    { id: 'kitLargo', nome: 'Kit largo 420', valores: { L: 420, P: 200, A: 220 } },
  ],
  tipoPadrao: 'kitCompleto',
});

/** Cesto de ripas horizontais (três faixas por face) para cozinha, banheiro ou lavanderia. */
export const FAMILIA_CESTO: Familia = nova({
  id: 'fam_cesto',
  nome: 'Cesto de ripas',
  categoria: 'mobiliario',
  descricao: 'Cesto de ripas horizontais em três faixas por face, com fundo fechado; serve na bancada, no piso do banheiro ou na lavanderia.',
  parametros: [
    comprimento('L', 'Largura', 400, 250, 500),
    comprimento('A', 'Altura', 300, 160, 400),
    comprimento('P', 'Profundidade', 300, 180, 400),
    material('materialCesto', 'Material do cesto', MAT.madeiraMedia),
  ],
  pecas: [
    chapaZ('fundo', 'Fundo', 'base', '0', '0', '0', 'L', 'P', '15', 'materialCesto'),
    chapaZ('frente1', 'Frente: faixa 1', 'painel', '0', '0', '15', 'L', '18', '(A - 35) / 3', 'materialCesto'),
    chapaZ('frente2', 'Frente: faixa 2', 'painel', '0', '0', '15 + (A - 35) / 3 + 10', 'L', '18', '(A - 35) / 3', 'materialCesto'),
    chapaZ('frente3', 'Frente: faixa 3', 'painel', '0', '0', '15 + 2 * ((A - 35) / 3 + 10)', 'L', '18', '(A - 35) / 3', 'materialCesto'),
    chapaZ('fundo1', 'Fundo: faixa 1', 'painel', '0', 'P - 18', '15', 'L', '18', '(A - 35) / 3', 'materialCesto'),
    chapaZ('fundo2', 'Fundo: faixa 2', 'painel', '0', 'P - 18', '15 + (A - 35) / 3 + 10', 'L', '18', '(A - 35) / 3', 'materialCesto'),
    chapaZ('fundo3', 'Fundo: faixa 3', 'painel', '0', 'P - 18', '15 + 2 * ((A - 35) / 3 + 10)', 'L', '18', '(A - 35) / 3', 'materialCesto'),
    placaX('ladoE1', 'Lado esquerdo: faixa 1', 'lateral', '0', '18', '15', 'P - 36', '(A - 35) / 3', '18', 'materialCesto'),
    placaX('ladoE2', 'Lado esquerdo: faixa 2', 'lateral', '0', '18', '15 + (A - 35) / 3 + 10', 'P - 36', '(A - 35) / 3', '18', 'materialCesto'),
    placaX('ladoE3', 'Lado esquerdo: faixa 3', 'lateral', '0', '18', '15 + 2 * ((A - 35) / 3 + 10)', 'P - 36', '(A - 35) / 3', '18', 'materialCesto'),
    placaX('ladoD1', 'Lado direito: faixa 1', 'lateral', 'L - 18', '18', '15', 'P - 36', '(A - 35) / 3', '18', 'materialCesto'),
    placaX('ladoD2', 'Lado direito: faixa 2', 'lateral', 'L - 18', '18', '15 + (A - 35) / 3 + 10', 'P - 36', '(A - 35) / 3', '18', 'materialCesto'),
    placaX('ladoD3', 'Lado direito: faixa 3', 'lateral', 'L - 18', '18', '15 + 2 * ((A - 35) / 3 + 10)', 'P - 36', '(A - 35) / 3', '18', 'materialCesto'),
  ],
  conectores: [],
  tipos: [
    { id: 'cestoM', nome: 'Cesto 400 × 300', valores: { L: 400, P: 300, A: 300 } },
    { id: 'cestoG', nome: 'Cesto 500 × 400', valores: { L: 500, P: 400, A: 400 } },
    { id: 'cestoBanho', nome: 'Cesto de banheiro 250 × 180', valores: { L: 250, P: 180, A: 160 } },
  ],
  tipoPadrao: 'cestoM',
});
