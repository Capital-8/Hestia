import type { Corpo, FormaCorpo, Laco, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { BRANCO, CINZA, FINO, GRAFITE, MEDIO, PRETO, corpoLivre, gabinete, perfilDeFrente } from './eletroFormas.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Condensadora de split com descarga frontal, montada como na fábrica: bandeja de chapa sobre dois pés dobrados, serpentina em L
 * atrás e na lateral esquerda, motor e hélice de 3 pás no túnel, frente estampada com a boca repuxada, grade de arame, lateral
 * direita com a tampa dos bornes e as válvulas de serviço, e o tampo de chapa por cima. O gabinete vai de x = 1 a `XD`; a faixa
 * até L é das válvulas. A base fica em hInst; calços e mão-francesa são os únicos corpos fora da caixa L × P × A.
 */

const GALV = 'comp_aco_galv';
const LATAO = 'comp_latao';
const COBRE = 'comp_cobre';

/** Lateral direita do gabinete e faces da frente (chapa) e de trás. */
const XD = '(L - 48)';
const YF = '16';
const YT = '(P - 10)';
/** Hélice: diâmetro da boca e centro (deslocado para a esquerda, porque o compressor fica à direita). */
const D = '(min(A - 112, (L - 48) * 0.665))';
const CX = `(${D} / 2 + 34)`;
const CZ = '(hInst + 26 + (A - 42) / 2)';
/** Tubo de gás típico por capacidade (3/8", 1/2" e, de 24.000 BTU/h em diante, 5/8"). CONFERIR no manual: há 24.000 com 1/2". */
export const GAS_CONDENSADORA = 'capacidade < 12000 ? 9.52 : (capacidade < 24000 ? 12.7 : 15.88)';
/** Altura das duas válvulas a partir da base; as ligações da família usam as mesmas. */
export const VALVULA = { y: 'P * 0.56', zLiquido: 'hInst + 168', zGas: 'hInst + 102' } as const;

const DE_FRENTE: Ponto3 = ['90', '0', '0'];
const EM_X: Ponto3 = ['90', '0', '90'];
const z = (h: string | number): string => `hInst + ${h}`;
const cilindro = (d: string, comprimento: string, segmentos = '24', aresta = '0'): FormaCorpo => ({ tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos }, comprimento, arredondarArestas: aresta });
/** Sextavado (porca, cabeça de parafuso) de `d` entre quinas. */
const sextavado = (d: string, comprimento: string, aresta = '0'): FormaCorpo => ({
  tipo: 'extrusao', comprimento, arredondarArestas: aresta,
  perfil: { tipo: 'poligono', pontos: ([[0.5, 0], [0.25, 0.433], [-0.25, 0.433], [-0.5, 0], [-0.25, -0.433], [0.25, -0.433]] as const).map(([u, v]): Ponto2 => [`(${d}) * ${u}`, `(${d}) * ${v}`]) },
});
const deitadoEmX = (id: string, nome: string, x: string, zc: string, d: string, comp: string, material: string, seg = '24'): Corpo =>
  corpoLivre(id, nome, cilindro(d, comp, seg), [x, VALVULA.y, zc], material, EM_X, MEDIO);

/** Pá da hélice vista de frente, em fração do raio: foice larga, com o bordo de ataque avançado na ponta. */
const PA: Ponto2[] = ([[-0.13, 0.12], [-0.3, 0.32], [-0.42, 0.6], [-0.4, 0.84], [-0.16, 0.93], [0.12, 0.94], [0.36, 0.86], [0.27, 0.64], [0.2, 0.38], [0.13, 0.12]] as const)
  .map(([u, v]): Ponto2 => [`${D} * ${u / 2}`, `${D} * ${v / 2}`]);

/** Pé de chapa dobrada (perfil y, z): aba no piso, subida até a bandeja, trecho por baixo dela e a mesma dobra atrás. */
const PE: Laco = {
  tipo: 'pontos',
  curva: false,
  pontos: [
    ['1', '0'], ['27', '0'], ['33', '21'], ['P - 33', '21'], ['P - 27', '0'], ['P - 1', '0'],
    ['P - 1', '3'], ['P - 25', '3'], ['P - 31', '24'], ['31', '24'], ['25', '3'], ['1', '3'],
  ],
};
const X_PES = ['L * 0.13', `${XD} - L * 0.13`] as const;

