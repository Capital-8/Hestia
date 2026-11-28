import type { Familia } from '../tipos.ts';
import { bloco, chapaZ, comprimento, contornoElipse, inteiro, material, nova, placaX } from './novosApoio.ts';
import { MAT } from './decoracaoMateriais.ts';
import { FAMILIA_TOALHA_DOBRADA, FAMILIA_TOALHA_PENDURADA, FAMILIA_TAPETE_BANHEIRO, FAMILIA_KIT_BANHEIRO, FAMILIA_CESTO } from './decoracaoBanho.ts';

/*
 * Grupo DECORAÇÃO da Biblioteca (ficha W77b): objetos de uso para cozinha e banheiro, AUTORAIS do Hestia (ADR 0049),
 * sem malha importada. Tudo é prisma de chapas planas (o editor não tem superfície curva: o redondo vira polígono de
 * 12 a 24 lados), medidas em mm e cada família com poucas centenas de triângulos. A categoria usada é `mobiliario`
 * (a mais próxima das existentes; "Decoração" não é categoria do contrato de família) e as peças de apoio nascem
 * sobre o piso/móvel (`hospedagem: nivel`) ou presas à parede (`hospedagem: parede`, toalha pendurada).
 *
 * Materiais: ids do catálogo padrão, incluindo os texturizados de `catalogoMateriaisExtras.ts` (madeiras, tecido,
 * cerâmica, metal escovado). `acabamentos.ts` mapeia esses ids para um acabamento visual equivalente no 3D.
 */

// ───────────────────────── utensílios de bancada ─────────────────────────

/** Tábua de corte apoiada na bancada, com cabo vazado pela lateral. */
export const FAMILIA_TABUA: Familia = nova({
  id: 'fam_tabua_cozinha',
  nome: 'Tábua de corte',
  categoria: 'mobiliario',
  descricao: 'Tábua de corte de madeira apoiada na bancada, com cabo saliente de 110 mm; três tamanhos de catálogo.',
  parametros: [
    comprimento('L', 'Comprimento', 450, 250, 600),
    comprimento('A', 'Espessura', 25, 15, 45, 5),
    comprimento('P', 'Profundidade', 300, 200, 450),
    material('materialTabua', 'Material da tábua', MAT.madeiraClara),
  ],
  pecas: [
    chapaZ('corpo', 'Corpo da tábua', 'generica', '0', '0', '0', 'L - 110', 'P', 'A', 'materialTabua'),
    chapaZ('cabo', 'Cabo', 'generica', 'L - 110', 'P / 4', '0', '110', 'P / 2', 'A', 'materialTabua'),
  ],
  conectores: [],
  tipos: [
    { id: 'tabuaM', nome: 'Tábua 450 × 300', valores: { L: 450, P: 300, A: 25 } },
    { id: 'tabuaG', nome: 'Tábua 600 × 400', valores: { L: 600, P: 400, A: 30 } },
    { id: 'tabuaP', nome: 'Tábua 350 × 250', valores: { L: 350, P: 250, A: 18 } },
  ],
  tipoPadrao: 'tabuaM',
});

