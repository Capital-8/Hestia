/*
 * Figuras originais das placas de sinalização de emergência, em polígonos.
 * Cada desenho é feito num quadro local (em geral 0..100) e depois ajustado à região da figura.
 * Sem nomes de normas, órgãos ou terceiros.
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

function seta(
  cx: number,
  cy: number,
  comprimento: number,
  larguraHaste: number,
  larguraCabeca: number,
  comprimentoCabeca: number,
  graus: number,
  cor: string,
): FormaFace {
  const a = (graus * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const h = comprimento / 2;
  const haste = larguraHaste / 2;
  const cabeca = larguraCabeca / 2;
  const baseCabeca = h - comprimentoCabeca;
  const local: PontoFace[] = [
    [-h, -haste],
    [baseCabeca, -haste],
    [baseCabeca, -cabeca],
    [h, 0],
    [baseCabeca, cabeca],
    [baseCabeca, haste],
    [-h, haste],
  ];
  return poligono(
    local.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c] as PontoFace),
    cor,
  );
}

/** Pessoa correndo para a direita, em quadro local aproximado 1..44 × 8..83: tronco inclinado, passada larga, braços em oposição. */
export function pessoaCorrendo(cor: string): FormaFace[] {
  const formas: FormaFace[] = [];
  // Cabeça inclinada para a frente e tronco em diagonal.
  formas.push(circulo(31, 74, 7.4, cor, 18));
  formas.push(...traco([[21, 41], [26, 53], [30, 63]], 11, cor, true));
  // Braço da frente flexionado para cima; braço de trás para baixo.
  formas.push(...traco([[29, 61], [37, 57], [41, 65]], 5.8, cor, true));
  formas.push(...traco([[27, 59], [18, 54], [10, 50]], 5.8, cor, true));
  // Passada larga: perna da frente à direita, perna de trás à esquerda, com os pés.
  formas.push(...traco([[22, 42], [32, 29], [40, 14], [45, 12]], 6.5, cor, true));
  formas.push(...traco([[21, 41], [12, 29], [5, 15], [1, 13]], 6.5, cor, true));
  return formas;
}

/** Porta entreaberta em quadro local aproximado 2..22 × 12..90. */
export function portaAberta(cor: string): FormaFace[] {
  return [
    retangulo(2, 12, 6, 88, cor),
    retangulo(2, 84, 22, 90, cor),
    retangulo(18, 12, 22, 88, cor),
    poligono(
      [
        [6, 78],
        [6, 20],
        [15, 15],
        [15, 72],
      ],
      cor,
    ),
  ];
}

export const PESSOA_SAIDA: CaixaFace = { x0: 4, y0: 10, x1: 44, y1: 88 };

export const PESSOA_NA_SAIDA: CaixaFace = { x0: 29, y0: 10, x1: 71, y1: 88 };

function pessoaNaSaida(cor: string): FormaFace[] {
  return ajustarFormas(pessoaCorrendo(cor), PESSOA_NA_SAIDA);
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
    default: return null;
  }
}

/** Seta grande de saída em quadro local 0..100 × 0..100 (para o modo só texto). */
export function setaDaSaida(conteudo: ConteudoPlaca, cor: string): FormaFace[] {
  const graus = direcaoSaida(conteudo);
  if (graus === null) return [];
  return [seta(50, 50, 76, 18, 46, 28, graus, cor)];
}

function comporSaida(cor: string, graus: number, espelhar: boolean): FormaFace[] {
  let base = [...portaAberta(cor), ...pessoaNaSaida(cor)];
  if (espelhar) base = mapearFormas(base, ([x, y]) => [100 - x, y]);
  const centroSeta = espelhar ? 14 : 86;
  return [...base, seta(centroSeta, 52, 26, 8, 20, 12, graus, cor)];
}

function escada(cor: string, descendo: boolean): FormaFace[] {
  const pessoa = ajustarFormas(pessoaCorrendo(cor), PESSOA_SAIDA);
  const degraus: PontoFace[] = descendo
    ? [
        [58, 68],
        [58, 58],
        [67, 58],
        [67, 48],
        [76, 48],
        [76, 38],
        [85, 38],
        [85, 28],
        [94, 28],
        [94, 14],
      ]
    : [
        [58, 14],
        [58, 26],
        [67, 26],
        [67, 38],
        [76, 38],
        [76, 50],
        [85, 50],
        [85, 62],
        [94, 62],
        [94, 74],
      ];
  return [
    ...pessoa,
    ...traco(degraus, 5.2, cor, true),
    seta(77, 84, 20, 7, 16, 9, descendo ? -45 : 45, cor),
  ];
}

function extintor(tinta: TintaFigura): FormaFace[] {
  const { cor, fundo } = tinta;
  const formas: FormaFace[] = [];
  // Corpo com ombros chanfrados, válvula, alavanca e mangueira.
  formas.push(
    poligono(
      [
        [32, 12],
        [38, 8],
        [62, 8],
        [68, 12],
        [68, 66],
        [32, 66],
      ],
      cor,
    ),
  );
  formas.push(
    poligono(
      [
        [38, 66],
        [62, 66],
        [56, 78],
        [44, 78],
      ],
      cor,
    ),
  );
  formas.push(retangulo(46, 78, 54, 87, cor));
  formas.push(retangulo(36, 86, 64, 92, cor));
  formas.push(
    poligono(
      [
        [38, 92],
        [68, 97],
        [68, 101],
        [38, 96],
      ],
      cor,
    ),
  );
  // Mangueira saindo da válvula e descendo pela lateral até o bico.
  formas.push(...traco([[63, 89], [80, 86], [86, 74], [86, 44], [80, 31]], 5.4, cor, true));
  formas.push(retanguloOrientado(80, 27, 13, 7, -15, cor));
  // Faixa de identificação vazada na cor de fundo e manômetro.
  formas.push(retangulo(37, 38, 63, 46, fundo));
  formas.push(circulo(43, 89, 2.4, fundo, 10));
  return formas;
}