const corposPes = (): Corpo[] => X_PES.flatMap((x, k) => [
  corpoLivre(`pe${k}`, 'Pé de chapa dobrada', { tipo: 'extrusao', perfil: { tipo: 'contorno', externo: PE }, comprimento: '46' }, [`${x} - 23`, '0', 'hInst'], GALV, EM_X),
  ...(['13', 'P - 13'].flatMap((y, j) => [
    corpoLivre(`arruela${k}${j}`, 'Arruela do parafuso do pé', cilindro('19', '1.6', '18'), [x, y, z(2.6)], GALV, undefined, FINO),
    corpoLivre(`parafuso${k}${j}`, 'Parafuso do pé', sextavado('12', '6'), [x, y, z(4)], GALV, undefined, FINO),
  ])),
]);

/** Fora da caixa nominal, de z = 0 (piso) a hInst: calço de borracha sob cada pé ou mão-francesa chumbada na parede atrás. */
const corposApoio = (): Corpo[] => X_PES.flatMap((x, k) => {
  const piso = { quando: 'apoio == "piso" && hInst > 12' };
  const mao = { quando: 'apoio == "mao_francesa"' };
  const yParede = 'P + afast';
  const queda = 'max(70, min(360, hInst - 10))';
  return [
    gabinete(`calco${k}`, 'Calço de borracha', `${x} - 32`, '4', '0', '64', 'P - 8', 'hInst - 0.5', '6', '4', PRETO, piso),
    corpoLivre(`braco${k}`, 'Mão-francesa: braço', { tipo: 'extrusao', perfil: { tipo: 'perfilL', abaA: '40', abaB: '40', esp: '4' }, comprimento: `${yParede} - 6` }, [x, yParede, z(-20.5)], GALV, ['90', '0', '0'], mao),
    corpoLivre(`montante${k}`, 'Mão-francesa: montante na parede', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '40', altura: '5', raioCanto: '1' }, comprimento: queda }, [x, `${yParede} - 3`, `hInst - (${queda})`], GALV, undefined, mao),
    corpoLivre(`escora${k}`, 'Mão-francesa: escora', {
      tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '26', altura: '5' }, caminho: { pontos: [[x, `${yParede} - 5`, `hInst - (${queda}) + 26`], [x, 'P * 0.32', z(-24)]] },
    }, ['0', '0', '0'], GALV, undefined, mao),
    corpoLivre(`chumbador${k}`, 'Mão-francesa: chumbador', sextavado('16', '9'), [x, `${yParede} - 4`, `hInst - (${queda}) * (i == 1 ? 0.2 : 0.88)`], GALV, DE_FRENTE, { ...mao, ...FINO, repetir: '2' }),
  ];
});

/**
 * Aletas do trocador vistas de cima: chapa plissada de `n` dobras fundas ao longo de `w`, um único sólido corrido na vertical.
 * Dobra em vez de lâmina solta porque são mais de cem: assim custa um corpo leve e o olho lê a mesma trama fina.
 */
const plissado = (n: number, w: string): Perfil => ({
  tipo: 'poligono',
  pontos: [['0', '-1'], [w, '-1'], ...Array.from({ length: 2 * n - 1 }, (_, k): Ponto2 => [`(${w}) * ${2 * n - 1 - k} / ${2 * n}`, k % 2 === 0 ? '7' : '0'])],
});

/** Serpentina em L: bloco escuro (fundo das aletas), aletas de alumínio por fora e a tela de arame que as protege. */
const corposSerpentina = (): Corpo[] => [
  gabinete('serpentina', 'Serpentina: miolo', '22', `${YT} - 26`, z(56), `${XD} - 60`, '18', 'A - 78', '1', '0', GRAFITE),
  gabinete('serpentinaLado', 'Serpentina: miolo da lateral', '8', '46', z(56), '16', `${YT} - 72`, 'A - 78', '1', '0', GRAFITE),
  gabinete('serpentinaCabecas', 'Serpentina: chapa das curvas', `${XD} - 60`, `${YT} - 26`, z(56), '12', '23', 'A - 78', '1', '0', GALV),
  corpoLivre('aletas', 'Aletas do trocador (atrás)', { tipo: 'extrusao', perfil: plissado(110, `${XD} - 82`), comprimento: 'A - 78' }, ['22', `${YT} - 9`, z(56)], 'comp_aluminio', undefined, MEDIO),
  corpoLivre('aletasLado', 'Aletas do trocador (lateral)', { tipo: 'extrusao', perfil: plissado(34, `${YT} - 74`), comprimento: 'A - 78' }, ['9', '47', z(56)], 'comp_aluminio', ['0', '0', '90'], MEDIO),
  corpoLivre('telaH', 'Tela de proteção: arame horizontal', cilindro('2.6', `${XD} - 62`, '8'), ['12', `${YT} + 1`, z('56 + (A - 78) * i / (n + 1)')], BRANCO, EM_X, { ...FINO, repetir: 'round((A - 78) / 55)' }),
  corpoLivre('telaV', 'Tela de proteção: arame vertical', cilindro('2.6', 'A - 66', '8'), [`14 + (${XD} - 66) * i / (n + 1)`, `${YT} + 2.6`, z(50)], BRANCO, undefined, { ...FINO, repetir: 'round(L / 110)' }),
];