/** Fruteira baixa com cinco frutas estilizadas (prismas de 12 lados). */
export const FAMILIA_FRUTEIRA: Familia = nova({
  id: 'fam_fruteira',
  nome: 'Fruteira com frutas',
  categoria: 'mobiliario',
  descricao: 'Fruteira de cerâmica com pé e cuba rasa, e cinco frutas estilizadas em prismas de 12 lados apoiadas na cuba.',
  parametros: [
    comprimento('L', 'Diâmetro da fruteira', 400, 300, 500),
    comprimento('A', 'Altura total', 160, 140, 220),
    comprimento('P', 'Profundidade', 400, 300, 500),
    material('materialFruteira', 'Material da fruteira', MAT.ceramica),
  ],
  pecas: [
    chapaZ('pe', 'Pé da fruteira', 'base', '(L - min(L, P) * 0.4) / 2', '(P - min(L, P) * 0.4) / 2', '0', 'min(L, P) * 0.4', 'min(L, P) * 0.4', '15', 'materialFruteira', {
      contorno: contornoElipse('min(L, P) * 0.4', 'min(L, P) * 0.4', 12),
    }),
    chapaZ('cuba', 'Cuba', 'tampo', '0', '0', '15', 'L', 'P', 'A - 105', 'materialFruteira', {
      contorno: contornoElipse('L', 'P', 16),
    }),
    chapaZ('fruta1', 'Fruta central', 'generica', 'L / 2 - 40', 'P / 2 - 40', 'A - 90', '80', '80', '85', MAT.terracota, {
      contorno: contornoElipse('80', '80', 12),
    }),
    chapaZ('fruta2', 'Fruta esquerda', 'generica', 'L / 2 - 140', 'P / 2 - 40', 'A - 90', '80', '80', '75', MAT.areia, {
      contorno: contornoElipse('80', '80', 12),
    }),
    chapaZ('fruta3', 'Fruta direita', 'generica', 'L / 2 + 60', 'P / 2 - 40', 'A - 90', '80', '80', '90', MAT.terracota, {
      contorno: contornoElipse('80', '80', 12),
    }),
    chapaZ('fruta4', 'Fruta frontal', 'generica', 'L / 2 - 40', 'P / 2 - 140', 'A - 90', '80', '80', '70', MAT.madeiraClara, {
      contorno: contornoElipse('80', '80', 12),
    }),
    chapaZ('fruta5', 'Fruta traseira', 'generica', 'L / 2 - 40', 'P / 2 + 60', 'A - 90', '80', '80', '80', MAT.areia, {
      contorno: contornoElipse('80', '80', 12),
    }),
    bloco('talof1', 'Talo central', 'L / 2 - 5', 'P / 2 - 5', 'A - 5', '10', '10', '5', MAT.petroleo),
    bloco('talof2', 'Talo esquerdo', 'L / 2 - 135', 'P / 2 - 5', 'A - 15', '10', '10', '15', MAT.petroleo),
  ],
  conectores: [],
  tipos: [
    { id: 'fruteira400', nome: 'Fruteira 400', valores: { L: 400, P: 400, A: 160 } },
    { id: 'fruteira350', nome: 'Fruteira 350', valores: { L: 350, P: 350, A: 150 } },
    { id: 'fruteira450', nome: 'Fruteira 450', valores: { L: 450, P: 450, A: 170 } },
  ],
  tipoPadrao: 'fruteira400',
});

