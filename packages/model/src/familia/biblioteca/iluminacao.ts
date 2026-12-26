import { FAMILIA_FORMATO, FAMILIA_VERSAO, type Familia, type Hospedagem, type MontagemTeto, type OrigemFamilia, type Parametro, type Peca, type Tipo } from '../tipos.ts';
import type { FonteDeLuz } from '../../fonteDeLuz.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { ligacaoEletrica } from './eletricaApoio.ts';
import { parametroHInst, simboloParede } from './luminariasApoio.ts';
import { MATERIAL_BOJO_TRANSLUCIDO } from './lampadasMateriais.ts';
import { bloco, chapaZ, comprimento, contornoElipse, enumerado, placaY } from './novosApoio.ts';

/*
 * Grupo ILUMINAÇÃO da Biblioteca (LUMINARIA §4): oito famílias AUTORAIS do Hestia (ADR 0049), sem ativo de terceiros.
 * Medidas em mm; corpo em `mat_metal` e difusor em `mat_vidro_incolor`. O bloco `luz` fala em lm, K, graus e mm
 * units-ok: comentario tecnico sobre unidade de catalogo e contrato de cena
 * (`LUMINARIA §2`); a conversão para cd/cd/m² é da exportação (`luzParaCena.ts`).
 *
 * O motor de famílias NÃO avalia fórmulas dentro de `luz` (o bloco é dado literal; só `Component.values.luz.*`
 * sobrescreve por instância), então fluxo, Kelvin, cones e tamanho ficam fixos no valor de catálogo. Os parâmetros
 * `altura_total` (pendente) e `L` (fita) movem a geometria, mas não a fonte — ver relatório da ficha L3.
 *
 * A `posicaoLocalMm` fica sempre na boca da peça e LEVEMENTE PARA FORA do volume dela (z negativo = abaixo do aro/
 * forro; z acima de A = acima do difusor), para a própria luminária não bloquear a luz (ficha W57). `montagemTeto`
 * diz como a instância nasce presa ao forro (`packages/model/src/luminaria.ts`).
 */

/** Peça visível de corpo/difusor: `bloco` retangular ou `chapaZ` com contorno circular. */
const MATERIAL_CORPO = 'mat_metal';
const MATERIAL_DIFUSOR = 'mat_vidro_incolor';
/** Acabamento claro da arandela (branco/cinza, nunca preto) e difusor leitoso de luz. */
const MATERIAL_CORPO_ARANDELA = 'comp_pvc_branco_fosco';
const MATERIAL_PLACA_ARANDELA = 'comp_branco_eletrico';
const MATERIAL_DIFUSOR_ARANDELA = 'comp_difusor_branco';

/** Parâmetro de comprimento com a medida de catálogo fixa (min = max = padrão). */
const fixo = (id: string, nome: string, valor: number): Parametro => comprimento(id, nome, valor, valor, valor, 1);

interface DadosIluminacao {
  id: string;
  nome: string;
  descricao: string;
  hospedagem?: Hospedagem;
  origem?: OrigemFamilia;
  parametros: Parametro[];
  pecas: Peca[];
  luz: FonteDeLuz;
  montagemTeto?: MontagemTeto;
  ligacoes?: Ligacao[];
  simbolos?: Familia['simbolos'];
  tipos?: Tipo[];
  tipoPadrao?: string;
}

/**
 * Entrada de eletroduto no topo da peça (z = A), com diâmetro DN 20 (valor típico, CONFERIR). O catálogo de iluminação
 * nasceu só com a luz; ao entrar na categoria elétrica ele passa a ter o ponto de snap/saída de tubulação que toda
 * família elétrica da biblioteca tem (a posição é modelagem, CONFERIR).
 */
function ligacaoDeEletroduto(yCentro = 'P / 2', zBase = '0'): Ligacao[] {
  const zTopo = zBase === '0' ? 'A' : `${zBase} + A`;
  return [
    ligacaoEletrica('eletroduto', 'Entrada de eletroduto: topo (CONFERIR)', 'eletroduto', ['L / 2', yCentro, zTopo], ['0', '0', '1'], { diametro: '20' }),
    ligacaoEletrica('forca', 'Ponto de força (bornes no topo)', 'eletrica_forca', ['L / 2 + 10', yCentro, zTopo], ['0', '0', '1'], { diametro: '20', fluxo: 'entrada' }),
  ];
}

