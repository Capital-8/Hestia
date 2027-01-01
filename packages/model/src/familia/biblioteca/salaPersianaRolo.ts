import type { Familia, Parametro, Peca } from '../tipos.ts';
import { comForma } from './eletroFormas.ts';
import { alca, calc, medida, numero, opcao, simNao } from './geradoresApoio.ts';
import { areaSuave, linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, nova } from './novosApoio.ts';
import { CAIXA, corposPersianaRolo, DUPLA, FOLGA } from './salaPersianaRoloCorpos.ts';

/*
 * PERSIANA ROLÔ de parede ou teto, com corrente ou motor (peça comprada pronta). A cortina de pregas é outra família.
 * De ficha de produto: rolô tela solar 5 % de 0,40 a 2,40 m de largura (tecido 40 mm mais estreito que a persiana, tubo e barra de
 * alumínio, suporte de aço, recuo mínimo do vão de 70 mm, ou 100 mm com bandô); rolô blackout de 1,20 × 1,60 m; blackout de 2,50 × 2,50 m; rolô dupla com
 * bandô de 1,60 × 1,60 m e 60 mm de fundo; bandô de alumínio de 100 mm. De manual de sistema: tubo de 32 mm e barra oval de
 * 15 × 30 mm; tubos de 36 e 46 mm para até 2,00 e 2,50 m de largura; corrente n.º 10 (bolinha de 4,5 mm).
 * Segurança infantil (EN 13120): com trava na parede, o laço da corrente termina a mais de 1,50 m do piso.
 * Estimativas: espessura do tecido, mudança do tubo por largura, faixas da dupla (75 e 50 mm), desenho das tampas e da trava.
 * A PAREDE fica em y = 0 e a persiana em y de −P a 0 (como as arandelas), para encostar certo ao inserir. Medidas em mm.
 */

const TECIDOS: ReadonlyArray<readonly [string, string]> = [
  ['comp_tecido_voil', 'Tela solar (translúcida)'],
  ['comp_tecido_algodao', 'Blackout cru'],
  ['comp_tecido_linho', 'Blackout linho'],
  ['comp_tecido_la', 'Blackout cinza-bege'],
  ['comp_tecido_blackout', 'Blackout preto'],
];
const FERRAGENS: ReadonlyArray<readonly [string, string]> = [['comp_branco', 'Branco'], ['comp_aluminio', 'Alumínio'], ['comp_grafite', 'Preto']];

const PARAMETROS: Parametro[] = [
  medida('L', 'Largura da persiana', 1600, 400, 2800, 10),
  medida('A', 'Altura da persiana (pano descido)', 1600, 600, 2800, 10),
  medida('P', 'Profundidade (afastamento da parede)', 80, 70, 120, 5),
  medida('hInst', 'Altura da barra ao piso (pano descido)', 700, 10, 2000, 10),
  opcao('modelo', 'Modelo', 'simples', [['simples', 'Rolô simples'], ['dupla', 'Rolô dupla (faixas alternadas)']]),
  opcao('acab', 'Tecido', 'comp_tecido_voil', TECIDOS),
  numero('abertura', 'Abertura (0 descida, 1 recolhida)', 0.3, 0, 1, 0.05),
  numero('faixas', 'Faixas da dupla (0 fechadas, 1 alinhadas)', 0, 0, 1, 0.1),
  opcao('fixacao', 'Fixação do suporte', 'parede', [['parede', 'Na parede, por fora do vão'], ['teto', 'No teto ou no topo do vão']]),
  simNao('bando', 'Bandô de alumínio', false),
  opcao('comando', 'Comando', 'corrente', [['corrente', 'Corrente com trava'], ['motor', 'Motor no tubo']]),
  opcao('lado', 'Lado da corrente', 'direita', [['direita', 'Direita'], ['esquerda', 'Esquerda']]),
  medida('hCorr', 'Altura mínima da corrente ao piso', 1500, 600, 2000, 10),
  opcao('acabFerragem', 'Barra, tampas e bandô', 'comp_branco', FERRAGENS),
  opcao('acabCorrente', 'Corrente', 'comp_branco_eletrico', [['comp_branco_eletrico', 'Plástico branco'], ['comp_inox_escovado', 'Metálica'], ['comp_preto_fosco', 'Plástico preto']]),
  calc('zT', 'Cota do topo', 'hInst + A'),
  calc('zE', 'Cota do eixo do tubo', `zT - ${CAIXA / 2}`),
  calc('yE', 'Eixo do tubo (a partir da parede)', '-P / 2'),
  calc('dT', 'Diâmetro do tubo', 'L <= 1500 ? 32 : (L <= 2200 ? 38 : 45)'),
  calc('curso', 'Curso da barra', `A - ${CAIXA + 35}`),
  calc('zBar', 'Cota de baixo da barra', 'hInst + abertura * curso'),
  calc('dR', 'Diâmetro do rolo agora', `sqrt(dT * dT + 1.273 * (${DUPLA} ? 0.7 : 0.5) * (200 + abertura * curso))`),
  calc('yP', 'Plano do pano', 'yE + dR / 2'),
  calc('dF', 'Distância entre as folhas da dupla', '12'),
  calc('bD', 'Espessura da barra', `${DUPLA} ? 24 : 15`),
  calc('yB', 'Eixo da barra', `min(${DUPLA} ? yP - dF / 2 : yP - 0.5, -bD / 2 - 1)`),
  calc('xC', 'Plano da corrente', 'lado == "direita" ? L - 12 : 12'),
  calc('rC', 'Raio da roldana', '17'),
  calc('zC', 'Cota da volta de baixo da corrente', 'min(hCorr + 30, zE - 250)'),
  calc('nS', 'Trechos da corrente', 'ceil((zE - zC) / 290)'),
  calc('cS', 'Comprimento de cada trecho', '(zE - zC) / nS'),
];