/** Porta-temperos de bancada com duas prateleiras e seis potes com tampa. */
export const FAMILIA_PORTA_TEMPEROS: Familia = nova({
  id: 'fam_porta_temperos',
  nome: 'Porta-temperos',
  categoria: 'mobiliario',
  descricao: 'Porta-temperos de bancada com base, duas laterais, duas prateleiras e seis potes de cerâmica com tampa de madeira.',
  parametros: [
    comprimento('L', 'Largura', 300, 240, 420),
    comprimento('A', 'Altura', 340, 260, 420),
    comprimento('P', 'Profundidade', 120, 90, 160),
    material('materialEstrutura', 'Material da estrutura', MAT.madeiraClara),
  ],
  pecas: [
    chapaZ('base', 'Base', 'base', '0', '0', '0', 'L', 'P', '15', 'materialEstrutura'),
    placaX('lateralE', 'Lateral esquerda', 'lateral', '0', '0', '15', 'P', 'A - 15', '15', 'materialEstrutura'),
    placaX('lateralD', 'Lateral direita', 'lateral', 'L - 15', '0', '15', 'P', 'A - 15', '15', 'materialEstrutura'),
    chapaZ('prateleira1', 'Prateleira inferior', 'prateleira', '15', '10', 'A - 220', 'L - 30', 'P - 20', '12', 'materialEstrutura'),
    chapaZ('prateleira2', 'Prateleira superior', 'prateleira', '15', '10', 'A - 110', 'L - 30', 'P - 20', '12', 'materialEstrutura'),
    chapaZ('pote1', 'Pote 1', 'generica', '30', 'P / 2 - 27', 'A - 208', '54', '54', '90', MAT.porcelanato, { contorno: contornoElipse('54', '54', 12) }),
    chapaZ('pote2', 'Pote 2', 'generica', 'L / 2 - 27', 'P / 2 - 27', 'A - 208', '54', '54', '90', MAT.porcelanato, { contorno: contornoElipse('54', '54', 12) }),
    chapaZ('pote3', 'Pote 3', 'generica', 'L - 84', 'P / 2 - 27', 'A - 208', '54', '54', '90', MAT.porcelanato, { contorno: contornoElipse('54', '54', 12) }),
    chapaZ('pote4', 'Pote 4', 'generica', '30', 'P / 2 - 27', 'A - 98', '54', '54', '90', MAT.porcelanato, { contorno: contornoElipse('54', '54', 12) }),
    chapaZ('pote5', 'Pote 5', 'generica', 'L / 2 - 27', 'P / 2 - 27', 'A - 98', '54', '54', '90', MAT.porcelanato, { contorno: contornoElipse('54', '54', 12) }),
    chapaZ('pote6', 'Pote 6', 'generica', 'L - 84', 'P / 2 - 27', 'A - 98', '54', '54', '90', MAT.porcelanato, { contorno: contornoElipse('54', '54', 12) }),
    bloco('tampa1', 'Tampa 1', '37', 'P / 2 - 20', 'A - 118', '40', '40', '8', 'materialEstrutura'),
    bloco('tampa2', 'Tampa 2', 'L / 2 - 20', 'P / 2 - 20', 'A - 118', '40', '40', '8', 'materialEstrutura'),
    bloco('tampa3', 'Tampa 3', 'L - 77', 'P / 2 - 20', 'A - 118', '40', '40', '8', 'materialEstrutura'),
    bloco('tampa4', 'Tampa 4', '37', 'P / 2 - 20', 'A - 8', '40', '40', '8', 'materialEstrutura'),
    bloco('tampa5', 'Tampa 5', 'L / 2 - 20', 'P / 2 - 20', 'A - 8', '40', '40', '8', 'materialEstrutura'),
    bloco('tampa6', 'Tampa 6', 'L - 77', 'P / 2 - 20', 'A - 8', '40', '40', '8', 'materialEstrutura'),
  ],
  conectores: [],
  tipos: [
    { id: 'temperos3', nome: 'Porta-temperos 300', valores: { L: 300, A: 340, P: 120 } },
    { id: 'temperos4', nome: 'Porta-temperos 400', valores: { L: 400, A: 380, P: 140 } },
    { id: 'temperos2', nome: 'Porta-temperos 240', valores: { L: 240, A: 300, P: 100 } },
  ],
  tipoPadrao: 'temperos3',
});

