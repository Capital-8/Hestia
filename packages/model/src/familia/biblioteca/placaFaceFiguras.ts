/*
 * Figuras originais das placas de sinalização de emergência, em polígonos.
 * Saídas: painel claro com a pessoa correndo vazada na cor do fundo, seta em divisa e escadas. Equipamentos, ponto de
 * encontro e "você está aqui": desenhados num quadro local que representa o campo colorido inteiro, para as margens saírem
 * proporcionais em qualquer tamanho de placa. Sem nomes de normas, órgãos ou terceiros.
 */
import {
  anel,
  ajustarFormas,
  arcoPontos,
  circulo,
  mapearFormas,
  poligono,
  retangulo,
  retanguloOrientado,
  retanguloPontos,
  traco,
  type CaixaFace,
} from './placaFaceGeom.ts';
import type { ConteudoPlaca, FormaFace, PontoFace } from './placaFaceTipos.ts';

export interface TintaFigura {
  cor: string;
  fundo: string;
  proibicao: string;
}

/** Amostra de Bézier cúbica em polígono (poucos segmentos, suficiente para as pontas curvas). */
function cubica(p0: PontoFace, p1: PontoFace, p2: PontoFace, p3: PontoFace, n = 8): PontoFace[] {
  const saida: PontoFace[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const x = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
    const y = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
    saida.push([x, y]);
  }
  return saida;
}

/* ---------------------------------------------------------------- saída: painel, pessoa, seta e escada */

/*
 * Unidades do painel: origem no canto inferior esquerdo do vão claro, 223 × 340. A pessoa corre para a direita; o pé de trás
 * passa da borda esquerda (o painel tem uma saliência clara em volta dele) e a mão da frente toca a borda direita.
 */
const PAINEL_PONTOS: PontoFace[] = [
  [0, 340], [223, 340], [223, 22], [201, 0], [-22, 0], [0, 22], [0, 66], [-30, 66], [-40, 72], [-40, 88], [-28, 108], [-12, 116], [0, 116],
];
/** Centro do vão do painel nas unidades do painel. */
const PAINEL_CENTRO: PontoFace = [111.5, 170];
/** Meia largura ocupada pelo painel à esquerda (com a saliência) e à direita do centro. */
const PAINEL_ESQ = 151.5;
const PAINEL_DIR = 111.5;
const PAINEL_ALTURA = 340;

const CABECA = { x: 141, y: 283, r: 28 };
const PESSOA_CORPO: PontoFace[] = [
  [66, 252], [80, 262], [116, 260], [132, 251], [163, 207], [223, 204], [223, 178], [150, 176], [131, 202], [113, 160],
  [147, 114], [185, 42], [199, 34], [197, 27], [163, 28], [149, 40], [111, 108], [93, 128], [87, 88], [78, 74],
  [-24, 74], [-32, 80], [-24, 98], [-8, 105], [56, 107], [62, 158], [80, 217], [61, 219], [43, 190], [38, 177],
  [27, 175], [17, 183], [18, 194], [43, 241], [52, 249],
];

/** Pessoa correndo para a direita, em quadro local aproximado 1..69 × 8..83 (só a pessoa, sem painel). */
export function pessoaCorrendo(cor: string): FormaFace[] {
  const formas = [circulo(CABECA.x, CABECA.y, CABECA.r, cor, 28), poligono(PESSOA_CORPO, cor)];
  const k = 75 / (311 - 27);
  return mapearFormas(formas, ([x, y]) => [(x + 32) * k + 1, (y - 27) * k + 8]);
}

/**
 * Painel claro (primeira forma) com a pessoa e a sombra do pé da frente na cor do fundo, centrado em (0, 0), nas unidades
 * do painel.
 */
export function painelDaSaida(cor: string, fundo: string): FormaFace[] {
  const formas = [
    poligono(PAINEL_PONTOS, cor),
    circulo(CABECA.x, CABECA.y, CABECA.r, fundo, 28),
    poligono(PESSOA_CORPO, fundo),
    poligono([[128, 0], [150, 0], [180, 27], [158, 27]], fundo),
  ];
  return mapearFormas(formas, ([x, y]) => [x - PAINEL_CENTRO[0], y - PAINEL_CENTRO[1]]);
}

