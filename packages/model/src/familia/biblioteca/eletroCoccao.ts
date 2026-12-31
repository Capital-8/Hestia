import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { barra, bocaEmPlanta, botao, indiceDaBoca, queimador, torneado, type Boca } from './eletroCoccaoBoca.ts';
import {
  BRANCO, CINZA, corpoLivre, CROMO, FINO, frente, FUME, gabinete, GRAFITE, INOX, MEDIO, moldura, perfilDeFrente, PRETO, puxador, quatroPes,
} from './eletroFormas.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

export { corposCooktop, simbolosCooktop } from './eletroCoccaoCooktop.ts';

/*
 * Fogão de piso de 4 bocas montado como o de fábrica: gabinete de chapa dobrada em U, quadro frontal, cavidade do forno
 * esmaltada com grade, mesa de inox estampada, trempes duplas de barra redonda, painel inclinado e porta de vidro duplo.
 * A frente da porta fica em y = 44, para o puxador e os botões caberem na profundidade nominal. Medidas em mm.
 */

type Ex = string;
/** Fundo da mesa (onde os queimadores se apoiam), a 42 mm do topo das trempes. */
const ZM = '(A - 42)';
/** Emenda entre a estufa e a porta do forno, e topo da porta. */
const ZE = '(A * 0.26)';
const ZP = '(A - 141)';
/** Cavidade do forno. */
const ZC = `(${ZE} + 34)`;
const HC = `(A - 190 - ${ZC})`;
const LC = '(L - 92)';
/** Eixos das bocas: cada par fica no meio da sua trempe dupla. */
const XE = '(L / 4 + 2)';
const XD = '(L * 3 / 4 - 2)';
const Y0 = '62';
const Y1 = '(P - 50)';
const YF = '(62 + (P - 112) * 0.25)';
const YT = '(62 + (P - 112) * 0.75)';
const MX = '(L / 4 - 16)';

const BOCAS: Boca[] = [
  { id: 'bocaFE', nome: 'Boca frontal esquerda (rápida)', cx: XE, cy: YF, rapida: true },
  { id: 'bocaFD', nome: 'Boca frontal direita (semirrápida)', cx: XD, cy: YF, rapida: false },
  { id: 'bocaTE', nome: 'Boca traseira esquerda (semirrápida)', cx: XE, cy: YT, rapida: false },
  { id: 'bocaTD', nome: 'Boca traseira direita (rápida)', cx: XD, cy: YT, rapida: true },
];

/** Painel inclinado 8 graus: normal da face e giro dos botões. */
const NORMAL = [-0.9903, 0.1392] as const;
const GIRO: Ponto3 = ['82', '0', '0'];
const naFace = (x: Ex, dz: number): Ponto3 => [x, String(41 + (138 - dz) * 0.1405), `A - ${dz}`];
const xBotao = (i: number): Ex => `L / 2 + ${i - 3.5} * min(L / 6.9, 84)`;

function gabineteDoFogao(): Corpo[] {
  const relevo = (id: string, nome: string, x: Ex): Corpo => corpoLivre(id, nome, {
    tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P - 190', altura: 'A - 300', raioCanto: '24' }, comprimento: '3', chanfrarArestas: '1.1',
  }, [x, 'P / 2 + 25', '(A + 20) / 2'], 'acab', ['90', '0', '90'], MEDIO);
  return [
    corpoLivre('gabinete', 'Gabinete de chapa dobrada', {
      tipo: 'extrusao', comprimento: 'A - 106', perfil: {
        tipo: 'poligono', raioCanto: '4', pontos: [['1.4', '66'], ['16', '66'], ['16', 'P - 30'], ['L - 16', 'P - 30'], ['L - 16', '66'], ['L - 1.4', '66'], ['L - 1.4', 'P - 16'], ['1.4', 'P - 16']],
      },
    }, ['0', '0', '46'], 'acab'),
    relevo('relevoE', 'Estampo da lateral esquerda', '0.2'),
    relevo('relevoD', 'Estampo da lateral direita', 'L - 3.2'),
    gabinete('piso', 'Chapa de base', '10', '64', '48', 'L - 20', 'P - 86', '6', '0', '0', GRAFITE),
    ...quatroPes('50', '36', '46', '100', PRETO),
    // Traseira: respiro com rasgos sobre fundo escuro e a entrada de gás.
    frente('respiroFundo', 'Fundo do respiro', 'L * 0.2 + 4', 'A * 0.42 + 4', 'L * 0.6 - 8', '112', 'P - 15', '2', '4', '0', PRETO, FINO),
    corpoLivre('respiro', 'Respiro traseiro', {
      tipo: 'grelha', contorno: { tipo: 'retangulo', largura: 'L * 0.6', altura: '120', raio: '6' }, espessura: '2', margem: '10', padrao: 'rasgos', passo: '18', abertura: '7', travessas: '2', larguraTravessa: '12',
    }, ['L / 2', 'P - 13.6', 'A * 0.42 + 60'], 'acab', ['90', '0', '0'], FINO),
    torneado('entradaGas', 'Entrada de gás', [[0, 0], [6.5, 0], [6.5, 12], [4.5, 13], [4.5, 18], [5.5, 20], [4.5, 22], [4.5, 38], [0, 38]], ['L - 84', 'P - 8', 'A - 92'], 'comp_laton', MEDIO, '1', ['0', '90', '0'], 16),
  ];
}

