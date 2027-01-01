import type { Familia } from '../tipos.ts';
import { BRANCO, comForma, GRAFITE } from './eletroFormas.ts';
import { bloco, comprimento, enumerado, nova } from './novosApoio.ts';
import { corposTanquinho, simbolosTanquinho } from './tanquinhoCorpos.ts';

/*
 * Tanquinho (lavadora semiautomática), com a forma da Suggar Lavamax Eco 10 kg: gabinete plástico de oito lados com colunas nas
 * quinas, aro alto atrás e baixo na frente, tampa fumê articulada, painel em lente com o timer, cuba com batedor de cinco pás.
 *
 * De ficha de loja (L × P × A): Suggar Lavamax Eco 10 e 15 kg 498 × 540 × 961; Colormaq LCS15 485 × 562 × 965; Suggar Lavamax Eco
 * 20 kg 550 × 595 × 957; Newmaq 10 kg 500 × 540 × 920; Colormaq LCS20 560 × 610 × 970. Do manual da Colormaq LCS20: mangueira de
 * saída grossa presa atrás, filtro, dispenser, timer. ESTIMATIVA, pelas fotos: proporções do contorno, altura da emenda, fundo da
 * cuba, diâmetro do batedor, botão, bocais e a folga de 30 mm atrás para a mangueira. Medidas em mm.
 */

export const FAMILIA_TANQUINHO: Familia = comForma(nova({
  id: 'fam_tanquinho',
  nome: 'Tanquinho (lavadora semiautomática)',
  categoria: 'equipamento',
  ifc: { classe: 'IFCELECTRICAPPLIANCE', tipoPredefinido: 'WASHINGMACHINE' },
  descricao: 'Tanquinho de lavar roupa, semiautomático: gabinete plástico com colunas que viram pés, cuba com batedor, dispenser de sabão, filtro de fiapos, painel com timer, tampa articulada (fechada ou aberta) e mangueira de saída presa atrás. Nominal 0,498 × 0,54 × 0,961 m.',
  parametros: [
    comprimento('L', 'Largura', 498, 440, 600, 1),
    comprimento('A', 'Altura', 961, 880, 1000, 1),
    comprimento('P', 'Profundidade', 540, 490, 650, 1),
    enumerado('acab', 'Cor do gabinete', BRANCO, [[BRANCO, 'Branco'], ['comp_cinza_medidor', 'Prata'], [GRAFITE, 'Preto']]),
    enumerado('tampa', 'Tampa', 'fechada', [['fechada', 'Fechada'], ['aberta', 'Aberta']]),
    enumerado('corTampa', 'Material da tampa', 'comp_vidro_fume', [['comp_vidro_fume', 'Fumê transparente'], [GRAFITE, 'Preta'], [BRANCO, 'Branca']]),
  ],
  pecas: [bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', 'mat_eletro', { detalhe3d: ['grosso'] })],
  ferragens: [],
  tipos: [
    { id: 'kg10', nome: 'Tanquinho 10 kg (498 × 540 × 961)', valores: { L: 498, P: 540, A: 961 } },
    { id: 'kg10baixo', nome: 'Tanquinho 10 kg, baixo (500 × 540 × 920)', valores: { L: 500, P: 540, A: 920 } },
    { id: 'kg15', nome: 'Tanquinho 15 kg (485 × 562 × 965)', valores: { L: 485, P: 562, A: 965 } },
    { id: 'kg20', nome: 'Tanquinho 20 kg (550 × 595 × 957)', valores: { L: 550, P: 595, A: 957 } },
    { id: 'kg20largo', nome: 'Tanquinho 20 kg, largo (560 × 610 × 970)', valores: { L: 560, P: 610, A: 970 } },
  ],
  tipoPadrao: 'kg10',
}), corposTanquinho(), simbolosTanquinho());

export const TANQUINHOS: Familia[] = [FAMILIA_TANQUINHO];