function mangotinho(cor: string): FormaFace[] {
  const formas: FormaFace[] = [];
  // Carretel de mangueira de frente: aro externo, rolo interno, quatro raios e cubo, sobre um suporte em U.
  const cx = 42;
  const cy = 60;
  formas.push(anel(cx, cy, 36, 28, cor, 40));
  formas.push(anel(cx, cy, 21, 14, cor, 32));
  for (const g of [0, 90]) formas.push(retanguloOrientado(cx, cy, 56, 6, g + 45, cor));
  formas.push(circulo(cx, cy, 7, cor, 16));
  // Suporte: apoio em trapézio sob o carretel.
  formas.push(poligono([[26, 23], [58, 23], [64, 10], [20, 10]], cor));
  // Mangueira saindo do aro pela direita, descendo em curva até o esguicho.
  formas.push(...traco([[76, 44], [86, 34], [90, 22], [86, 10]], 6.5, cor, true));
  formas.push(retanguloOrientado(88, 8, 14, 8, 0, cor));
  formas.push(retangulo(94, 4, 100, 12, cor));
  return formas;
}

function abrigoHidrante(cor: string): FormaFace[] {
  const formas: FormaFace[] = [];
  // Armário em quadro; à esquerda o carretel de mangueira, à direita o registro com volante, separados.
  formas.push(poligono(retanguloPontos(6, 6, 94, 94), cor, [retanguloPontos(14, 14, 86, 86)]));
  // Carretel de mangueira (esquerda): rolos concêntricos, cubo e bico.
  formas.push(anel(32, 46, 17, 10, cor, 32));
  formas.push(anel(32, 46, 10, 5, cor, 24));
  formas.push(circulo(32, 46, 3.6, cor, 12));
  formas.push(retanguloOrientado(32, 22, 14, 5, 0, cor));
  // Registro/tubo vertical (direita) com volante de válvula.
  formas.push(retangulo(73, 16, 79, 80, cor));
  formas.push(retangulo(66, 54, 86, 62, cor));
  formas.push(anel(76, 64, 12, 7, cor, 28));
  formas.push(retangulo(75, 58, 77, 70, cor));
  formas.push(retangulo(70, 63, 82, 65, cor));
  formas.push(circulo(76, 64, 3, cor, 12));
  return formas;
}

function alarmeSonoro(cor: string): FormaFace[] {
  const formas: FormaFace[] = [];
  formas.push(
    poligono(
      [
        [8, 36],
        [12, 32],
        [26, 32],
        [26, 68],
        [12, 68],
        [8, 64],
      ],
      cor,
    ),
  );
  formas.push(
    poligono(
      [
        [26, 44],
        [62, 20],
        [62, 80],
        [26, 56],
      ],
      cor,
    ),
  );
  formas.push(...traco(arcoPontos(54, 50, 20, 20, -42, 42, 8), 4.5, cor, false));
  formas.push(...traco(arcoPontos(54, 50, 29, 29, -42, 42, 8), 4.5, cor, false));
  return formas;
}

function acionadorAlarme(cor: string): FormaFace[] {
  const formas: FormaFace[] = [];
  // Placa de parede com moldura e botão central de alarme.
  formas.push(poligono(retanguloPontos(10, 10, 90, 90), cor, [retanguloPontos(18, 18, 82, 82)]));
  formas.push(circulo(43, 57, 15, cor, 24));
  // Mão vindo do canto inferior direito, com o dedo indicador apertando o botão.
  formas.push(circulo(76, 27, 15, cor, 20));
  formas.push(...traco([[96, 8], [77, 26]], 16, cor, true));
  formas.push(...traco([[69, 38], [58, 47], [47, 56]], 9, cor, true));
  formas.push(...traco([[66, 20], [58, 35]], 8.5, cor, true));
  formas.push(circulo(66, 40, 5.5, cor, 12));
  return formas;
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
  return base;
}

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

/** Desenho local do conteúdo (ainda sem encaixe final na placa). */
export function figuraDoConteudo(conteudo: ConteudoPlaca, tinta: TintaFigura): FormaFace[] {
  switch (conteudo) {
    case 'saida_direita':
      return comporSaida(tinta.cor, 0, false);
    case 'saida_diag_sup_dir':
      return comporSaida(tinta.cor, 45, false);
    case 'saida_cima':
      return comporSaida(tinta.cor, 90, false);
    case 'saida_diag_sup_esq':
      return comporSaida(tinta.cor, 135, true);
    case 'saida_esquerda':
      return comporSaida(tinta.cor, 180, true);
    case 'saida_diag_inf_esq':
      return comporSaida(tinta.cor, 225, true);
    case 'saida_baixo':
      return comporSaida(tinta.cor, 270, false);
    case 'saida_diag_inf_dir':
      return comporSaida(tinta.cor, 315, false);
    case 'saida_escada_subindo':
      return escada(tinta.cor, false);
    case 'saida_escada_descendo':
      return escada(tinta.cor, true);
    case 'extintor':
      return extintor(tinta);
    case 'mangotinho':
      return mangotinho(tinta.cor);
    case 'abrigo_hidrante':
      return abrigoHidrante(tinta.cor);
    case 'alarme_sonoro':
      return alarmeSonoro(tinta.cor);
    case 'acionador_alarme':
      return acionadorAlarme(tinta.cor);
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