function forno(): Corpo[] {
  const xc = '46';
  return [
    perfilDeFrente('quadro', 'Quadro frontal', {
      tipo: 'contorno', externo: { tipo: 'retangulo', largura: 'L - 5', altura: `${ZP} - 50`, raio: '4' },
      furos: [{ tipo: 'retangulo', centro: ['0', `${ZC} + ${HC} / 2 - (${ZP} + 50) / 2`], largura: LC, altura: HC, raio: '16' }],
    }, 'L / 2', `(${ZP} + 50) / 2`, '78', '6', '0', 'acab'),
    moldura('cavidade', 'Cavidade esmaltada do forno', `${xc} - 2`, `${ZC} - 2`, `${LC} + 4`, `${HC} + 4`, '2', 'P - 70', 'P - 146', '14', '0', GRAFITE),
    frente('fundoForno', 'Fundo do forno', `${xc} - 2`, `${ZC} - 2`, `${LC} + 4`, `${HC} + 4`, 'P - 69', '3', '14', '0', GRAFITE),
    gabinete('pisoForno', 'Chapa do queimador do forno', `${xc} + 6`, '92', `${ZC} + 14`, `${LC} - 12`, 'P - 172', '3', '6', '0', GRAFITE),
    // Grade do forno: arame de contorno e barras no sentido da profundidade.
    barra('grade', 'Grade do forno', '6', [[xc, '92', `${ZC} + ${HC} * 0.46`], [`${xc} + ${LC}`, '92', `${ZC} + ${HC} * 0.46`], [`${xc} + ${LC}`, 'P - 84', `${ZC} + ${HC} * 0.46`], [xc, 'P - 84', `${ZC} + ${HC} * 0.46`]], '10', { material: CROMO }, true),
    { ...barra('gradeArame', 'Arame da grade', '4', [[`${xc} + ${LC} * i / 13`, '92', `${ZC} + ${HC} * 0.46`], [`${xc} + ${LC} * i / 13`, 'P - 84', `${ZC} + ${HC} * 0.46`]], '0', { ...MEDIO, material: CROMO }), repetir: '12' },
    moldura('junta', 'Junta da porta', '26', `${ZC} - 16`, 'L - 52', `${HC} + 32`, '8', '73', '6', '14', '0', PRETO),
  ];
}

function porta(): Corpo[] {
  const h = `(${ZP} - ${ZE} - 4)`;
  const wj = '(L - 100)';
  const hj = `(${h} - 128)`;
  const zj = `(${ZE} + 48)`;
  return [
    perfilDeFrente('portaForno', 'Porta do forno', {
      tipo: 'contorno', externo: { tipo: 'retangulo', largura: 'L - 5', altura: h, raio: '8' },
      furos: [{ tipo: 'retangulo', centro: ['0', `${zj} + ${hj} / 2 - (${ZE} + 2 + ${h} / 2)`], largura: wj, altura: hj, raio: '16' }],
    }, 'L / 2', `${ZE} + 2 + ${h} / 2`, '68', '24', '3', 'acab'),
    frente('vidro', 'Vidro externo', '47', `${zj} - 3`, `${wj} + 6`, `${hj} + 6`, '51', '4', '16', '0', FUME),
    moldura('serigrafia', 'Faixa preta do vidro', '46', `${zj} - 4`, `${wj} + 8`, `${hj} + 8`, '24', '53', '1.2', '16', '0', PRETO),
    frente('vidroInterno', 'Vidro interno', '47', `${zj} - 3`, `${wj} + 6`, `${hj} + 6`, '66', '4', '16', '0', FUME, FINO),
    puxador('puxadorForno', 'Puxador da porta', 'x', '56', 'L - 56', `${ZP} - 40`, '44', '34', '17', INOX),
    ...(['56', 'L - 56'] as const).map((x, i) => torneado(`apoio${i + 1}`, `Apoio ${i + 1} do puxador`, [[0, 0], [13.5, 0], [13.5, 3], [12, 5], [0, 5]], [x, '44.5', `${ZP} - 40`], INOX, MEDIO, '1', ['90', '0', '0'], 28)),
    // Gaveta da estufa: frente de chapa com cava para os dedos.
    corpoLivre('estufa', 'Frente da estufa', { tipo: 'extrusao', comprimento: '22', chanfrarArestas: '2', perfil: {
      tipo: 'contorno', externo: { tipo: 'retangulo', largura: 'L - 5', altura: `${ZE} - 58`, raio: '8' },
      furos: [{ tipo: 'retangulo', centro: ['0', `(${ZE} - 58) / 2 - 38`], largura: '150', altura: '24', raio: '11' }],
    } }, ['L / 2', '68', `(${ZE} + 54) / 2`], 'acab', ['90', '0', '0']),
    frente('estufaCava', 'Cava da estufa', 'L / 2 - 80', `${ZE} - 56`, '160', '34', '67', '4', '10', '0', PRETO, MEDIO),
  ];
}