/* Seta em divisa apontando para a direita, centrada em (0, 0): 280 × 240. */
const SETA_PONTOS: PontoFace[] = [
  [140, 0], [8, 120], [-84, 120], [6, 35], [-140, 35], [-140, -35], [6, -35], [-84, -120], [8, -120],
];

export function setaDivisa(cx: number, cy: number, escala: number, graus: number, cor: string): FormaFace {
  const a = (graus * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return poligono(SETA_PONTOS.map(([x, y]) => [cx + (x * c - y * s) * escala, cy + (x * s + y * c) * escala] as PontoFace), cor);
}

/* Degraus descendo para a direita (faixa em ziguezague), em unidades do painel em torno do centro da célula. */
const ESCADA_LINHA: PontoFace[] = [
  [-148, 99], [-92, 99], [-92, 50], [-39, 50], [-39, 3], [14, 3], [14, -44], [67, -44], [67, -91], [130, -91],
];
const ESCADA_ESPESSURA = 22;

/** Contorno (um só polígono) de uma faixa de largura constante sobre uma linha de trechos horizontais e verticais. */
function faixaOrtogonal(linha: readonly PontoFace[], largura: number): PontoFace[] {
  const h = largura / 2;
  const normal = (a: PontoFace, b: PontoFace, sinal: number): PontoFace => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(-(b[1] - a[1]) / len) * sinal, ((b[0] - a[0]) / len) * sinal];
  };
  const lado = (sinal: number): PontoFace[] =>
    linha.map((p, i) => {
      const antes = linha[i - 1];
      const depois = linha[i + 1];
      const n1: PontoFace = antes ? normal(antes, p, sinal) : [0, 0];
      const n2: PontoFace = depois ? normal(p, depois, sinal) : [0, 0];
      return [p[0] + (n1[0] + n2[0]) * h, p[1] + (n1[1] + n2[1]) * h];
    });
  return [...lado(1), ...lado(-1).reverse()];
}

/** Escada com a seta do sentido, centrada em (0, 0) nas unidades do painel; `subindo` espelha os degraus. */
function escadaComSeta(cor: string, descendo: boolean): FormaFace[] {
  const linha = descendo ? ESCADA_LINHA : ESCADA_LINHA.map(([x, y]) => [-x, y] as PontoFace);
  const seta = descendo ? setaDivisa(68, 82, 0.46, -45, cor) : setaDivisa(-68, 82, 0.46, 45, cor);
  return [poligono(faixaOrtogonal(linha, ESCADA_ESPESSURA), cor), seta];
}

/** Ângulo da seta de saída para cada conteúdo direcional (graus, 0 = direita). */
export function direcaoSaida(conteudo: ConteudoPlaca): number | null {
  switch (conteudo) {
    case 'saida_direita': return 0;
    case 'saida_diag_sup_dir': return 45;
    case 'saida_cima': return 90;
    case 'saida_diag_sup_esq': return 135;
    case 'saida_esquerda': return 180;
    case 'saida_diag_inf_esq': return 225;
    case 'saida_baixo': return 270;
    case 'saida_diag_inf_dir': return 315;
    case 'saida_escada_subindo': return 90;
    case 'saida_escada_descendo': return 270;
    case 'saida_escada_subindo_esq': return 135;
    case 'saida_escada_descendo_esq': return 225;
    default: return null;
  }
}

/** Saídas lidas da direita para a esquerda: a figura vai do outro lado e a pessoa corre para a esquerda. */
export function saidaParaEsquerda(conteudo: ConteudoPlaca): boolean {
  return (
    conteudo === 'saida_esquerda' || conteudo === 'saida_diag_sup_esq' || conteudo === 'saida_diag_inf_esq' ||
    conteudo === 'saida_escada_subindo_esq' || conteudo === 'saida_escada_descendo_esq'
  );
}

/** Seta grande de saída em quadro local 0..100 × 0..100 (para o modo só texto). */
export function setaDaSaida(conteudo: ConteudoPlaca, cor: string): FormaFace[] {
  const graus = direcaoSaida(conteudo);
  if (graus === null) return [];
  return [setaDivisa(50, 50, 76 / 280, graus, cor)];
}

