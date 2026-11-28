import type { Familia, Peca } from '../tipos.ts';
import {
  bloco,
  chapaZ,
  comprimento,
  contornoElipse,
  derivado,
  enumerado,
  inteiro,
  material,
  nova,
  placaX,
  placaY,
} from './novosApoio.ts';

/*
 * Decoração da Biblioteca (ficha W77a): objetos de uso que dão vida a sala e quarto. Só blocos retos e polígonos no plano
 * (o editor não faz superfície curva, inclinada nem malha importada). Origem no canto mínimo, apoio no piso (hospedagem
 * `nivel`) ou na parede (`parede`). Medidas em mm; as proporções são PROPOSTAS do Hestia.
 *
 * Materiais: ids do catálogo do projeto, inclusive os texturizados de `catalogoMateriaisExtras.ts` (madeira, tecido,
 * cerâmica, metal escovado, tintas). O 3D de componente resolve o id de peça por `resolverMaterialVisualPeca`.
 */

const MADEIRA = 'mat_carvalho_claro';
const TECIDO = 'mat_tecido_linho';
const CERAMICA = 'mat_terracota';
const FOLHA = 'mat_azul_petroleo';
const PRETO = 'mat_preto_fosco';
const ARTE = 'mat_branco_gelo';
const METAL = 'mat_metal_escovado';

/** Vaso octogonal, haste e quatro folhas em plano por nível (duas em X na cota baixa do nível, duas em Y na alta). */
export const FAMILIA_PLANTA_VASO: Familia = nova({
  id: 'fam_planta_vaso',
  nome: 'Planta em vaso',
  categoria: 'decoracao',
  descricao:
    'Planta de interior estilizada: vaso cerâmico de oito lados, haste de madeira e folhagem low-poly em planos, com quatro folhas por nível e tamanho decrescente. Três tamanhos, de mesa a ficus de chão.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Largura da folhagem', 500, 200, 1400),
    comprimento('A', 'Altura total', 900, 250, 2400),
    comprimento('P', 'Profundidade da folhagem', 500, 200, 1400),
    comprimento('dVaso', 'Diâmetro do vaso', 280, 80, 600),
    comprimento('hVaso', 'Altura do vaso', 320, 60, 800),
    inteiro('niveis', 'Níveis de folhas', 4, 2, 6),
    material('materialVaso', 'Material do vaso', CERAMICA),
    material('materialHaste', 'Material da haste', MADEIRA),
    material('materialFolha', 'Material da folhagem', FOLHA),
    derivado('base', 'Menor dimensão da folhagem', 'min(L, P)'),
    derivado('dV', 'Diâmetro efetivo do vaso', 'max(80, min(dVaso, base * 0.8))'),
    derivado('hV', 'Altura efetiva do vaso', 'max(60, min(hVaso, A * 0.55))'),
    derivado('has', 'Espessura da haste', 'max(10, min(30, base * 0.06))'),
    derivado('dz', 'Espaçamento entre níveis', '(A - hV) / niveis'),
    derivado('lenF', 'Comprimento da folha do primeiro nível', '(base - has) / 2'),
    derivado('larF', 'Largura da folha', 'base * 0.3'),
  ],
  pecas: [
    chapaZ('vaso', 'Vaso cerâmico', 'bloco', '(L - dV) / 2', '(P - dV) / 2', '0', 'dV', 'dV', 'hV', 'materialVaso', {
      contorno: contornoElipse('dV', 'dV', 8),
    }),
    bloco('haste', 'Haste', '(L - has) / 2', '(P - has) / 2', 'hV', 'has', 'has', 'A - hV', 'materialHaste'),
    bloco('folhaDireita', 'Folha à direita', 'L / 2 + has / 2', 'P / 2 - larF / 2', 'hV + (i - 1) * dz + dz * 0.1', 'lenF * (1 - (i - 1) * 0.12)', 'larF', '3', 'materialFolha', {
      repetir: 'niveis',
    }),
    bloco('folhaEsquerda', 'Folha à esquerda', 'L / 2 - has / 2 - lenF * (1 - (i - 1) * 0.12)', 'P / 2 - larF / 2', 'hV + (i - 1) * dz + dz * 0.1', 'lenF * (1 - (i - 1) * 0.12)', 'larF', '3', 'materialFolha', {
      repetir: 'niveis',
    }),
    bloco('folhaFrente', 'Folha à frente', 'L / 2 - larF / 2', 'P / 2 + has / 2', 'hV + (i - 1) * dz + dz * 0.45', 'larF', 'lenF * (1 - (i - 1) * 0.12)', '3', 'materialFolha', {
      repetir: 'niveis',
    }),
    bloco('folhaFundo', 'Folha ao fundo', 'L / 2 - larF / 2', 'P / 2 - has / 2 - lenF * (1 - (i - 1) * 0.12)', 'hV + (i - 1) * dz + dz * 0.45', 'larF', 'lenF * (1 - (i - 1) * 0.12)', '3', 'materialFolha', {
      repetir: 'niveis',
    }),
  ],
  ferragens: [],
  tipos: [
    { id: 'mesa', nome: 'Planta de mesa (340 × 480)', valores: { L: 340, A: 480, P: 340, dVaso: 160, hVaso: 150, niveis: 2 } },
    { id: 'media', nome: 'Planta de chão (650 × 1100)', valores: { L: 650, A: 1100, P: 650, dVaso: 300, hVaso: 360, niveis: 4 } },
    { id: 'grande', nome: 'Ficus / costela-de-adão (950 × 1700)', valores: { L: 950, A: 1700, P: 950, dVaso: 400, hVaso: 430, niveis: 5 } },
  ],
  tipoPadrao: 'media',
});

