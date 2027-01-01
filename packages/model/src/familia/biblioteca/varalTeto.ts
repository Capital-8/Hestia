import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { risco, simboloSuspenso, tracejado } from './eletroCoifaForma.ts';
import { comForma, corpoLivre, CROMO, FINO, MEDIO, PRETO } from './eletroFormas.ts';
import { retanguloSuave } from './moveisSimbolos.ts';
import { bloco, comprimento, derivado, enumerado, inteiro, nova } from './novosApoio.ts';
import { cordaPor, roldana, tuboReto, VARAL_CORES } from './varalApoio.ts';

/*
 * Varal de teto, nos dois modelos vendidos no Brasil. Pende do forro: z = A é o forro, y = P a parede onde a corda desce e fica presa.
 *
 * Quadro único (Secalux Nice de alumínio e Mônaco de aço, Mor 120 × 56): tubo dobrado em retângulo com seis varetas, quatro
 * abraçadeiras, quatro roldanas simples no forro, duas duplas na parede e um gancho. De ficha: 1200 × 560 com 20 a 30 mm de altura, e
 * também 1000 e 1400 de comprimento. Do guia de instalação do QuintoAndar: roldana do forro a 200 mm da parede, as duplas a 100 mm do
 * forro e 50 mm de cada lado do centro, o gancho a 1500 mm do piso e o varal recolhido a 100 mm do forro.
 *
 * Varetas individuais (Secalux Prático 1200 × 560, seis varetas; Maxeb, cinco varetas de 1200 em 380): duas travessas no forro com uma
 * roldana por vareta; cada vareta sobe e desce sozinha e a corda dela vai à régua de ganchos da parede.
 * ESTIMATIVA, pelas fotos: bitolas (tubo 20, vareta 8 e 13, corda 4), raio do quadro, lugar das abraçadeiras, forma das roldanas.
 */

type Ex = string;
const QUADRO = 'modelo == "quadro"';
const INDIVIDUAL = 'modelo == "individual"';
const PLASTICO = 'comp_pvc_branco_fosco';
const CX = 'L / 2';
/** Eixo da roda das roldanas do forro em cada modelo. */
const ZR = '(A - 40)';
const ZI = '(A - 72)';
const D = 20;
/** Eixo do tubo, para dentro do contorno: sobra lugar para a capa das pontas e a abraçadeira. */
const E0 = 14;
/** Abraçadeiras e roldanas do quadro: duas por lado comprido. */
/** Cópia ímpar fica à esquerda. */
const IMPAR: Ex = '(i - 2 * floor(i / 2) == 1)';
const X_PRESO: Ex = `(${IMPAR} ? L * 0.16 : L * 0.84)`;
const Y_PRESO: Ex = `(i <= 2 ? ${E0} : B - ${E0})`;
const ZG = '60';