/** Unidade do painel no quadro local da composição de saída (100 de largura). */
const U_SAIDA = 0.148;
/** Altura do quadro local das composições de saída. */
export const ALTURA_COMPOSICAO_SAIDA = PAINEL_ALTURA * U_SAIDA;
/** Faixa ocupada pela pessoa e o painel na composição de saída só com figura (pessoa à esquerda). */
export const PESSOA_SAIDA: CaixaFace = {
  x0: 22 - PAINEL_ESQ * U_SAIDA,
  y0: 0,
  x1: 22 + PAINEL_DIR * U_SAIDA,
  y1: ALTURA_COMPOSICAO_SAIDA,
};

export interface ComposicaoSaida {
  formas: FormaFace[];
  /** Caixa ocupada no quadro local (para o encaixe na placa). */
  caixa: CaixaFace;
}

/**
 * Pessoa no painel e, quando há, a seta ou a escada. `compacta` aproxima as duas partes (linha com a palavra); sem ela, cada
 * parte fica no centro da sua metade (placa só com figura).
 */
export function composicaoSaida(conteudo: ConteudoPlaca, tinta: TintaFigura, compacta = false): ComposicaoSaida {
  const esquerda = saidaParaEsquerda(conteudo);
  const meiaAltura = ALTURA_COMPOSICAO_SAIDA / 2;
  const escada = conteudo.startsWith('saida_escada_');
  const graus = direcaoSaida(conteudo);
  const temLado = escada || graus !== null;
  const escalaSeta = compacta && !escada ? 0.78 : 1;
  /** Meia largura da parte ao lado do painel (seta ou escada), em unidades do painel. */
  const meiaLado = escada ? 150 : graus === null || graus % 180 === 0 ? 140 : graus % 90 === 0 ? 120 : 130;
  const centroPainel = !temLado ? 50 : compacta ? PAINEL_ESQ * U_SAIDA : 22;
  const centroLado = compacta ? centroPainel + (PAINEL_DIR + 34 + meiaLado * escalaSeta) * U_SAIDA : 78;

  let formas: FormaFace[] = mapearFormas(painelDaSaida(tinta.cor, tinta.fundo), ([x, y]) => [centroPainel + x * U_SAIDA, meiaAltura + y * U_SAIDA]);
  if (escada) {
    const descendo = conteudo === 'saida_escada_descendo' || conteudo === 'saida_escada_descendo_esq';
    formas.push(...mapearFormas(escadaComSeta(tinta.cor, descendo), ([x, y]) => [centroLado + x * U_SAIDA, meiaAltura + y * U_SAIDA]));
  }
  let caixa: CaixaFace = {
    x0: centroPainel - PAINEL_ESQ * U_SAIDA,
    y0: 0,
    x1: temLado ? centroLado + meiaLado * escalaSeta * U_SAIDA : centroPainel + PAINEL_DIR * U_SAIDA,
    y1: ALTURA_COMPOSICAO_SAIDA,
  };
  // À esquerda o quadro inteiro é espelhado; a seta entra depois, já no seu ângulo verdadeiro.
  if (esquerda) {
    formas = mapearFormas(formas, ([x, y]) => [100 - x, y]);
    caixa = { x0: 100 - caixa.x1, y0: caixa.y0, x1: 100 - caixa.x0, y1: caixa.y1 };
  }
  if (!escada && graus !== null) {
    formas.push(setaDivisa(esquerda ? 100 - centroLado : centroLado, meiaAltura, U_SAIDA * escalaSeta, graus, tinta.cor));
  }
  return { formas, caixa };
}

/* ------------------------------------------------- equipamentos: quadro local 100 × 100 = campo colorido inteiro */

/** Extintor: cilindro de ombros redondos, válvula e gatilho num contorno só. */
function extintor(cor: string): FormaFace[] {
  return [
    poligono(
      [
        [34.8, 5.4], [65.2, 5.4], [65.2, 71.8], [64.3, 74.8], [61.8, 77.3], [57.8, 78.3], [54.4, 78.3], [54.4, 85.5], [57.8, 85.9],
        [61.4, 88.1], [61.4, 90.4], [57.8, 92.8], [53.8, 92.9], [53.8, 94.5], [46.1, 94.5], [46.1, 92.4], [39.5, 92.4], [27.7, 83.8],
        [27, 82.3], [26.4, 74], [29.5, 74], [29.9, 78], [40.8, 85.7], [45.7, 85.6], [45.7, 78.3], [42.6, 78.3], [38.6, 77.3],
        [35.8, 74.8], [34.8, 71.8],
      ],
      cor,
    ),
  ];
}