/** Quatro barras de moldura no plano da parede; a arte é uma chapa lisa recuada no vão. */
function barrasDaMoldura(acabamento: 'madeira' | 'preta', materialBarra: string): Peca[] {
  const quando = `acabamento == "${acabamento}"`;
  const extra = { quando };
  return [
    placaY(`molduraInf_${acabamento}`, 'Moldura inferior', 'painel', '0', '0', '0', 'L', 'em', 'P', materialBarra, extra),
    placaY(`molduraSup_${acabamento}`, 'Moldura superior', 'painel', '0', '0', 'A - em', 'L', 'em', 'P', materialBarra, extra),
    placaY(`molduraEsq_${acabamento}`, 'Moldura esquerda', 'painel', '0', '0', 'em', 'em', 'A - 2 * em', 'P', materialBarra, extra),
    placaY(`molduraDir_${acabamento}`, 'Moldura direita', 'painel', 'L - em', '0', 'em', 'em', 'A - 2 * em', 'P', materialBarra, extra),
  ];
}

export const FAMILIA_QUADRO: Familia = nova({
  id: 'fam_quadro',
  nome: 'Quadro com moldura',
  categoria: 'decoracao',
  descricao:
    'Quadro de parede com moldura de madeira ou preta em quatro barras e arte lisa recuada no vão. Três tamanhos; a largura da moldura é paramétrica e limitada a um terço do lado menor.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Largura', 500, 150, 1600),
    comprimento('A', 'Altura', 700, 150, 2000),
    comprimento('P', 'Profundidade da moldura', 40, 25, 90),
    comprimento('moldura', 'Largura da moldura', 50, 20, 150),
    enumerado('acabamento', 'Acabamento da moldura', 'madeira', [['madeira', 'Madeira'], ['preta', 'Preta']]),
    material('materialArte', 'Material da arte', ARTE),
    derivado('em', 'Largura efetiva da moldura', 'min(moldura, min(L, A) / 3)'),
    derivado('wInt', 'Largura da arte', 'L - 2 * em'),
    derivado('hInt', 'Altura da arte', 'A - 2 * em'),
    derivado('yArte', 'Cota da arte', 'P - 4'),
  ],
  pecas: [
    ...barrasDaMoldura('madeira', MADEIRA),
    ...barrasDaMoldura('preta', PRETO),
    placaY('arte', 'Arte', 'painel', 'em', 'yArte', 'em', 'wInt', 'hInt', '4', 'materialArte'),
  ],
  ferragens: [],
  tipos: [
    { id: 'a4', nome: 'Quadro pequeno (300 × 400)', valores: { L: 300, A: 400, moldura: 35 } },
    { id: 'medio', nome: 'Quadro médio (500 × 700)', valores: { L: 500, A: 700, moldura: 45 } },
    { id: 'grande', nome: 'Quadro grande (800 × 1000)', valores: { L: 800, A: 1000, moldura: 60 } },
  ],
  tipoPadrao: 'medio',
});