function modeloQuadro(): Corpo[] {
  const q = { quando: QUADRO };
  const quatro = { ...q, repetir: '4' };
  const canto = (x: Ex, y: Ex): Ponto3 => [x, y, 'zV'];
  return [
    corpoLivre('quadro', 'Quadro de tubo dobrado', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: String(D), segmentos: '20' },
      caminho: { fechado: true, pontos: [canto(`L - ${E0}`, `${E0}`), canto(`L - ${E0}`, `B - ${E0}`), canto(`${E0}`, `B - ${E0}`), canto(`${E0}`, `${E0}`)], raios: ['60', '60', '60', '60'], segmentosPorCurva: '8' },
    }, ['0', '0', '0'], 'estrutura', undefined, q),
    tuboReto('varetaQuadro', 'Varetas do quadro', 'x', `${E0}`, 'B * i / (nv + 1)', 'zV', `L - ${2 * E0}`, '8', 'estrutura', { ...q, repetir: 'nv' }),
    // Capa de plástico nas duas pontas, como na versão de alumínio.
    tuboReto('capa', 'Capa plástica da ponta', 'y', `i == 1 ? ${E0} : L - ${E0}`, '72', 'zV', 'B - 144', `${D + 3}`, PRETO, { quando: `${QUADRO} && estrutura == "comp_aluminio"`, repetir: '2' }, '20'),
    corpoLivre('abracadeira', 'Abraçadeira', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: '28', diametroInterno: '19.6', segmentos: '20' }, comprimento: '16', arredondarArestas: '1' }, [`${X_PRESO} - 8`, Y_PRESO, 'zV'], PLASTICO, ['0', '90', '0'], { ...MEDIO, ...quatro }),
    corpoLivre('abracadeiraOlhal', 'Abraçadeira: olhal da corda', { tipo: 'transicao', perfilA: { tipo: 'retangulo', largura: '14', altura: '18', raioCanto: '3' }, perfilB: { tipo: 'retangulo', largura: '8', altura: '8', raioCanto: '3' }, comprimento: '22' }, [X_PRESO, Y_PRESO, 'zV + 12'], PLASTICO, undefined, { ...MEDIO, ...quatro }),
    ...roldana('roldanaTeto', 'Roldana simples do forro', X_PRESO, Y_PRESO, 'A', ZR, 12, '90', quatro),
    // Cada corda sobe da abraçadeira, dobra na roldana do forro e cruza até a roldana dupla da parede; dali desce ao gancho.
    cordaPor('corda', 'Cordas', [[X_PRESO, Y_PRESO, 'zV + 32'], [X_PRESO, Y_PRESO, ZR], [`${CX} + (${IMPAR} ? 0 - 50 : 50)`, 'P - 30', 'A - 128'], [`${CX} + (${IMPAR} ? 0 - 5 : 5)`, 'P - 24', ZG], [`${CX} + (${IMPAR} ? 0 - 12 : 12) + (i <= 2 ? 0 - 5 : 5)`, 'P - 22', '4']], quatro),
    ...roldana('roldanaParede', 'Roldana dupla da parede', `${CX} + (i == 1 ? 0 - 50 : 50)`, 'P - 30', 'A - 100', 'A - 126', 22, '90', { ...q, repetir: '2' }),
    corpoLivre('ganchoParedeBase', 'Roldana da parede: gancho com bucha', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '5', segmentos: '10' }, comprimento: '31' }, [`${CX} + (i == 1 ? 0 - 50 : 50)`, 'P', 'A - 101'], CROMO, ['90', '0', '0'], { ...MEDIO, ...q, repetir: '2' }),
    corpoLivre('ganchoCorda', 'Gancho de amarrar a corda', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '6', segmentos: '10' },
      caminho: { pontos: [[CX, 'P', `${ZG} + 4`], [CX, 'P - 40', `${ZG} + 4`], [CX, 'P - 40', `${ZG} + 26`]], raios: ['10'], segmentosPorCurva: '5' },
    }, ['0', '0', '0'], CROMO, undefined, q),
  ];
}

/** Vareta i do modelo individual: afastamento e altura. */
const Y_VARETA: Ex = '(24 + (B - 48) * (i - 1) / (nv - 1))';
const Z_VARETA: Ex = '(posicao == "escada" ? A - 190 - (A - 190 - zV) * (i - 1) / (nv - 1) : zV)';
const X_ROLDANA = 30;