/** Barra vertical de pontas redondas. */
function barraRedonda(x0: number, x1: number, y0: number, y1: number, cor: string): FormaFace {
  const r = (x1 - x0) / 2;
  const cx = (x0 + x1) / 2;
  return poligono([...arcoPontos(cx, y1 - r, r, r, 0, 180, 8), ...arcoPontos(cx, y0 + r, r, r, 180, 360, 8)], cor);
}

/** Mangotinho: carretel visto de lado (flanges e voltas), volante à direita e a ponta da mangueira pendurada com o esguicho. */
function mangotinho(cor: string): FormaFace[] {
  const formas: FormaFace[] = [
    poligono([[19.6, 32.8], [19.6, 82.6], [17.8, 82], [16.5, 80.6], [16.1, 79], [16.1, 36.4], [16.5, 34.8], [17.8, 33.4]], cor),
    poligono([[54.6, 32.8], [56.4, 33.4], [57.7, 34.8], [58.1, 36.4], [58.1, 79], [57.7, 80.6], [56.4, 82], [54.6, 82.6]], cor),
  ];
  // A primeira volta continua para baixo como a mangueira.
  formas.push(poligono([[20.7, 23], [25.1, 23], ...arcoPontos(22.9, 79, 2.2, 2.2, 0, 180, 8)], cor));
  for (let i = 1; i < 6; i++) {
    const x = 20.7 + i * 5.62;
    formas.push(barraRedonda(x, x + 4.4, 34.4, 81.2, cor));
  }
  // Esguicho separado abaixo da mangueira.
  formas.push(poligono([[21, 12.2], [24.7, 12.2], [25.1, 19.3], [20.7, 19.3]], cor));
  // Eixo e volante.
  formas.push(retangulo(58.1, 56.2, 69.6, 59.1, cor));
  formas.push(anel(76.4, 57.6, 7.5, 5.1, cor, 32));
  formas.push(retangulo(69.2, 56.2, 83.8, 59.1, cor));
  formas.push(retangulo(74.95, 50.2, 77.85, 65, cor));
  return formas;
}

/** Abrigo de mangueira: mangueira enrolada em espiral com a união e o esguicho no alto. */
function abrigoHidrante(cor: string): FormaFace[] {
  const cx = 46.1;
  const cy = 48.8;
  const voltas = 2.6;
  const meia = 2.6;
  const passos = 110;
  const fora: PontoFace[] = [];
  const dentro: PontoFace[] = [];
  for (let i = 0; i <= passos; i++) {
    const t = i / passos;
    const a = ((85 + 360 * voltas * t) * Math.PI) / 180;
    const r = 30.6 - 9.7 * voltas * t;
    fora.push([cx + (r + meia) * Math.cos(a), cy + (r + meia) * Math.sin(a)]);
    dentro.push([cx + (r - meia) * Math.cos(a), cy + (r - meia) * Math.sin(a)]);
  }
  return [
    poligono([...fora, ...dentro.reverse()], cor),
    retangulo(52.1, 74.3, 55.8, 84, cor),
    poligono([[57.4, 76], [81.6, 76.7], [81.6, 81.4], [57.4, 82]], cor),
    retangulo(82.6, 75.7, 85.6, 82.3, cor),
  ];
}

/** Hidrante fora do abrigo: a letra H. */
function hidranteH(cor: string): FormaFace[] {
  return [
    poligono(
      [
        [18.9, 13], [34.4, 13], [34.4, 45], [63, 45], [63, 13], [78.6, 13], [78.6, 87.6], [63, 87.6], [63, 58], [34.4, 58],
        [34.4, 87.6], [18.9, 87.6],
      ],
      cor,
    ),
  ];
}

/** Alarme sonoro: caixa e corneta em contorno. */
function alarmeSonoro(cor: string): FormaFace[] {
  return [
    poligono(retanguloPontos(8.4, 33.8, 34.6, 62.6), cor, [retanguloPontos(12, 37.4, 31, 59)]),
    poligono([[34.6, 43.8], [89, 32.2], [89, 64.4], [34.6, 52.8]], cor, [[[39.5, 46.8], [85.4, 36.6], [85.4, 59.9], [39.5, 49.8]]]),
  ];
}

/** Acionador manual: quadro claro com o botão em anel na cor do fundo. O quadro local 100 × 100 é o próprio quadro claro. */
function botaoDeAlarme(tinta: TintaFigura): FormaFace[] {
  return [retangulo(0, 0, 100, 100, tinta.cor), anel(50, 50, 40, 12, tinta.fundo, 48)];
}

