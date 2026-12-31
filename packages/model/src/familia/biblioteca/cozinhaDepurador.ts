import type { Familia } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { filtros, LUZ_ACESA, MODULOS, risco, simboloSuspenso, tracejado } from './eletroCoifaForma.ts';
import { acabamentoEletro, CINZA, comForma, disco, FINO, frente, gabinete, MEDIO, moldura, PRETO } from './eletroFormas.ts';
import { carcaca } from './eletroFrioApoio.ts';
import { retanguloSuave } from './moveisSimbolos.ts';
import { bloco, comprimento, nova, placaY } from './novosApoio.ts';

/*
 * Depurador de ar slim, de parede ou sob armário, com a aparência do Suggar Slim DI60BIBR: gabinete baixo de chapa dobrada, frente lisa
 * com três botões, face de baixo inclinada até a parede com os filtros e a lâmpada, e rasgos de saída do ar em cima. Não há duto.
 * De ficha técnica: 600 ou 800 × 480 × 85 mm. Altura da frente, botões, rasgos e módulos do filtro são estimativas pela foto.
 */

const IN = 'mat_metal';
const EL = 'mat_eletro';
const PR = 'mat_preto';

/** Altura da frente, começo dos filtros e queda do fundo: a face de baixo desce da frente até a parede. */
const HF = '(A * 0.54)';
const Y_GAB = '30';
const Y_FILTRO = `(${Y_GAB} + 34)`;
const CAI = `(A - ${HF} - 10)`;
const GIRO = `-atan(${CAI} / P)`;
/** Cota da face de baixo na profundidade `y`. */
const baixo = (y: string): string => `A - ${HF} - ${CAI} * (${y}) / P`;

/** Encosta uma peça na face de baixo inclinada: a cota dela passa a contar dessa face e ela gira junto. */
const naInclinada = (c: Corpo): Corpo => {
  const [x, y, z] = c.quadro!.origem;
  return { ...c, quadro: { origem: [x, y, `${baixo(y)} + (${z})`], rotacao: [GIRO, '0', '0'] } };
};

function corposDepurador(): Corpo[] {
  const xc = 'L * 0.64';
  const zc = `A - ${HF} * 0.5`;
  return [
    carcaca('gabinete', 'Gabinete de chapa dobrada', '0', 'L', [
      ['1', `A - ${HF}`], ['P', '10'], ['P', 'A * 0.62'], ['P * 0.62', 'A - 0.6'], ['1', 'A - 0.6'],
    ], '3', '1.2', 'acab'),
    // Comando na frente: plaqueta com três botões (duas velocidades e luz) e a marca de cada um.
    moldura('comando', 'Plaqueta do comando', `${xc} - 44`, `${zc} - 11`, '88', '22', '1', '1.4', '0.8', '2', '0', CINZA, MEDIO),
    disco('botao', 'Botão', `${xc} - 56 + 28 * i`, `${zc} - 1.5`, '1.4', '11', '1.4', '0.5', PRETO, { ...MEDIO, repetir: '3' }),
    frente('botaoMarca', 'Botão: marca', `${xc} - 57.5 + 28 * i`, `${zc} + 6`, '3', '2', '1.3', '0.5', '0', '0', PRETO, { ...FINO, repetir: '3' }),
    // Saída do ar por rasgos em cima, perto da frente.
    gabinete('saidaAr', 'Saída de ar: rasgo', 'L * 0.24 + L * 0.52 * (i - 1) / 26', '34', 'A - 1.4', 'L * 0.012', '26', '1.4', '0', '0', PRETO, { ...FINO, repetir: '26' }),
    ...[
      ...filtros('18', Y_FILTRO, '-7', 'L - 36', `P - ${Y_FILTRO} - 16`, false),
      gabinete('lampadaAro', 'Lâmpada: aro', 'L / 2 - 96', '20', '-3', '192', '32', '6', '14', '1.5', CINZA),
      gabinete('lampada', 'Lâmpada: lente', 'L / 2 - 90', '25', '-4.6', '180', '22', '6', '10', '1.5', LUZ_ACESA),
    ].map(naInclinada),
  ];
}

/** Planta tracejada (fica acima do corte): linha do visor e divisão dos filtros. */
const simbolosDepurador = (): Simbolo2D[] => [
  simboloSuspenso([
    risco(['0', Y_GAB], ['L', Y_GAB]),
    tracejado(retanguloSuave('18', Y_FILTRO, 'L - 36', `P - ${Y_FILTRO} - 16`, '4')),
    risco([`18 + (L - 36) / ${MODULOS}`, Y_FILTRO], [`18 + (L - 36) / ${MODULOS}`, 'P - 16']),
    risco([`L - 18 - (L - 36) / ${MODULOS}`, Y_FILTRO], [`L - 18 - (L - 36) / ${MODULOS}`, 'P - 16']),
  ]),
];

export const FAMILIA_DEPURADOR: Familia = comForma(nova({
  id: 'fam_depurador',
  nome: 'Depurador de ar',
  categoria: 'equipamento',
  ifc: { classe: 'IFCELECTRICAPPLIANCE' },
  descricao: 'Depurador de ar slim, de parede ou sob armário, com frente de três botões, filtros metálicos e lâmpada embaixo e saída do ar em cima. Recircula o ar da cozinha, sem duto para fora. Nominal 0,60 ou 0,80 × 0,48 × 0,085 m; a base fica de 0,65 a 0,80 m acima do fogão.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Largura', 600, 600, 800),
    comprimento('A', 'Altura', 85, 80, 150, 5),
    comprimento('P', 'Profundidade', 480, 450, 500),
    acabamentoEletro(),
  ],
  pecas: [
    bloco('filtro', 'Filtro metálico', '18', '30', '0', 'L - 36', 'P - 48', '8', IN),
    bloco('corpo', 'Gabinete', '0', '30', '8', 'L', 'P - 30', 'A - 8', EL),
    placaY('visor', 'Frente com comandos', 'painel', '0', '0', '0', 'L', 'A - 32', '30', EL),
    placaY('grade', 'Grade de saída do ar', 'painel', '0', '20', 'A - 32', 'L', '32', '10', PR),
  ],
  ferragens: [],
  tipos: [
    { id: 'depurador60', nome: 'Depurador slim 60 cm (600 × 480 × 85)', valores: { L: 600, P: 480, A: 85 } },
    { id: 'depurador80', nome: 'Depurador slim 80 cm (800 × 480 × 85)', valores: { L: 800, P: 480, A: 85 } },
  ],
  tipoPadrao: 'depurador60',
}), corposDepurador(), simbolosDepurador());

export const DEPURADORES: Familia[] = [FAMILIA_DEPURADOR];