function modeloIndividual(): Corpo[] {
  const q = { quando: INDIVIDUAL };
  const cada = { ...q, repetir: 'nv' };
  const xRegua: Ex = `(L - 30 - 14 * (nv - i))`;
  return [
    ...([['E', `${X_ROLDANA}`], ['D', `L - ${X_ROLDANA}`]] as const).flatMap(([s, x]): Corpo[] => [
      corpoLivre(`travessa${s}`, 'Travessa do forro', { tipo: 'extrusao', perfil: { tipo: 'perfilU', altura: '22', largura: '30', almaEsp: '1.5', mesaEsp: '1.5' }, comprimento: 'B' }, [x, '0', 'A - 15'], 'estruturaSuporte', ['-90', '90', '0'], q),
      corpoLivre(`travessaParaf${s}`, 'Travessa: parafusos', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '12' }, comprimento: '3', arredondarArestas: '1' }, [x, 'B * (i == 1 ? 0.07 : 0.93)', 'A - 4.5'], CROMO, undefined, { ...FINO, ...q, repetir: '2' }),
      ...roldana(`roldana${s}`, 'Roldana da vareta', x, Y_VARETA, 'A - 28', ZI, 12, '90', cada),
      cordaPor(`cordaVareta${s}`, 'Corda da vareta', [[x, Y_VARETA, `${Z_VARETA} + 5`], [x, Y_VARETA, ZI]], cada),
    ]),
    tuboReto('vareta', 'Vareta individual', 'x', '10', Y_VARETA, Z_VARETA, 'L - 20', '13', 'estrutura', cada, '16'),
    ...([['E', '0'], ['D', 'L - 18']] as const).map(([s, x]) => corpoLivre(`ponteira${s}`, 'Vareta: ponteira', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '17', segmentos: '12' }, comprimento: '18', arredondarArestas: '4' }, [x, Y_VARETA, Z_VARETA], PLASTICO, ['0', '90', '0'], { ...MEDIO, ...cada })),
    // A corda da ponta esquerda atravessa por cima até a travessa direita e as duas descem juntas à régua da parede.
    cordaPor('cordaTravessia', 'Corda de comando', [[`${X_ROLDANA}`, Y_VARETA, ZI], [`L - ${X_ROLDANA}`, Y_VARETA, ZI], [xRegua, 'P - 14', ZG], [xRegua, 'P - 14', '18']], cada),
    corpoLivre('regua', 'Régua de ganchos da parede', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '14 * nv + 24', altura: '22', raioCanto: '5' }, comprimento: '5', arredondarArestas: '1' }, ['L - 30 - 7 * (nv - 1)', 'P', ZG], PLASTICO, ['90', '0', '0'], q),
    corpoLivre('reguaGancho', 'Régua: ganchos', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '8', altura: '12' }, comprimento: '13', chanfrarArestas: '1' }, [xRegua, 'P - 4', ZG], PLASTICO, ['90', '0', '0'], { ...MEDIO, ...cada }),
    corpoLivre('puxadorCorda', 'Corda: puxador da ponta', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '10' }, comprimento: '20', chanfrarArestas: '2' }, [xRegua, 'P - 14', '0'], PLASTICO, undefined, { ...MEDIO, ...cada }),
  ];
}

/** Planta: tudo tracejado, porque o varal fica acima do corte. Varetas, contorno e a descida da corda na parede. */
function simbolos(): Simbolo2D[] {
  const vareta = (k: number): Primitivo2D => risco(['10', `B * min(${k}, nv) / (nv + 1)`], ['L - 10', `B * min(${k}, nv) / (nv + 1)`]);
  const solta = (k: number): Primitivo2D => risco(['0', `24 + (B - 48) * (min(${k}, nv) - 1) / (nv - 1)`], ['L', `24 + (B - 48) * (min(${k}, nv) - 1) / (nv - 1)`]);
  const ks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const base = simboloSuspenso([]);
  return [
    { ...base, quando: QUADRO, primitivos: [tracejado(retanguloSuave('0', '0', 'L', 'B', '60')), ...ks.map(vareta), risco([CX, 'B'], [CX, 'P - 40']), { tipo: 'circulo', centro: [CX, 'P - 20'], raio: '20' }] },
    { ...base, id: 'plantaIndividual', nome: 'Planta, varetas individuais', quando: INDIVIDUAL, primitivos: [...ks.map(solta), ...['20', 'L - 40'].map((x) => tracejado([[x, '0'], [`${x} + 20`, '0'], [`${x} + 20`, 'B'], [x, 'B']])), tracejado([['L - 42 - 14 * (nv - 1)', 'P - 18'], ['L - 18', 'P - 18'], ['L - 18', 'P'], ['L - 42 - 14 * (nv - 1)', 'P']])] },
  ];
}