/**
 * Cabeçalho comum do grupo: categoria elétrica Luminária, origem no canto e sem aninhados nem ferragens. A categoria
 * `luminaria` (disciplina elétrico) é a mesma das demais luminárias da biblioteca: é o que torna o ponto selecionável
 * na planta elétrica e pintável num circuito.
 */
function familia(d: DadosIluminacao): Familia {
  return {
    formato: FAMILIA_FORMATO,
    versao: FAMILIA_VERSAO,
    id: d.id,
    nome: d.nome,
    categoria: 'luminaria',
    disciplina: 'eletrico',
    descricao: d.descricao,
    unidade: 'mm',
    hospedagem: d.hospedagem ?? 'nivel',
    origem: d.origem ?? 'canto',
    parametros: d.parametros,
    planos: [],
    pecas: d.pecas,
    aninhados: [],
    ferragens: [],
    ligacoes: d.ligacoes ?? ligacaoDeEletroduto(),
    ...(d.simbolos === undefined ? {} : { simbolos: d.simbolos }),
    luz: d.luz,
    ...(d.montagemTeto ? { montagemTeto: d.montagemTeto } : {}),
    tipos: d.tipos ?? [{ id: 'padrao', nome: 'Padrão', valores: {} }],
    tipoPadrao: d.tipoPadrao ?? 'padrao',
  };
}

// ───────────────────────── 1. spot de embutir ─────────────────────────