function telefoneEmergencia(cor: string): FormaFace[] {
  // Fone telefônico em diagonal: ouvido em cima à esquerda, bocal embaixo à direita, cabo curvo entre as duas conchas arredondadas.
  const base: FormaFace[] = [];
  // Cabo: faixa curva de espessura constante (anel de arco: borda externa e interna).
  base.push(poligono([...arcoPontos(84, 84, 61.5, 61.5, 178, 272, 32), ...arcoPontos(84, 84, 46.5, 46.5, 272, 178, 32)], cor));
  // Conchas: placas arredondadas (retângulo com cantos em círculo) que avançam do cabo para o centro do arco.
  const concha = (cx: number, cy: number, w: number, h: number, graus: number): void => {
    base.push(retanguloOrientado(cx, cy, w, h, graus, cor));
    const a = (graus * Math.PI) / 180;
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const x = (dx * (w - 6)) / 2;
      const y = (dy * (h - 6)) / 2;
      base.push(circulo(cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a), 3, cor, 8));
    }
  };
  concha(40, 88, 34, 26, -10);
  concha(88, 40, 26, 34, -10);
  return mapearFormas(base, ([x, y]) => [(x - 61) * 0.84 + 50, (y - 61) * 0.84 + 50]);
}

/* ------------------------------------------------------------------------------- proibição e alerta (quadro 0..100) */

function proibicao(formas: FormaFace[], vermelho: string): FormaFace[] {
  return [
    ...formas,
    anel(50, 50, 40, 33, vermelho, 48),
    retanguloOrientado(50, 50, 74, 7, -45, vermelho),
  ];
}

function proibidoFumar(tinta: TintaFigura): FormaFace[] {
  const { cor, fundo, proibicao: vermelho } = tinta;
  const base: FormaFace[] = [];
  // Cigarro: filtro, corpo e brasa, com fumaça em dois traços ondulados.
  base.push(retangulo(18, 42, 25, 50, cor));
  base.push(retangulo(27, 42, 63, 50, cor));
  base.push(retangulo(63, 42, 67, 50, vermelho));
  base.push(retangulo(25.6, 41, 26.6, 51, fundo));
  base.push(...traco([[58, 53], [61, 59], [57, 65], [61, 72]], 3.2, cor, true));
  base.push(...traco([[67, 54], [70, 60], [66, 66], [69, 72]], 3, cor, true));
  return proibicao(base, vermelho);
}

function proibidoElevador(tinta: TintaFigura): FormaFace[] {
  const { cor } = tinta;
  const simbolo: FormaFace[] = [];
  // Cabine com porta, duas pessoas dentro e chama acima.
  simbolo.push(poligono(retanguloPontos(26, 16, 74, 62), cor, [retanguloPontos(33, 23, 67, 55)]));
  for (const cx of [42, 58]) {
    simbolo.push(circulo(cx, 47, 4.6, cor, 12));
    simbolo.push(
      poligono(
        [
          [cx - 5.5, 41],
          [cx + 5.5, 41],
          [cx + 4.5, 25],
          [cx - 4.5, 25],
        ],
        cor,
      ),
    );
  }
  // Labareda com pontas curvas acima da cabine.
  const labareda: PontoFace[] = [
    ...cubica([56, 60], [52, 68], [52, 78], [48, 84], 7),
    ...cubica([48, 84], [54, 82], [57, 77], [58, 72], 6),
    ...cubica([58, 72], [60, 82], [64, 90], [70, 95], 8),
    ...cubica([70, 95], [72, 84], [72, 75], [68, 66], 7),
    ...cubica([68, 66], [72, 70], [77, 72], [79, 80], 6),
    ...cubica([79, 80], [80, 70], [77, 62], [72, 58], 6),
    ...cubica([72, 58], [66, 56], [60, 57], [56, 60], 6),
  ];
  simbolo.push(poligono(labareda, cor));
  const base = ajustarFormas(simbolo, { x0: 24, y0: 22, x1: 76, y1: 78 });
  return proibicao(base, tinta.proibicao);
}