function mesa(): Corpo[] {
  const cy = '(38 + P - 2) / 2';
  return [
    corpoLivre('mesaInox', 'Mesa de inox: aba e borda estampada', {
      tipo: 'extrusao', comprimento: '29', arredondarArestas: '4', perfil: {
        tipo: 'contorno', externo: { tipo: 'retangulo', largura: 'L - 0.6', altura: 'P - 40', raio: '10' }, furos: [{ tipo: 'retangulo', centro: ['0', '-2'], largura: 'L - 20', altura: 'P - 66', raio: '24' }],
      },
    }, ['L / 2', cy, 'A - 62'], INOX),
    gabinete('mesaFundo', 'Mesa de inox: rebaixo', '6', '44', `${ZM} - 3`, 'L - 12', 'P - 52', '3', '10', '0', INOX),
    // Vinco redondo que a prensa deixa em volta de cada boca.
    ...BOCAS.map((b) => torneado(`${b.id}Vinco`, `${b.nome}: vinco da mesa`, (b.rapida ? [[0, -1], [73, -1], [73, 0.2], [70, 1.8], [66, 1.8], [62.5, 0.5], [0, 0.5]] : [[0, -1], [60, -1], [60, 0.2], [57, 1.8], [53, 1.8], [49.5, 0.5], [0, 0.5]]) as [number, number][], [b.cx, b.cy, ZM], INOX, MEDIO, '1', undefined, 36)),
    gabinete('encosto', 'Encosto traseiro da mesa', '16', 'P - 40', 'A - 40', 'L - 32', '36', '32', '4', '2.5', INOX),
    gabinete('encostoFundo', 'Fundo dos rasgos do encosto', '34', 'P - 30', 'A - 10', 'L - 68', '16', '2.6', '2', '0', PRETO, FINO),
    corpoLivre('encostoRasgos', 'Rasgos do encosto', {
      tipo: 'grelha', contorno: { tipo: 'retangulo', largura: 'L - 64', altura: '20', raio: '4' }, espessura: '1.4', margem: '4', padrao: 'rasgos', passo: '18', abertura: '7', angulo: '90',
    }, ['L / 2', 'P - 22', 'A - 7.9'], INOX, undefined, FINO),
  ];
}