/** Chaleira de metal escovado (corpo octogonal, bico escalonado e alça de arco). */
export const FAMILIA_CHALEIRA: Familia = nova({
  id: 'fam_chaleira',
  nome: 'Chaleira',
  categoria: 'mobiliario',
  descricao: 'Chaleira de bancada com corpo poligonal, tampa, pino, bico escalonado e alça de arco; capacidade aparente de 1 a 1,7 litro.',
  parametros: [
    comprimento('L', 'Comprimento com bico', 260, 240, 300),
    comprimento('A', 'Altura com alça', 210, 200, 260),
    comprimento('P', 'Diâmetro do corpo', 170, 150, 190),
    material('materialChaleira', 'Material da chaleira', MAT.metal),
  ],
  pecas: [
    chapaZ('corpo', 'Corpo da chaleira', 'generica', 'L / 2 - P / 2', '0', '0', 'P', 'P', '130', 'materialChaleira', {
      contorno: contornoElipse('P', 'P', 24),
    }),
    chapaZ('tampa', 'Tampa', 'tampo', 'L / 2 - P * 0.375', '(P - P * 0.75) / 2', '130', 'P * 0.75', 'P * 0.75', '25', 'materialChaleira', {
      contorno: contornoElipse('P * 0.75', 'P * 0.75', 20),
    }),
    bloco('pino', 'Pino da tampa', 'L / 2 - 15', 'P / 2 - 15', '155', '30', '30', '20', 'materialChaleira'),
    bloco('alcaSup', 'Alça: travessa', '0', 'P / 2 - 10', 'A - 20', 'L / 2 + P / 2', '20', '20', 'materialChaleira'),
    bloco('alcaEsq', 'Alça: montante esquerdo', '0', 'P / 2 - 10', '155', '20', '20', 'A - 175', 'materialChaleira'),
    bloco('alcaDir', 'Alça: montante direito', 'L / 2 + P / 2 - 20', 'P / 2 - 10', '155', '20', '20', 'A - 175', 'materialChaleira'),
    bloco('bico1', 'Bico: primeiro trecho', 'L / 2 + P / 2', 'P / 2 - 20', '70', '40', '40', '40', 'materialChaleira'),
    bloco('bico2', 'Bico: segundo trecho', 'L / 2 + P / 2 + 5', 'P / 2 - 20', '110', 'L - (L / 2 + P / 2 + 5)', '40', '40', 'materialChaleira'),
  ],
  conectores: [],
  tipos: [
    { id: 'chaleira10', nome: 'Chaleira 1,0 L', valores: { L: 260, P: 170, A: 210 } },
    { id: 'chaleira17', nome: 'Chaleira 1,7 L', valores: { L: 300, P: 190, A: 230 } },
    { id: 'chaleiraCha', nome: 'Chaleira de chá 0,8 L', valores: { L: 240, P: 150, A: 200 } },
  ],
  tipoPadrao: 'chaleira10',
});

/** Cafeteira tipo prensa francesa: jarra de vidro, armação metálica e êmbolo. */
export const FAMILIA_CAFETEIRA: Familia = nova({
  id: 'fam_cafeteira',
  nome: 'Cafeteira prensa',
  categoria: 'mobiliario',
  descricao: 'Cafeteira de bancada tipo prensa francesa: jarra de vidro, armação metálica com barra superior e êmbolo com disco.',
  parametros: [
    comprimento('L', 'Largura', 170, 160, 220),
    comprimento('A', 'Altura', 280, 240, 340),
    comprimento('P', 'Profundidade', 170, 160, 220),
    material('materialCafeteira', 'Material da armação', MAT.metal),
  ],
  pecas: [
    chapaZ('jarra', 'Jarra de vidro', 'generica', '(L - min(L, P) * 0.7) / 2', '(P - min(L, P) * 0.7) / 2', '0', 'min(L, P) * 0.7', 'min(L, P) * 0.7', 'A - 120', MAT.vidro, {
      contorno: contornoElipse('min(L, P) * 0.7', 'min(L, P) * 0.7', 24),
    }),
    bloco('montanteE', 'Montante esquerdo', '0', 'P / 2 - 10', '0', '20', '20', 'A - 20', 'materialCafeteira'),
    bloco('montanteD', 'Montante direito', 'L - 20', 'P / 2 - 10', '0', '20', '20', 'A - 20', 'materialCafeteira'),
    bloco('barra', 'Barra superior', '0', '0', 'A - 20', 'L', 'P', '20', 'materialCafeteira'),
    chapaZ('disco', 'Disco do êmbolo', 'generica', 'L / 2 - 50', 'P / 2 - 50', 'A - 120', '100', '100', '12', 'materialCafeteira', {
      contorno: contornoElipse('100', '100', 16),
    }),
    bloco('haste', 'Haste do êmbolo', 'L / 2 - 6', 'P / 2 - 6', 'A - 108', '12', '12', '88', 'materialCafeteira'),
  ],
  conectores: [],
  tipos: [
    { id: 'prensa600', nome: 'Prensa 600 ml', valores: { L: 170, P: 170, A: 280 } },
    { id: 'prensa1000', nome: 'Prensa 1 L', valores: { L: 200, P: 200, A: 320 } },
    { id: 'prensa350', nome: 'Prensa 350 ml', valores: { L: 170, P: 170, A: 240 } },
  ],
  tipoPadrao: 'prensa600',
});