/** Chapas: bandeja, colunas, lateral das válvulas, frente estampada com a boca e o tampo de abas dobradas. */
const corposGabinete = (): Corpo[] => [
  gabinete('bandeja', 'Bandeja da base', '2', `${YF} + 1`, z(23), `${XD} - 3`, `${YT} - ${YF} - 1`, '34', '9', '2.5', BRANCO),
  corpoLivre('dreno', 'Bico do dreno', cilindro('18', '18', '20'), ['L * 0.36', 'P * 0.55', z(6)], PRETO, undefined, FINO),
  gabinete('colunaE', 'Coluna traseira esquerda', '1.5', `${YT} - 28`, z(54), '22', '28', 'A - 74', '3', '0', BRANCO),
  gabinete('colunaF', 'Retorno da frente (lateral esquerda)', '1.5', '26', z(54), '3', '24', 'A - 74', '1', '0', BRANCO),
  gabinete('painelD', 'Painel lateral direito', `${XD} - 4`, '40', z(54), '3', `${YT} - 40`, 'A - 74', '1', '0', BRANCO),
  gabinete('painelTD', 'Retorno traseiro do painel direito', `${XD} - 48`, `${YT} - 3`, z(54), '46', '3', 'A - 74', '1', '0', BRANCO),
  gabinete('divisoria', 'Divisória do compressor', `${CX} + ${D} / 2 + 20`, '32', z(56), '2', `${YT} - 60`, 'A - 78', '0', '0', GALV, FINO),
  gabinete('fundo', 'Chapa atrás da frente', `${CX} + ${D} / 2 + 24`, '30', z(56), `${XD} - ${CX} - ${D} / 2 - 32`, '2', 'A - 78', '0', '0', GALV, FINO),
  perfilDeFrente('frente', 'Frente de chapa estampada', {
    tipo: 'contorno', externo: { tipo: 'retangulo', centro: [`${XD} / 2 - 12`, z('26 + (A - 42) / 2')], largura: `${XD} - 26`, altura: 'A - 42', raio: '8' },
    furos: [{ tipo: 'circulo', centro: [CX, CZ], diametro: `${D} + 8`, segmentos: '72' }],
  }, '0', '0', '30', '14', '4', BRANCO),
  // O painel de serviço dobra a quina: 1,5 mm de folga até a frente, a junta que se vê no aparelho.
  gabinete('quinaD', 'Painel de serviço (quina direita)', `${XD} - 23.5`, YF, z(26), '23.5', '40', 'A - 42', '8', '2', BRANCO),
  gabinete('tampo', 'Tampo de chapa com abas', '0.5', `${YF} - 2`, z('A - 20'), `${XD}`, `${YT} - ${YF} + 4`, '20', '10', '4', BRANCO),

  // Boca repuxada: rebordo de 7 mm para fora da chapa e o túnel que leva o ar até a hélice.
  corpoLivre('boca', 'Boca repuxada (aro e túnel)', {
    tipo: 'revolucao', angulo: '360', segmentos: '64',
    perfil: { tipo: 'poligono', pontos: [[`${D} / 2`, '-52'], [`${D} / 2`, '2'], [`${D} / 2 + 2`, '5'], [`${D} / 2 + 6`, '6.5'], [`${D} / 2 + 11`, '6'], [`${D} / 2 + 16`, '3'], [`${D} / 2 + 18`, '-1'], [`${D} / 2 + 3`, '-1'], [`${D} / 2 + 2.4`, '-52']] },
  }, [CX, YF, CZ], BRANCO, DE_FRENTE),
  // Vincos horizontais do painel de serviço, à direita da hélice, e os parafusos da frente.
  corpoLivre('vinco', 'Vinco estampado', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['1', '-5'], ['-1', '-3.4'], ['-2', '-1.2'], ['-2', '1.2'], ['-1', '3.4'], ['1', '5']] }, comprimento: `${XD} - ${CX} - ${D} / 2 - 66`, chanfrarArestas: '1.6' },
    [`${CX} + ${D} / 2 + 28`, YF, `${z('A * 0.36')} + (i - 1) * 17`], BRANCO, EM_X, { ...MEDIO, repetir: '6' }),
  ...([['14', '38'], ['14', 'A - 30'], [`${XD} - 38`, '38'], [`${XD} - 38`, 'A - 30']] as const).map(([x, h], k) =>
    corpoLivre(`parafusoFrente${k}`, 'Parafuso da frente', cilindro('9', '3', '16'), [x, `${YF} + 1`, z(h)], CINZA, DE_FRENTE, FINO)),
];