/** Trempe dupla: aro de barra redonda, travessa no meio, pés com sapata e quatro dedos por boca. */
function trempe(id: string, nome: string, cx: Ex, bocas: Boca[]): Corpo[] {
  const za = 'A - 10';
  const zt = 'A - 3.6';
  const x0 = `${cx} - ${MX}`;
  const x1 = `${cx} + ${MX}`;
  const ym = `(${Y0} + ${Y1}) / 2`;
  const dedos = bocas.flatMap((b, k) => {
    const r = b.rapida ? 24 : 20;
    const [ya, yb] = k === 0 ? [Y0, ym] : [ym, Y1];
    const dedo = (n: number, de: Ponto3, sobe: Ponto3, fim: Ponto3, ponta: Ponto3): Corpo => barra(`${id}Dedo${k}${n}`, `${nome}: dedo`, '7', [de, sobe, fim, ponta], '4');
    return [
      dedo(1, [x0, b.cy, za], [`${x0} + 12`, b.cy, zt], [`${cx} - ${r + 7}`, b.cy, zt], [`${cx} - ${r}`, b.cy, `${zt} - 5`]),
      dedo(2, [x1, b.cy, za], [`${x1} - 12`, b.cy, zt], [`${cx} + ${r + 7}`, b.cy, zt], [`${cx} + ${r}`, b.cy, `${zt} - 5`]),
      dedo(3, [cx, ya, za], [cx, `${ya} + 12`, zt], [cx, `${b.cy} - ${r + 7}`, zt], [cx, `${b.cy} - ${r}`, `${zt} - 5`]),
      dedo(4, [cx, yb, za], [cx, `${yb} - 12`, zt], [cx, `${b.cy} + ${r + 7}`, zt], [cx, `${b.cy} + ${r}`, `${zt} - 5`]),
    ];
  });
  const pes = ([[x0, `${Y0} + 26`], [x1, `${Y0} + 26`], [x0, ym], [x1, ym], [x0, `${Y1} - 26`], [x1, `${Y1} - 26`]] as const).flatMap(([x, y], i) => [
    barra(`${id}Pe${i}`, `${nome}: pé`, '7', [[x, y, za], [x, y, `${ZM} + 3`]], '0'),
    torneado(`${id}Sapata${i}`, `${nome}: sapata de borracha`, [[0, 0], [5.2, 0], [5.2, 7], [0, 7]], [x, y, `${ZM} - 0.5`], PRETO, FINO, '1', undefined, 10),
  ]);
  return [
    barra(`${id}Aro`, `${nome}: aro`, '8', [[x0, Y0, za], [x1, Y0, za], [x1, Y1, za], [x0, Y1, za]], '16', {}, true),
    barra(`${id}Travessa`, `${nome}: travessa`, '7', [[x0, ym, za], [x1, ym, za]], '0'),
    ...dedos, ...pes,
  ];
}

function painel(): Corpo[] {
  const comandos = [['botao1', 'Botão da boca frontal esquerda', 0], ['botao2', 'Botão da boca traseira esquerda', 2], ['botao3', 'Botão da boca traseira direita', 3], ['botao4', 'Botão da boca frontal direita', 1]] as const;
  return [
    corpoLivre('painelInclinado', 'Painel de comandos inclinado', {
      tipo: 'extrusao', comprimento: 'L - 5', chanfrarArestas: '1.2', perfil: {
        tipo: 'poligono', pontos: [['72', 'A - 138'], ['41', 'A - 138'], ['51.96', 'A - 60'], ['72', 'A - 60']],
      },
    }, ['2.5', '0', '0'], 'acab', ['90', '0', '90']),
    ...comandos.flatMap(([id, nome, ativa], k) => [
      ...botao(id, nome, naFace(xBotao(k + 1), 108), NORMAL, GIRO, BRANCO),
      ...indiceDaBoca(`${id}Indice`, nome, naFace(xBotao(k + 1), 73.5), NORMAL, GIRO, ativa),
    ]),
    ...botao('botaoForno', 'Botão do forno', naFace(xBotao(5), 108), NORMAL, GIRO, BRANCO),
    corpoLivre('indiceForno', 'Desenho do forno', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: '11', altura: '9', espessura: '1.2' }, comprimento: '0.5' }, naFace(xBotao(5), 73.5), CINZA, GIRO, FINO),
    torneado('acendedor', 'Botão de acendimento', [[0, 0], [11, 0], [11, 2], [8.4, 2.6], [8.4, 6], [7.4, 7], [0, 7.4]], naFace(xBotao(6), 108), GRAFITE, MEDIO, '1', GIRO, 28),
    torneado('acendedorAro', 'Aro do botão de acendimento', [[8.8, 0], [13, 0], [13, 1.4], [12, 2.4], [8.8, 2.4]], naFace(xBotao(6), 108), CROMO, FINO, '1', GIRO, 28),
  ];
}

export const corposFogao = (): Corpo[] => [
  ...gabineteDoFogao(), ...forno(), ...porta(), ...mesa(),
  ...BOCAS.flatMap((b) => queimador(b, `${ZM} + 0.3`)),
  ...trempe('trempeE', 'Trempe esquerda', XE, [BOCAS[0]!, BOCAS[2]!]),
  ...trempe('trempeD', 'Trempe direita', XD, [BOCAS[1]!, BOCAS[3]!]),
  ...painel(),
];

export const simbolosFogao = (): Simbolo2D[] => {
  const botoes = [1, 2, 3, 4, 5].map((i): Primitivo2D => ({ tipo: 'circulo', centro: [xBotao(i), '24'], raio: '13' }));
  return [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '10'), [
    linha('0', '44', 'L', '44'),
    areaSuave('12', '56', 'L - 24', 'P - 96', '22'),
    linha('0', 'P - 34', 'L', 'P - 34'),
    ...BOCAS.flatMap((b) => bocaEmPlanta(b.cx, b.cy, b.rapida)),
    ...botoes,
  ])];
};