export const FAMILIA_LUZ_SPOT_EMBUTIR: Familia = familia({
  id: 'fam_luz_spot_embutir',
  nome: 'Spot de embutir',
  descricao: 'Spot redondo de embutir no teto, Ø 90 mm, com aro flangeado, lente difusora e corpo de dissipação; feixe de 25° a 45°.',
  parametros: [fixo('L', 'Diâmetro do aro', 90), fixo('A', 'Altura do corpo', 85), fixo('P', 'Profundidade do aro', 90)],
  pecas: [
    chapaZ('lente', 'Lente difusora', 'generica', '10', '10', '0', '(L - 20)', '(P - 20)', '1', MATERIAL_DIFUSOR, { contorno: contornoElipse('(L - 20)', '(P - 20)') }),
    chapaZ('aro', 'Aro flangeado', 'generica', '0', '0', '1', 'L', 'P', '4', MATERIAL_CORPO, { contorno: contornoElipse('L', 'P') }),
    bloco('corpo', 'Corpo do spot', '10', '10', '5', '(L - 20)', '(P - 20)', 'A - 5', MATERIAL_CORPO, { contorno: contornoElipse('(L - 20)', '(P - 20)') }),
  ],
  luz: {
    tipo: 'spot',
    cor: { modo: 'kelvin', kelvin: 3000 },
    fluxoLm: 800,
    conesGraus: { interno: 25, externo: 45 },
    projetaSombra: true,
    lampadaVisivel: true,
    // 10 mm abaixo do aro (o corpo sobe para dentro do forro); fora do volume da peça.
    posicaoLocalMm: { x: 45, y: 45, z: -10 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
  montagemTeto: { modo: 'embutida', espessuraMm: 5 },
});

// ───────────────────────── 2. plafon ─────────────────────────

export const FAMILIA_LUZ_PLAFON: Familia = familia({
  id: 'fam_luz_plafon',
  nome: 'Plafon redondo',
  descricao: 'Plafon redondo de sobrepor no teto, Ø 400 mm por 80 mm de altura, com difusor opalino e base metálica.',
  origem: 'centro',
  parametros: [fixo('L', 'Diâmetro', 400), fixo('A', 'Altura', 80), fixo('P', 'Profundidade', 400)],
  pecas: [
    // O difusor opalino fecha toda a face inferior (material opaco aceso do catálogo), sem deixar ver a base por baixo.
    // O corpo é o bojo translúcido: a aparência translúcida (ficha elet-soquete3) deixa ver a lâmpada dentro do volume;
    // o material de catálogo da peça continua o difusor opalino.
    chapaZ('difusor', 'Difusor opalino', 'generica', '0', '0', '0', 'L', 'P', 'A - 10', 'comp_difusor_branco', { contorno: contornoElipse('L', 'P'), aparencia: MATERIAL_BOJO_TRANSLUCIDO }),
    chapaZ('base', 'Base de fixação', 'base', '0', '0', 'A - 10', 'L', 'P', '10', MATERIAL_CORPO, { contorno: contornoElipse('L', 'P') }),
  ],
  ligacoes: [
    ...ligacaoDeEletroduto(),
    // Lâmpada deitada dentro do bojo (A60 ao longo de +X, base à esquerda do centro): a ligação sai pela lateral
    // esquerda e `corpoParaDentro` leva a lâmpada para o sentido oposto (+X), dentro de L × A.
    ligacaoEletrica('soquete', 'Soquete', 'eletrica_forca', ['max(0, min(L - 109, L / 2 - 54))', 'P / 2', 'A / 2'], ['-1', '0', '0'], { sistema: 'Soquete', diametro: '27', fluxo: 'entrada', propriedades: { corpoParaDentro: '1' } }),
  ],
  luz: {
    tipo: 'area',
    forma: 'disco',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 1800,
    tamanhoMm: { largura: 400, altura: 400 },
    projetaSombra: true,
    // 10 mm abaixo do difusor; fora do volume da peça.
    posicaoLocalMm: { x: 200, y: 200, z: -10 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
  montagemTeto: { modo: 'sobreposta' },
});

// ───────────────────────── 3. pendente ─────────────────────────

export const FAMILIA_LUZ_PENDENTE: Familia = familia({
  id: 'fam_luz_pendente',
  nome: 'Pendente cúpula',
  descricao: 'Pendente de cúpula metálica Ø 300 mm com cabo de altura total ajustável entre 600 mm e 2000 mm e lâmpada esférica de 40 mm.',
  parametros: [fixo('L', 'Diâmetro da cúpula', 300), comprimento('A', 'Altura total', 1500, 600, 2000, 50), fixo('P', 'Profundidade da cúpula', 300)],
  pecas: [
    chapaZ('cupulaAro', 'Aro da cúpula', 'generica', '(L - 300) / 2', '(P - 300) / 2', '0', '300', '300', '20', MATERIAL_CORPO, { contorno: contornoElipse('300', '300') }),
    chapaZ('cupulaMeio', 'Corpo da cúpula', 'generica', '(L - 240) / 2', '(P - 240) / 2', '20', '240', '240', '100', MATERIAL_CORPO, { contorno: contornoElipse('240', '240') }),
    chapaZ('cupulaTopo', 'Topo da cúpula', 'generica', '(L - 120) / 2', '(P - 120) / 2', '120', '120', '120', '80', MATERIAL_CORPO, { contorno: contornoElipse('120', '120') }),
    bloco('cabo', 'Cabo de sustentação', 'L / 2 - 6', 'P / 2 - 6', '200', '12', '12', 'A - 220', MATERIAL_CORPO, { contorno: contornoElipse('12', '12') }),
    chapaZ('canopla', 'Canopla de teto', 'generica', 'L / 2 - 60', 'P / 2 - 60', 'A - 20', '120', '120', '20', MATERIAL_CORPO, { contorno: contornoElipse('120', '120') }),
  ],
  luz: {
    tipo: 'pontual',
    forma: 'esfera',
    cor: { modo: 'kelvin', kelvin: 2700 },
    fluxoLm: 900,
    tamanhoMm: { largura: 80, raio: 40 },
    projetaSombra: true,
    lampadaVisivel: true,
    // 15 mm abaixo do aro da cúpula (a boca por onde a luz sai); fora do volume da peça.
    posicaoLocalMm: { x: 150, y: 150, z: -15 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
  montagemTeto: { modo: 'pendurada' },
  tipos: [
    { id: 'a0600', nome: 'Pendente 600 mm', valores: { A: 600 } },
    { id: 'a1000', nome: 'Pendente 1000 mm', valores: { A: 1000 } },
    { id: 'a1500', nome: 'Pendente 1500 mm', valores: { A: 1500 } },
    { id: 'a2000', nome: 'Pendente 2000 mm', valores: { A: 2000 } },
  ],
  tipoPadrao: 'a1500',
});

// ───────────────────────── 4. arandela ─────────────────────────

const E_DIF_ARANDELA = 'max(52, min(P - 18, P * 0.65))';
const Y_BACK_ARANDELA = `0 - P + (${E_DIF_ARANDELA})`;
const DEPTH_BRACO_ARANDELA = `P - (${E_DIF_ARANDELA}) - 6`;

export const FAMILIA_LUZ_ARANDELA: Familia = familia({
  id: 'fam_luz_arandela',
  nome: 'Arandela de parede (com luz)',
  descricao: 'Arandela de parede de 120 × 200 × 80 mm projetando para o ambiente (y = −P..0, face da parede em y = 0): placa de fixação fina contra a parede, braço curto, cúpula difusora oval em material de luz e tampas pequenas, com feixe de 40° a 80° e sentido para cima ou para baixo, instalada a partir da altura de instalação hInst.',
  hospedagem: 'parede',
  parametros: [
    fixo('L', 'Largura', 120),
    fixo('A', 'Altura', 200),
    fixo('P', 'Profundidade', 80),
    parametroHInst(1900, 2500),
    enumerado('sentido', 'Sentido do feixe', 'cima', [['cima', 'Para cima'], ['baixo', 'Para baixo']]),
  ],
  pecas: [
    placaY('placa', 'Placa de fixação', 'base', 'L * 0.14', '-6', 'hInst + A * 0.16', 'L * 0.72', 'A * 0.68', '6', MATERIAL_PLACA_ARANDELA, { contorno: { tipo: 'retangulo', raioCanto: 'min(L, A) * 0.08' } }),
    // Braço curto da placa (y = -6) até a face traseira da cúpula, encostando sem atravessar o difusor.
    bloco('braco', 'Braço curto', 'L / 2 - 14', Y_BACK_ARANDELA, 'hInst + A / 2 - 14', '28', DEPTH_BRACO_ARANDELA, '28', MATERIAL_CORPO_ARANDELA, { contorno: { tipo: 'retangulo', raioCanto: '4' } }),
    chapaZ('tampaBase', 'Tampa inferior', 'base', 'L * 0.32', Y_BACK_ARANDELA, 'hInst', 'L * 0.36', 'min(28, P * 0.35)', '8', MATERIAL_CORPO_ARANDELA, { contorno: { tipo: 'retangulo', raioCanto: '4' } }),
    chapaZ('tampaTopo', 'Tampa superior', 'topo', 'L * 0.32', Y_BACK_ARANDELA, 'hInst + A - 8', 'L * 0.36', 'min(28, P * 0.35)', '8', MATERIAL_CORPO_ARANDELA, { contorno: { tipo: 'retangulo', raioCanto: '4' } }),
    placaY('difusor', 'Cúpula difusora', 'generica', '0', '0 - P', 'hInst', 'L', 'A', E_DIF_ARANDELA, MATERIAL_DIFUSOR_ARANDELA, { contorno: contornoElipse('L', 'A', 28) }),
  ],
  ligacoes: ligacaoDeEletroduto('0 - P / 2', 'hInst'),
  simbolos: [simboloParede()],
  luz: {
    tipo: 'spot',
    cor: { modo: 'kelvin', kelvin: 2700 },
    fluxoLm: 400,
    conesGraus: { interno: 40, externo: 80 },
    projetaSombra: true,
    // 10 mm acima do difusor superior no padrão hInst = 1900 (z = 1900 + A + 10 = 2110); fora do volume da peça, no plano médio da profundidade (y = −P / 2).
    posicaoLocalMm: { x: 60, y: -40, z: 2110 },
    direcaoLocal: { x: 0, y: 0, z: 1 },
  },
});

// ───────────────────────── 5. luminária de piso ─────────────────────────

export const FAMILIA_LUZ_PISO: Familia = familia({
  id: 'fam_luz_piso',
  nome: 'Luminária de piso',
  descricao: 'Luminária de piso com base Ø 250 mm, haste Ø 25 mm de 1600 mm e cúpula Ø 350 mm; luz dirigida para cima.',
  parametros: [fixo('L', 'Diâmetro da cúpula', 350), fixo('A', 'Altura total', 1780), fixo('P', 'Profundidade da cúpula', 350)],
  pecas: [
    chapaZ('base', 'Base', 'base', '(L - 250) / 2', '(P - 250) / 2', '0', '250', '250', '30', MATERIAL_CORPO, { contorno: contornoElipse('250', '250') }),
    bloco('haste', 'Haste', 'L / 2 - 12.5', 'P / 2 - 12.5', '30', '25', '25', '1600', MATERIAL_CORPO, { contorno: contornoElipse('25', '25') }),
    chapaZ('cupula', 'Cúpula', 'generica', '(L - 350) / 2', '(P - 350) / 2', 'A - 150', '350', '350', '150', MATERIAL_DIFUSOR, { contorno: contornoElipse('350', '350') }),
  ],
  luz: {
    tipo: 'spot',
    cor: { modo: 'kelvin', kelvin: 2700 },
    fluxoLm: 700,
    conesGraus: { interno: 60, externo: 90 },
    projetaSombra: true,
    // 10 mm acima do topo da cúpula (z = A + 10); fora do volume da peça.
    posicaoLocalMm: { x: 175, y: 175, z: 1790 },
    direcaoLocal: { x: 0, y: 0, z: 1 },
  },
  // Luminária de pé: o eletroduto chega pelo piso, por baixo da base (no topo ficaria solto no ar).
  ligacoes: ligacaoDeEletroduto('P / 2', '0').map((l) => ({ ...l, nome: l.id === 'eletroduto' ? 'Entrada de eletroduto: base' : 'Ponto de força (bornes na base)', posicao: [l.posicao[0], l.posicao[1], '0'], direcao: ['0', '0', '-1'] })),
});

// ───────────────────────── 6. painel LED ─────────────────────────

export const FAMILIA_LUZ_PAINEL_LED: Familia = familia({
  id: 'fam_luz_painel_led',
  nome: 'Painel LED',
  descricao: 'Painel LED quadrado de sobrepor, 600 × 600 × 30 mm, com difusor opalino e chassi metálico de baixa espessura.',
  parametros: [fixo('L', 'Largura', 600), fixo('A', 'Altura', 30), fixo('P', 'Profundidade', 600)],
  pecas: [
    chapaZ('difusor', 'Difusor do painel', 'generica', '0', '0', '0', 'L', 'P', '5', MATERIAL_DIFUSOR),
    chapaZ('chassi', 'Chassi do painel', 'base', '0', '0', '5', 'L', 'P', 'A - 5', MATERIAL_CORPO),
  ],
  luz: {
    tipo: 'area',
    forma: 'retangulo',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 3200,
    tamanhoMm: { largura: 600, altura: 600 },
    projetaSombra: true,
    // 10 mm abaixo do difusor; fora do volume da peça.
    posicaoLocalMm: { x: 300, y: 300, z: -10 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
  montagemTeto: { modo: 'sobreposta' },
});

// ───────────────────────── 7. fita LED ─────────────────────────

export const FAMILIA_LUZ_FITA_LED: Familia = familia({
  id: 'fam_luz_fita_led',
  nome: 'Fita LED',
  descricao: 'Fita LED linear de seção 12 × 5 mm e comprimento ajustável de 300 mm a 5000 mm, com 600 lm por metro.',
  parametros: [comprimento('L', 'Comprimento', 1000, 300, 5000, 50), fixo('A', 'Altura da seção', 5), fixo('P', 'Largura da seção', 12)],
  pecas: [bloco('fita', 'Fita LED', '0', '0', '0', 'L', 'P', 'A', 'mat_eletro')],
  luz: {
    tipo: 'area',
    forma: 'linha',
    cor: { modo: 'kelvin', kelvin: 3000 },
    fluxoLm: 600,
    tamanhoMm: { largura: 1000 },
    projetaSombra: false,
    // 10 mm abaixo da fita; fora do volume da peça.
    posicaoLocalMm: { x: 500, y: 6, z: -10 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
  montagemTeto: { modo: 'sobreposta' },
  tipos: [
    { id: 'f1000', nome: 'Fita 1000 mm', valores: { L: 1000 } },
    { id: 'f2000', nome: 'Fita 2000 mm', valores: { L: 2000 } },
    { id: 'f3000', nome: 'Fita 3000 mm', valores: { L: 3000 } },
  ],
  tipoPadrao: 'f1000',
});

// ───────────────────────── 8. lustre ─────────────────────────

export const FAMILIA_LUZ_LUSTRE: Familia = familia({
  id: 'fam_luz_lustre',
  nome: 'Lustre',
  descricao: 'Lustre de corpo central octogonal com seis braços em três níveis e difusores nas pontas; esfera de luz de 60 mm.',
  parametros: [fixo('L', 'Diâmetro', 600), fixo('A', 'Altura total', 500), fixo('P', 'Profundidade', 600)],
  pecas: [
    chapaZ('canopla', 'Canopla de teto', 'generica', 'L / 2 - 70', 'P / 2 - 70', 'A - 30', '140', '140', '30', MATERIAL_CORPO, { contorno: contornoElipse('140', '140') }),
    bloco('haste', 'Haste de sustentação', 'L / 2 - 10', 'P / 2 - 10', 'A - 60', '20', '20', '30', MATERIAL_CORPO),
    bloco('corpo', 'Corpo central', 'L / 2 - 60', 'P / 2 - 60', '20', '120', '120', 'A - 80', MATERIAL_CORPO, { contorno: contornoElipse('120', '120') }),
    bloco('bracoX1', 'Braço direito inferior', 'L / 2 + 60', 'P / 2 - 10', '40', 'L / 2 - 60', '20', '20', MATERIAL_CORPO),
    bloco('bracoX2', 'Braço esquerdo inferior', '0', 'P / 2 - 10', '40', 'L / 2 - 60', '20', '20', MATERIAL_CORPO),
    bloco('bracoY1', 'Braço frontal', 'L / 2 - 10', 'P / 2 + 60', '160', '20', 'P / 2 - 60', '20', MATERIAL_CORPO),
    bloco('bracoY2', 'Braço traseiro', 'L / 2 - 10', '0', '160', '20', 'P / 2 - 60', '20', MATERIAL_CORPO),
    bloco('bracoX3', 'Braço direito superior', 'L / 2 + 60', 'P / 2 - 10', '280', 'L / 2 - 60', '20', '20', MATERIAL_CORPO),
    bloco('bracoX4', 'Braço esquerdo superior', '0', 'P / 2 - 10', '280', 'L / 2 - 60', '20', '20', MATERIAL_CORPO),
    chapaZ('difusorX1', 'Difusor direito inferior', 'generica', 'L - 60', 'P / 2 - 30', '0', '60', '60', '40', MATERIAL_DIFUSOR),
    chapaZ('difusorX2', 'Difusor esquerdo inferior', 'generica', '0', 'P / 2 - 30', '0', '60', '60', '40', MATERIAL_DIFUSOR),
    chapaZ('difusorY1', 'Difusor frontal', 'generica', 'L / 2 - 30', 'P - 60', '120', '60', '60', '40', MATERIAL_DIFUSOR),
    chapaZ('difusorY2', 'Difusor traseiro', 'generica', 'L / 2 - 30', '0', '120', '60', '60', '40', MATERIAL_DIFUSOR),
    chapaZ('difusorX3', 'Difusor direito superior', 'generica', 'L - 60', 'P / 2 - 30', '240', '60', '60', '40', MATERIAL_DIFUSOR),
    chapaZ('difusorX4', 'Difusor esquerdo superior', 'generica', '0', 'P / 2 - 30', '240', '60', '60', '40', MATERIAL_DIFUSOR),
  ],
  luz: {
    tipo: 'pontual',
    forma: 'esfera',
    cor: { modo: 'kelvin', kelvin: 2700 },
    fluxoLm: 2400,
    tamanhoMm: { largura: 120, raio: 60 },
    projetaSombra: true,
    // 15 mm abaixo do difusor mais baixo (z = 0); fora do volume das peças.
    posicaoLocalMm: { x: 300, y: 300, z: -15 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
  montagemTeto: { modo: 'pendurada' },
});

/** As oito famílias padrão da categoria elétrica Luminária, na ordem da `LUMINARIA §4`. */
export const ILUMINACAO: readonly Familia[] = [
  FAMILIA_LUZ_SPOT_EMBUTIR,
  FAMILIA_LUZ_PLAFON,
  FAMILIA_LUZ_PENDENTE,
  FAMILIA_LUZ_ARANDELA,
  FAMILIA_LUZ_PISO,
  FAMILIA_LUZ_PAINEL_LED,
  FAMILIA_LUZ_FITA_LED,
  FAMILIA_LUZ_LUSTRE,
];