const PECAS: Peca[] = [
  bloco('conjunto', 'Rolo com tubo, tecido e suportes', '0', '-P', `zT - ${CAIXA}`, 'L', 'P', String(CAIXA), 'acabFerragem'),
  bloco('pano', 'Pano à vista', String(FOLGA), `yB - 1`, 'zBar + 30', `L - ${2 * FOLGA}`, '2', `zT - ${CAIXA} - zBar - 30`, 'acab'),
  bloco('barra', 'Barra de alumínio', String(FOLGA), 'yB - bD / 2', 'zBar', `L - ${2 * FOLGA}`, 'bD', '30', 'acabFerragem'),
  bloco('corrente', 'Corrente com trava', 'xC - 6', 'yE - rC - 3', 'zC - 27', '12', '2 * rC + 6', `zT - ${CAIXA} - zC + 27`, 'acabCorrente', { quando: 'comando == "corrente"' }),
];

/** Planta: caixa do rolo encostada na parede, eixo do tubo tracejado e a linha do tecido com a barra. */
const SIMBOLO = simboloPlantaMovel([['0', '-P'], ['L', '-P'], ['L', '0'], ['0', '0']], [
  linha(String(FOLGA), 'yE - 8', `L - ${FOLGA}`, 'yE - 8', true),
  linha('6', '-P', '6', '0'), linha('L - 6', '-P', 'L - 6', '0'),
  areaSuave(String(FOLGA), 'yB - bD / 2', `L - ${2 * FOLGA}`, 'bD', '3'),
]);

const FAMILIA_PERSIANA_ROLO: Familia = {
  ...comForma(nova({
    id: 'fam_persiana_rolo',
    nome: 'Persiana rolô',
    categoria: 'mobiliario',
    ifc: { classe: 'IFCFURNITURE' },
    descricao: 'Persiana rolô com tubo de alumínio, suportes com tampa, barra na ponta do tecido e comando por corrente com trava ou por motor. Tela solar, blackout ou dupla de faixas alternadas, com bandô opcional. Ao abrir, o pano sobe e o rolo engrossa. Por fora do vão, some de 10 a 20 cm de cada lado; por dentro, desconte 1 cm e fixe no teto do vão. A parede fica em y = 0.',
    hospedagem: 'parede',
    parametros: PARAMETROS,
    pecas: PECAS,
    alcas: [alca('alcaAbertura', 'abertura', ['L / 2', '-P - 10', 'zBar + 15'], 'z', 0.7, { passo: 0.05 })],
    tipos: [
      { id: 'tela_160', nome: 'Tela solar 160 × 160', valores: {} },
      { id: 'blackout_120', nome: 'Blackout 120 × 160', valores: { L: 1200, acab: 'comp_tecido_linho', abertura: 0.15 } },
      { id: 'dupla_160', nome: 'Dupla de faixas 160 × 160 com bandô', valores: { modelo: 'dupla', bando: true, acab: 'comp_tecido_linho', abertura: 0.1 } },
{ id: 'blackout_250', nome: 'Blackout 250 × 250, até o piso', valores: { L: 2500, A: 2500, P: 90, hInst: 20, acab: 'comp_tecido_algodao', abertura: 0.25, acabFerragem: 'comp_aluminio' } },
    ],
    tipoPadrao: 'tela_160',
  }), corposPersianaRolo(), [SIMBOLO]),
  verificacoes: [
    { id: 'correnteBaixa', severidade: 'aviso', condicao: 'comando == "corrente" && zC - rC < 1500', mensagem: 'Corrente a menos de 1,50 m do piso: com criança em casa, suba a trava ou use motor.' },
    { id: 'vaoRaso', severidade: 'aviso', condicao: 'bando && P < 80', mensagem: 'Com bandô, dentro do vão, conte pelo menos 10 cm de profundidade livre.' },
  ],
};

export const PERSIANAS_ROLO: Familia[] = [FAMILIA_PERSIANA_ROLO];