function riscoChoqueEletrico(cor: string): FormaFace[] {
  return [
    poligono(
      [
        [50, 94],
        [4, 10],
        [96, 10],
      ],
      cor,
      [
        [
          [50, 76],
          [22, 25],
          [78, 25],
        ],
      ],
    ),
    poligono(
      [
        [57, 68],
        [37, 46],
        [48, 46],
        [41, 28],
        [63, 52],
        [52, 52],
      ],
      cor,
    ),
  ];
}

/* ---------------------------------------------------------- ponto de encontro e "você está aqui" */

/* Seta curta do canto superior direito, apontando para baixo e para a esquerda, em quadro 0..1. */
const SETA_CANTO: PontoFace[] = [
  [0.25, 1], [0.25, 0.46], [0.8, 1], [0.99, 0.81], [0.43, 0.25], [0.99, 0.25], [0.76, 0], [0, 0], [0, 0.76],
];

/* Pessoa de pé, de frente, em torno de x = 0 (ombros redondos, braços soltos e pernas). */
const PESSOA_DE_PE: PontoFace[] = [
  [-8.2, 45], [-8.2, 57.2], [-7.2, 59.2], [-5.4, 60.3], [5.4, 60.3], [7.2, 59.2], [8.2, 57.2], [8.2, 45], [6.7, 43.8], [5.3, 45],
  [5.3, 54.6], [4.6, 54.6], [4.6, 27.8], [3.6, 26.8], [1.5, 26.8], [0.5, 27.8], [0.5, 44], [-0.5, 44], [-0.5, 27.8], [-1.5, 26.8],
  [-3.6, 26.8], [-4.6, 27.8], [-4.6, 54.6], [-5.3, 54.6], [-5.3, 45], [-6.7, 43.8],
];

/**
 * Ponto de encontro (quadro 100 × 100 = campo verde): quatro setas dos cantos para o centro e o grupo de pessoas
 * (duas à frente e uma atrás).
 */
export function pessoasReunidas(cor: string): FormaFace[] {
  const formas: FormaFace[] = [];
  const lado = 22.8;
  for (const [espelharX, espelharY] of [[false, false], [true, false], [false, true], [true, true]] as const) {
    const pontos = SETA_CANTO.map(([x, y]) => {
      const px = 66.7 + x * lado;
      const py = 65.3 + y * lado;
      return [espelharX ? 100 - px : px, espelharY ? 100 - py : py] as PontoFace;
    });
    formas.push(poligono(pontos, cor));
  }
  formas.push(circulo(50, 71.2, 3.8, cor, 24));
  for (const cx of [40.5, 59.5]) {
    formas.push(circulo(cx, 65.1, 3.9, cor, 24));
    formas.push(poligono(PESSOA_DE_PE.map(([x, y]) => [x + cx, y] as PontoFace), cor));
  }
  return formas;
}

/**
 * Desenho local do conteúdo (ainda sem encaixe final na placa). Saídas: composição de 100 de largura; equipamentos: quadro
 * 100 × 100 que representa o campo inteiro; proibição e alerta: quadro 0..100.
 */
export function figuraDoConteudo(conteudo: ConteudoPlaca, tinta: TintaFigura): FormaFace[] {
  switch (conteudo) {
    case 'saida_sem_seta':
    case 'saida_direita':
    case 'saida_diag_sup_dir':
    case 'saida_cima':
    case 'saida_diag_sup_esq':
    case 'saida_esquerda':
    case 'saida_diag_inf_esq':
    case 'saida_baixo':
    case 'saida_diag_inf_dir':
    case 'saida_escada_subindo':
    case 'saida_escada_descendo':
    case 'saida_escada_subindo_esq':
    case 'saida_escada_descendo_esq':
      return composicaoSaida(conteudo, tinta).formas;
    case 'extintor':
      return extintor(tinta.cor);
    case 'mangotinho':
      return mangotinho(tinta.cor);
    case 'abrigo_hidrante':
      return abrigoHidrante(tinta.cor);
    case 'hidrante':
      return hidranteH(tinta.cor);
    case 'alarme_sonoro':
      return alarmeSonoro(tinta.cor);
    case 'acionador_alarme':
      return botaoDeAlarme(tinta);
    case 'telefone_emergencia':
      return telefoneEmergencia(tinta.cor);
    case 'proibido_fumar':
      return proibidoFumar(tinta);
    case 'proibido_elevador_incendio':
      return proibidoElevador(tinta);
    case 'risco_choque_eletrico':
      return riscoChoqueEletrico(tinta.cor);
  }
}