// ───────────────────────── louça empilhada ─────────────────────────

/** Pratos empilhados: cada prato é um prisma de 16 lados e a pilha sempre ocupa a altura pedida. */
export const FAMILIA_PRATOS: Familia = nova({
  id: 'fam_pratos_empilhados',
  nome: 'Pratos empilhados',
  categoria: 'mobiliario',
  descricao: 'Pilha de pratos de porcelana em prismas de 16 lados; a quantidade e a altura da pilha são parâmetros independentes.',
  parametros: [
    comprimento('L', 'Diâmetro', 280, 200, 360),
    comprimento('A', 'Altura da pilha', 108, 60, 160),
    comprimento('P', 'Profundidade', 280, 200, 360),
    material('materialPrato', 'Material dos pratos', MAT.porcelanato),
    inteiro('nPratos', 'Quantidade de pratos', 6, 1, 8),
  ],
  pecas: [
    chapaZ('prato', 'Prato', 'generica', '0', '0', '(i - 1) * (A / nPratos)', 'L', 'P', 'i == n ? A / nPratos : A / nPratos * 0.75', 'materialPrato', {
      contorno: contornoElipse('L', 'P', 16),
      repetir: 'nPratos',
    }),
  ],
  conectores: [],
  tipos: [
    { id: 'pratos6', nome: '6 pratos', valores: { L: 280, P: 280, A: 108, nPratos: 6 } },
    { id: 'pratos4', nome: '4 pratos', valores: { L: 240, P: 240, A: 80, nPratos: 4 } },
    { id: 'pratos8', nome: '8 pratos', valores: { L: 320, P: 320, A: 144, nPratos: 8 } },
  ],
  tipoPadrao: 'pratos6',
});

/** Copos em bandeja de madeira: prismas de vidro de 12 lados alinhados em X. */
export const FAMILIA_COPOS: Familia = nova({
  id: 'fam_copos',
  nome: 'Copos na bandeja',
  categoria: 'mobiliario',
  descricao: 'Conjunto de copos de vidro sobre bandeja de madeira; a quantidade de copos é parâmetro e eles se distribuem na largura.',
  parametros: [
    comprimento('L', 'Largura da bandeja', 240, 180, 300),
    comprimento('A', 'Altura dos copos', 110, 80, 160),
    comprimento('P', 'Profundidade da bandeja', 120, 90, 160),
    material('materialCopo', 'Material dos copos', MAT.vidro),
    inteiro('nCopos', 'Quantidade de copos', 3, 1, 5),
  ],
  pecas: [
    chapaZ('bandeja', 'Bandeja', 'tampo', '0', '0', '0', 'L', 'P', '12', MAT.madeiraClara),
    chapaZ('copo', 'Copo', 'generica', '(i - 1) * (L / nCopos) + (L / nCopos - min(P * 0.7, L / nCopos * 0.75)) / 2', '(P - min(P * 0.7, L / nCopos * 0.75)) / 2', '12', 'min(P * 0.7, L / nCopos * 0.75)', 'min(P * 0.7, L / nCopos * 0.75)', 'A - 12', 'materialCopo', {
      contorno: contornoElipse('min(P * 0.7, L / nCopos * 0.75)', 'min(P * 0.7, L / nCopos * 0.75)', 12),
      repetir: 'nCopos',
    }),
  ],
  conectores: [],
  tipos: [
    { id: 'copos3', nome: '3 copos', valores: { L: 240, P: 120, A: 110, nCopos: 3 } },
    { id: 'copos2', nome: '2 copos long drink', valores: { L: 220, P: 100, A: 150, nCopos: 2 } },
    { id: 'copos4', nome: '4 copos', valores: { L: 260, P: 120, A: 100, nCopos: 4 } },
  ],
  tipoPadrao: 'copos3',
});