/** Hélice axial de 3 pás com cubo, motor e suporte. As pás são inclinadas 24° e torcidas (a ponta ataca menos o ar que a raiz). */
const corposHelice = (): Corpo[] => [
  corpoLivre('pa', 'Pá da hélice', { tipo: 'extrusao', perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: PA, cantos: [0, 9] } }, comprimento: '3.4' }, [CX, '62', CZ], CINZA, ['90', '0', `min(24, 15000 / ${D})`],
    { ...MEDIO, matriz: { tipo: 'circular', quantidade: '3', eixo: 'y', centro: [CX, '62', CZ] } }),
  corpoLivre('cubo', 'Cubo da hélice', cilindro(`${D} * 0.2`, '46', '32', '5'), [CX, '84', CZ], CINZA, DE_FRENTE),
  corpoLivre('motor', 'Motor do ventilador', cilindro(`${D} * 0.23`, `max(24, ${YT} - 122)`, '32', '4'), [CX, `${YT} - 34`, CZ], GALV, DE_FRENTE, MEDIO),
  gabinete('suporteMotor', 'Suporte do motor', `${CX} + (i == 1 ? -46 : 34)`, `${YT} - 36`, z(56), '12', '8', 'A - 78', '1', '0', GALV, { ...MEDIO, repetir: '2' }),
];

/** Seção do arame dos anéis: losango de 2,8 mm (a essa grossura lê como redondo, e os anéis ficam leves). */
const ARAME: Ponto2[] = [['0', '0'], ['1.4', '-1.4'], ['2.8', '0'], ['1.4', '1.4']];

/** Grade de arame da frente: anéis soldados sobre os raios, levemente abaulada, com o disco central liso. */
const corposGrade = (): Corpo[] => {
  const recuo = (f: string): string => `9 - 7 * (1 - (${f}) * (${f}))`;
  return [
    corpoLivre('anelGrade', 'Grade: anel de arame', { tipo: 'revolucao', angulo: '360', segmentos: '40', perfil: { tipo: 'poligono', pontos: ARAME }, afastamento: `${D} / 2 * (0.2 + 0.79 * i / n)` },
      [CX, recuo('0.2 + 0.79 * i / n'), CZ], BRANCO, DE_FRENTE, { ...MEDIO, repetir: `round(${D} / 31)` }),
    corpoLivre('raioGrade', 'Grade: raio de arame', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '3.4', segmentos: '8' },
      caminho: { suave: true, segmentosPorCurva: '3', pontos: [['0', recuo('0.16'), `${D} * 0.08`], ['0', recuo('0.6'), `${D} * 0.3`], ['0', recuo('1'), `${D} / 2 + 4`], ['0', '12.5', `${D} / 2 + 9`]].map(([x, y, h]): Ponto3 => [`${CX} + ${x}`, `${y} + 2.4`, `${CZ} + ${h}`]) },
    }, ['0', '0', '0'], BRANCO, undefined, { ...MEDIO, matriz: { tipo: 'circular', quantidade: '8', eixo: 'y', centro: [CX, '0', CZ] } }),
    corpoLivre('discoGrade', 'Grade: disco central', cilindro(`${D} * 0.2`, '4', '40', '1.6'), [CX, '6', CZ], BRANCO, DE_FRENTE, MEDIO),
  ];
};