export const FAMILIA_VARAL_TETO: Familia = {
  ...comForma(nova({
    id: 'fam_varal_teto',
    nome: 'Varal de teto',
    categoria: 'mobiliario',
    descricao: 'Varal preso no forro, com cordas e roldanas: quadro único de tubo com varetas ou varetas individuais, cada uma com a sua corda. Recolhido junto ao forro, baixado na altura escolhida ou em escada. A corda desce na parede de trás. Nominal 1,20 × 0,56 m.',
    parametros: [
      comprimento('L', 'Comprimento das varetas', 1200, 800, 1600, 10),
      comprimento('P', 'Profundidade até a parede da corda', 760, 480, 1100, 10),
      comprimento('A', 'Altura do conjunto (do forro ao gancho da corda)', 1100, 700, 1800, 10),
      comprimento('largura', 'Largura do varal', 560, 380, 700, 10),
      enumerado('modelo', 'Modelo', 'quadro', [['quadro', 'Quadro único'], ['individual', 'Varetas individuais']], 'tipo'),
      enumerado('posicao', 'Posição', 'baixado', [['recolhido', 'Recolhido junto ao forro'], ['baixado', 'Baixado'], ['escada', 'Em escada (varetas individuais)']]),
      comprimento('descida', 'Altura das varetas: descida a partir do forro', 800, 150, 1750, 10),
      inteiro('nv', 'Varetas', 6, 4, 10),
      enumerado('estrutura', 'Acabamento das varetas', 'comp_aluminio', VARAL_CORES),
      derivado('B', 'Largura que cabe até a parede', 'min(largura, P - 60)'),
      derivado('zV', 'Altura das varetas na família', `posicao == "recolhido" ? A - (modelo == "quadro" ? 100 : 125) : max(20, A - descida)`),
      { id: 'estruturaSuporte', nome: 'Acabamento das travessas', tipo: 'enum', escopo: 'instancia', padrao: 'comp_branco', grupo: 'Construção', opcoes: VARAL_CORES.map(([valor, rotulo]) => ({ valor, rotulo })) },
    ],
    pecas: [bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', 'mat_metal', { detalhe3d: ['grosso'] })],
    ferragens: [],
    tipos: [
      { id: 'quadro120', nome: 'Quadro único de alumínio (1200 × 560)', valores: { L: 1200, largura: 560, P: 760, modelo: 'quadro', nv: 6, estrutura: 'comp_aluminio' } },
      { id: 'quadro100', nome: 'Quadro único de aço branco (1000 × 560)', valores: { L: 1000, largura: 560, P: 760, modelo: 'quadro', nv: 6, estrutura: 'comp_branco' } },
      { id: 'quadro140', nome: 'Quadro único de aço branco (1400 × 560)', valores: { L: 1400, largura: 560, P: 760, modelo: 'quadro', nv: 6, estrutura: 'comp_branco' } },
      { id: 'individual6', nome: 'Seis varetas individuais (1200 × 560)', valores: { L: 1200, largura: 560, P: 620, modelo: 'individual', nv: 6, estrutura: 'comp_branco' } },
      { id: 'individual5', nome: 'Cinco varetas individuais (1200 × 380)', valores: { L: 1200, largura: 380, P: 480, modelo: 'individual', nv: 5, estrutura: 'comp_branco' } },
    ],
    tipoPadrao: 'quadro120',
  }), [...modeloQuadro(), ...modeloIndividual()], simbolos()),
  montagemTeto: { modo: 'pendurada' },
};