export const FAMILIA_TAPETE: Familia = nova({
  id: 'fam_tapete',
  nome: 'Tapete',
  categoria: 'decoracao',
  descricao:
    'Tapete de tecido com 10 mm de espessura: retangular ou redondo (polígono de 32 lados; largura diferente do comprimento vira elipse). Parâmetros de largura e comprimento e material de tecido.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Largura', 2000, 600, 5000),
    comprimento('P', 'Comprimento', 1400, 600, 5000),
    comprimento('A', 'Espessura', 10, 5, 40),
    enumerado('formato', 'Formato', 'retangular', [['retangular', 'Retangular'], ['redondo', 'Redondo']]),
    material('materialTecido', 'Material do tapete', TECIDO),
  ],
  pecas: [
    chapaZ('tapeteRetangular', 'Tapete retangular', 'bloco', '0', '0', '0', 'L', 'P', 'A', 'materialTecido', {
      quando: 'formato == "retangular"',
    }),
    chapaZ('tapeteRedondo', 'Tapete redondo', 'bloco', '0', '0', '0', 'L', 'P', 'A', 'materialTecido', {
      quando: 'formato == "redondo"',
      contorno: contornoElipse('L', 'P', 32),
    }),
  ],
  ferragens: [],
  tipos: [
    { id: 'sala', nome: 'Tapete de sala 2,00 × 1,40 m', valores: { L: 2000, P: 1400, formato: 'retangular' } },
    { id: 'quarto', nome: 'Tapete de quarto 2,50 × 1,70 m', valores: { L: 2500, P: 1700, formato: 'retangular' } },
    { id: 'redondo200', nome: 'Tapete redondo 2,00 m', valores: { L: 2000, P: 2000, formato: 'redondo' } },
    { id: 'redondo150', nome: 'Tapete redondo 1,50 m', valores: { L: 1500, P: 1500, formato: 'redondo' } },
  ],
  tipoPadrao: 'sala',
});

export const FAMILIA_ALMOFADAS: Familia = nova({
  id: 'fam_almofadas',
  nome: 'Almofadas',
  categoria: 'decoracao',
  descricao:
    'Conjunto de duas ou três almofadas de tecido em pé, lado a lado com folga, para apoiar em sofá ou cama. Cada almofada é um bloco reto de 450 mm de altura.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Largura do conjunto', 900, 300, 2400),
    comprimento('A', 'Altura', 450, 250, 800),
    comprimento('P', 'Profundidade', 140, 60, 300),
    inteiro('qtd', 'Quantidade', 2, 2, 3),
    material('materialTecido', 'Material do tecido', TECIDO),
    derivado('folga', 'Folga entre almofadas', '30'),
    derivado('wP', 'Largura de cada almofada', '(L - (qtd - 1) * folga) / qtd'),
  ],
  pecas: [
    bloco('almofada', 'Almofada', '(i - 1) * (wP + folga)', '0', '0', 'wP', 'P', 'A', 'materialTecido', { repetir: 'qtd' }),
  ],
  ferragens: [],
  tipos: [
    { id: 'duas', nome: 'Duas almofadas (900 × 450)', valores: { L: 900, qtd: 2 } },
    { id: 'tres', nome: 'Três almofadas (1350 × 450)', valores: { L: 1350, qtd: 3 } },
    { id: 'cama', nome: 'Par de cama (800 × 400)', valores: { L: 800, A: 400, P: 120, qtd: 2 } },
  ],
  tipoPadrao: 'duas',
});