/** Uma válvula de serviço de latão: corpo, haste com tampa sextavada, tomada de pressão, porca de flange e o toco de cobre até L. */
const valvula = (id: string, nome: string, zc: string, dTubo: string, corpo: string, porca: string): Corpo[] => [
  deitadoEmX(`${id}Corpo`, `${nome}: corpo`, `${XD} + 1`, zc, corpo, '22', LATAO),
  corpoLivre(`${id}Haste`, `${nome}: tampa da haste`, sextavado(porca, '30', '1.4'), [`${XD} + 13`, VALVULA.y, zc], LATAO, DE_FRENTE, MEDIO),
  corpoLivre(`${id}Tomada`, `${nome}: tomada de serviço`, cilindro('9', '24', '16'), [`${XD} + 13`, VALVULA.y, `${zc} + 4`], LATAO, undefined, FINO),
  corpoLivre(`${id}TampaTomada`, `${nome}: tampa da tomada`, sextavado('12', '9'), [`${XD} + 13`, VALVULA.y, `${zc} + 22`], LATAO, undefined, FINO),
  corpoLivre(`${id}Porca`, `${nome}: porca de flange`, sextavado(porca, '15', '1.4'), [`${XD} + 24`, VALVULA.y, zc], LATAO, EM_X, MEDIO),
  deitadoEmX(id, `${nome}: tubo de cobre`, `${XD} + 24`, zc, dTubo, '24', COBRE, '20'),
];

/** Lateral direita: tampa plástica dos bornes com pega, chapa e válvulas embaixo, pega rebaixada e etiqueta sem marca. */
const corposLateral = (): Corpo[] => [
  gabinete('tampaBornes', 'Tampa dos bornes elétricos', `${XD} - 6`, 'P * 0.34', z(214), '40', 'P * 0.44', 'A - 214 - 84', '12', '5', BRANCO),
  gabinete('pegaTampa', 'Tampa dos bornes: pega', `${XD} + 26`, 'P * 0.34 + 14', z('A - 130'), '8.8', 'P * 0.44 - 28', '20', '4', '0', CINZA, FINO),
  corpoLivre('parafusoTampa', 'Tampa dos bornes: parafuso', cilindro('9', '3', '16'), [`${XD} + 32.4`, 'P * 0.56', z(232)], GALV, EM_X, FINO),
  gabinete('chapaValvulas', 'Chapa das válvulas', `${XD} - 2`, 'P * 0.34', z(70), '3.4', 'P * 0.44', '138', '4', '0', GALV),
  ...valvula('valvLiquido', 'Válvula de líquido', VALVULA.zLiquido, '6.35', '16', '17'),
  ...valvula('valvGas', 'Válvula de gás', VALVULA.zGas, GAS_CONDENSADORA, '22', '24'),
  corpoLivre('etiqueta', 'Etiqueta de dados técnicos', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P * 0.18', altura: '110', raioCanto: '3' }, comprimento: '0.8' }, [`${XD} - 0.8`, 'P * 0.21', z('A * 0.5')], 'comp_offwhite', EM_X, FINO),
  corpoLivre('linhasEtiqueta', 'Etiqueta: linhas de texto', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P * 0.14', altura: 'i == 1 ? 7 : 2.4' }, comprimento: '0.6' }, [`${XD} - 0.4`, 'P * 0.21', z('A * 0.5 + 52 - i * 13')], GRAFITE, EM_X, { ...FINO, repetir: '7' }),
];

export const corposCondensadora = (): Corpo[] => [...corposPes(), ...corposApoio(), ...corposSerpentina(), ...corposGabinete(), ...corposHelice(), ...corposGrade(), ...corposLateral()];

/** Planta: gabinete, faixa das válvulas, círculo tracejado da hélice e três setas do ar saindo pela frente, tudo dentro da pegada. */
export const simbolosCondensadora = (): Simbolo2D[] => {
  const raio = '(P * 0.27)';
  const seta = (x: string): Primitivo2D[] => [linha(x, 'P * 0.28', x, '14'), { tipo: 'polilinha', pontos: [[`${x} - 13`, '36'], [x, '14'], [`${x} + 13`, '36']] }];
  return [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '6'), [
    areaSuave('0', '10', XD, 'P - 20', '10'),
    { tipo: 'circulo', centro: [CX, 'P * 0.62'], raio, tracejado: true },
    linha(`${CX} - ${raio} * 0.7`, `P * 0.62 - ${raio} * 0.7`, `${CX} + ${raio} * 0.7`, `P * 0.62 + ${raio} * 0.7`),
    linha(`${CX} - ${raio} * 0.7`, `P * 0.62 + ${raio} * 0.7`, `${CX} + ${raio} * 0.7`, `P * 0.62 - ${raio} * 0.7`),
    ...[`${CX} - P * 0.4`, CX, `${CX} + P * 0.4`].flatMap(seta),
  ])];
};