// ───────────────────────── plantas e têxteis ─────────────────────────

/** Vaso pequeno com erva aromática (folhas estilizadas). */
export const FAMILIA_VASO_ERVA: Familia = nova({
  id: 'fam_vaso_erva',
  nome: 'Vaso com erva',
  categoria: 'mobiliario',
  descricao: 'Vaso pequeno de cerâmica com prato, terra e seis folhas estilizadas de erva aromática para bancada ou prateleira.',
  parametros: [
    comprimento('L', 'Largura', 140, 120, 180),
    comprimento('A', 'Altura total', 260, 200, 320),
    comprimento('P', 'Profundidade', 140, 120, 180),
    material('materialVaso', 'Material do vaso', MAT.ceramica),
  ],
  pecas: [
    chapaZ('prato', 'Prato do vaso', 'base', '0', '0', '0', 'L', 'P', '12', 'materialVaso', { contorno: contornoElipse('L', 'P', 16) }),
    chapaZ('vasoBaixo', 'Vaso: base', 'generica', 'L / 2 - 50', 'P / 2 - 50', '12', '100', '100', '58', 'materialVaso', { contorno: contornoElipse('100', '100', 16) }),
    chapaZ('vasoAlto', 'Vaso: boca', 'generica', 'L / 2 - 60', 'P / 2 - 60', '70', '120', '120', '40', 'materialVaso', { contorno: contornoElipse('120', '120', 16) }),
    chapaZ('terra', 'Terra', 'generica', 'L / 2 - 50', 'P / 2 - 50', '110', '100', '100', '10', MAT.madeiraEscura, { contorno: contornoElipse('100', '100', 16) }),
    bloco('folha1', 'Folha 1', 'L / 2 - 5', 'P / 2 - 50', '120', '10', '10', 'A - 120', MAT.petroleo),
    bloco('folha2', 'Folha 2', 'L / 2 - 35', 'P / 2 - 5', '120', '10', '10', '(A - 120) * 0.6', MAT.petroleo),
    bloco('folha3', 'Folha 3', 'L / 2 + 15', 'P / 2 - 20', '120', '10', '10', '(A - 120) * 0.75', MAT.petroleo),
    bloco('folha4', 'Folha 4', 'L / 2 - 25', 'P / 2 + 15', '120', '10', '10', '(A - 120) * 0.7', MAT.petroleo),
    bloco('folha5', 'Folha 5', 'L / 2 + 10', 'P / 2 + 20', '120', '10', '10', '(A - 120) * 0.55', MAT.petroleo),
    bloco('folha6', 'Folha 6', 'L / 2 + 30', 'P / 2 - 5', '120', '10', '10', '(A - 120) * 0.8', MAT.petroleo),
  ],
  conectores: [],
  tipos: [
    { id: 'vasoErva', nome: 'Vaso com erva 260', valores: { L: 140, P: 140, A: 260 } },
    { id: 'vasoErvaG', nome: 'Vaso com erva 300', valores: { L: 170, P: 170, A: 300 } },
    { id: 'vasoErvaP', nome: 'Vaso com erva 200', valores: { L: 120, P: 120, A: 200 } },
  ],
  tipoPadrao: 'vasoErva',
});

/** As treze famílias de decoração de cozinha e banheiro, na ordem do catálogo. */
export const DECORACAO_COZINHA_BANHO: readonly Familia[] = [
  FAMILIA_TABUA,
  FAMILIA_FRUTEIRA,
  FAMILIA_PORTA_TEMPEROS,
  FAMILIA_CHALEIRA,
  FAMILIA_CAFETEIRA,
  FAMILIA_PRATOS,
  FAMILIA_COPOS,
  FAMILIA_VASO_ERVA,
  FAMILIA_TOALHA_DOBRADA,
  FAMILIA_TOALHA_PENDURADA,
  FAMILIA_TAPETE_BANHEIRO,
  FAMILIA_KIT_BANHEIRO,
  FAMILIA_CESTO,
];