export const FAMILIA_MANTA: Familia = nova({
  id: 'fam_manta',
  nome: 'Manta dobrada',
  categoria: 'decoracao',
  descricao:
    'Manta de tecido dobrada em camadas empilhadas: cada camada recua um pouco em largura e profundidade, formando uma pilha de dobras sobre sofá ou cama. Altura e número de dobras paramétricos.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Largura', 1200, 400, 2400),
    comprimento('A', 'Altura da pilha', 120, 40, 400),
    comprimento('P', 'Comprimento', 600, 300, 1200),
    inteiro('dobras', 'Dobras', 4, 2, 6),
    material('materialTecido', 'Material do tecido', TECIDO),
    derivado('camada', 'Altura de cada camada', 'A / dobras'),
    derivado('recuo', 'Recuo de cada dobra', '20'),
  ],
  pecas: [
    bloco('camada', 'Camada da manta', '(i - 1) * recuo', '(i - 1) * recuo * 0.5', '(i - 1) * camada', 'L - 2 * (i - 1) * recuo', 'P - (i - 1) * recuo', 'camada', 'materialTecido', {
      repetir: 'dobras',
    }),
  ],
  ferragens: [],
  tipos: [
    { id: 'sofa', nome: 'Manta de sofá (1200 × 600)', valores: { L: 1200, P: 600 } },
    { id: 'cama', nome: 'Manta de cama (1600 × 800)', valores: { L: 1600, A: 150, P: 800, dobras: 5 } },
    { id: 'pes', nome: 'Manta de pés (900 × 500)', valores: { L: 900, A: 90, P: 500, dobras: 3 } },
  ],
  tipoPadrao: 'sofa',
});

export const FAMILIA_LIVROS: Familia = nova({
  id: 'fam_livros',
  nome: 'Livros',
  categoria: 'decoracao',
  descricao:
    'Fileira paramétrica de livros para prateleira: capas de pé com alturas e cores variadas (duas famílias de altura alternadas) e uma pilha de livros deitados no canto direito. Quantidade, medidas e número de deitados paramétricos.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Largura da fileira', 600, 300, 1200),
    comprimento('A', 'Altura dos livros altos', 240, 120, 420),
    comprimento('P', 'Profundidade', 200, 100, 350),
    inteiro('qtd', 'Quantidade de livros de pé', 8, 3, 18),
    inteiro('deitados', 'Livros deitados', 2, 0, 3),
    material('materialCapaAlta', 'Capa dos livros altos', MADEIRA),
    material('materialCapaBaixa', 'Capa dos livros baixos', FOLHA),
    material('materialCapaDeitada', 'Capa dos livros deitados', PRETO),
    derivado('nPar', 'Livros em posição par', 'floor(qtd / 2)'),
    derivado('nImpar', 'Livros em posição ímpar', 'qtd - nPar'),
    derivado('wLie', 'Largura da pilha deitada', 'min(240, L * 0.3)'),
    derivado('wFileira', 'Largura útil da fileira', 'L - (deitados > 0 ? wLie + 10 : 0)'),
    derivado('passo', 'Passo entre livros', 'wFileira / qtd'),
    derivado('eLivro', 'Espessura do livro', 'passo - 3'),
    derivado('hPar', 'Altura dos livros baixos', 'A * 0.72'),
    derivado('hLie', 'Altura de cada livro deitado', 'min(50, A / max(1, deitados))'),
    derivado('dLie', 'Profundidade do livro deitado', 'P * 0.8'),
  ],
  pecas: [
    bloco('livroAlto', 'Livro alto', '(2 * (i - 1)) * passo', '0', '0', 'eLivro', 'P', 'A', 'materialCapaAlta', { repetir: 'nImpar' }),
    bloco('livroBaixo', 'Livro baixo', '(2 * i - 1) * passo', '0', '0', 'eLivro', 'P', 'hPar', 'materialCapaBaixa', { repetir: 'nPar' }),
    bloco('livroDeitado', 'Livro deitado', 'L - wLie', '(P - dLie) / 2', '(i - 1) * hLie', 'wLie', 'dLie', 'hLie', 'materialCapaDeitada', {
      repetir: 'deitados',
      quando: 'deitados > 0',
    }),
  ],
  ferragens: [],
  tipos: [
    { id: 'prateleira600', nome: 'Fileira 600 (8 livros)', valores: { L: 600 } },
    { id: 'prateleira900', nome: 'Fileira 900 (12 livros)', valores: { L: 900, A: 260, P: 220, qtd: 12 } },
    { id: 'prateleira300', nome: 'Fileira compacta 300 (5 livros)', valores: { L: 300, A: 200, P: 160, qtd: 5, deitados: 1 } },
  ],
  tipoPadrao: 'prateleira600',
});

export const FAMILIA_CORTINA: Familia = nova({
  id: 'fam_cortina',
  nome: 'Cortina',
  categoria: 'decoracao',
  descricao:
    'Cortina de tecido com varão de metal: painel franzido em tiras verticais alternadas em profundidade (dobras em zigue-zague) e varão octogonal no topo. Largura, altura, profundidade e número de pregas paramétricos.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Largura', 1400, 500, 3600),
    comprimento('A', 'Altura', 2200, 600, 3200),
    comprimento('P', 'Profundidade da dobra', 120, 60, 300),
    inteiro('pregas', 'Pregas', 9, 3, 24),
    material('materialTecido', 'Material do tecido', TECIDO),
    material('materialVarao', 'Material do varão', METAL),
    derivado('dVarao', 'Diâmetro do varão', 'max(16, min(30, P * 0.3))'),
    derivado('eTecido', 'Espessura do tecido', '18'),
    derivado('hPainel', 'Altura do painel', 'A - dVarao - 30'),
    derivado('wPrega', 'Largura de cada prega', 'L / pregas'),
  ],
  pecas: [
    placaX('varao', 'Varão', 'bloco', '0', '(P - dVarao) / 2', 'A - dVarao', 'dVarao', 'dVarao', 'L', 'materialVarao', {
      contorno: contornoElipse('dVarao', 'dVarao', 8),
    }),
    placaY('prega', 'Prega do tecido', 'bloco', '(i - 1) * wPrega', '(round((i - 1) / 2) * 2 == i - 1 ? 0 : P - eTecido)', '0', 'wPrega', 'hPainel', 'eTecido', 'materialTecido', {
      repetir: 'pregas',
    }),
  ],
  ferragens: [],
  tipos: [
    { id: 'janela', nome: 'Cortina de janela (1400 × 2200)', valores: { L: 1400, A: 2200 } },
    { id: 'porta', nome: 'Cortina de porta (800 × 2400)', valores: { L: 800, A: 2400, pregas: 6 } },
    { id: 'ampla', nome: 'Cortina ampla (2600 × 2600)', valores: { L: 2600, A: 2600, pregas: 15 } },
  ],
  tipoPadrao: 'janela',
});

export const DECORACAO: Familia[] = [
  FAMILIA_PLANTA_VASO,
  FAMILIA_QUADRO,
  FAMILIA_TAPETE,
  FAMILIA_ALMOFADAS,
  FAMILIA_MANTA,
  FAMILIA_LIVROS,
  FAMILIA_CORTINA,
];
