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

/** Pessoa correndo para a direita, em quadro local aproximado 0..42 × 0..82. */
function pessoaCorrendo(cor: string): FormaFace[] {
  const formas: FormaFace[] = [];
  formas.push(circulo(21.5, 72, 7.6, cor, 18));
  formas.push(...traco([[20.5, 63], [26, 42]], 10, cor, true));
  // Braço de trás e braço da frente, articulados.
  formas.push(...traco([[19.5, 61], [11, 57], [5, 63]], 5.4, cor, true));
  formas.push(...traco([[23, 61], [32, 57], [37, 64]], 5.4, cor, true));
  // Perna de trás e perna da frente, articuladas.
  formas.push(...traco([[24, 41], [16, 25], [8, 10]], 6, cor, true));
  formas.push(...traco([[27, 41], [34, 26], [37, 10]], 6, cor, true));
  formas.push(...traco([[8, 10], [2.5, 11]], 4.4, cor, true));
  formas.push(...traco([[37, 10], [42, 8]], 4.4, cor, true));
  return formas;
}

/** Porta entreaberta em quadro local aproximado 2..26 × 10..90. */
function portaAberta(cor: string): FormaFace[] {
  return [
    retangulo(2, 12, 8, 88, cor),
    retangulo(2, 84, 26, 90, cor),
    retangulo(20, 12, 26, 88, cor),
    poligono(
      [
        [8, 78],
        [8, 20],
        [18, 15],
        [18, 72],
      ],
      cor,
    ),
  ];
}

const PESSOA_SAIDA: CaixaFace = { x0: 0, y0: 8, x1: 42, y1: 88 };

const PESSOA_NA_SAIDA: CaixaFace = { x0: 27, y0: 10, x1: 66, y1: 86 };

function pessoaNaSaida(cor: string): FormaFace[] {
  return ajustarFormas(pessoaCorrendo(cor), PESSOA_NA_SAIDA);
}

function comporSaida(cor: string, graus: number, espelhar: boolean): FormaFace[] {
  let base = [...portaAberta(cor), ...pessoaNaSaida(cor)];
  if (espelhar) base = mapearFormas(base, ([x, y]) => [100 - x, y]);
  const centroSeta = espelhar ? 18 : 82;
  return [...base, seta(centroSeta, 50, 30, 9, 22, 13, graus, cor)];
}

function escada(cor: string, descendo: boolean): FormaFace[] {
  const pessoa = ajustarFormas(pessoaCorrendo(cor), PESSOA_SAIDA);
  const degraus: PontoFace[] = descendo
    ? [
        [46, 66],
        [46, 56],
        [57, 56],
        [57, 46],
        [68, 46],
        [68, 36],
        [79, 36],
        [79, 26],
        [92, 26],
        [92, 14],
      ]
    : [
        [46, 14],
        [46, 26],
        [57, 26],
        [57, 38],
        [68, 38],
        [68, 50],
        [79, 50],
        [79, 62],
        [92, 62],
        [92, 74],
      ];
  return [
    ...pessoa,
    ...traco(degraus, 5.2, cor, true),
    seta(72, 82, 24, 8, 18, 10, descendo ? -45 : 45, cor),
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
  // Suporte em L e carretel com rolos concêntricos, cubo e bico.
  formas.push(...traco([[16, 14], [16, 84], [48, 84]], 6, cor, true));
  formas.push(retangulo(9, 9, 30, 15, cor));
  formas.push(anel(48, 50, 30, 25, cor, 36));
  formas.push(anel(48, 50, 18, 13, cor, 28));
  formas.push(circulo(48, 50, 5, cor, 14));
  formas.push(...traco([[72, 66], [82, 74], [90, 80]], 5.2, cor, true));
  formas.push(retanguloOrientado(91, 81, 14, 8, 40, cor));
  return formas;
}

function abrigoHidrante(cor: string): FormaFace[] {
  const formas: FormaFace[] = [];
  // Armário em quadro, tubo de hidrante com volante e carretel abrigado.
  formas.push(poligono(retanguloPontos(8, 8, 92, 92), cor, [retanguloPontos(16, 16, 84, 84)]));
  formas.push(retangulo(64, 17, 72, 83, cor));
  formas.push(
    poligono(
      [
        [60, 58],
        [76, 58],
        [79, 61],
        [79, 67],
        [76, 70],
        [60, 70],
        [57, 67],
        [57, 61],
      ],
      cor,
    ),
  );
  formas.push(anel(68, 64, 12, 8, cor, 24));
  formas.push(retangulo(57, 62, 79, 66, cor));
  formas.push(retangulo(66, 53, 70, 75, cor));
  formas.push(anel(37, 48, 20, 17, cor, 28));
  formas.push(anel(37, 48, 13, 10, cor, 24));
  formas.push(circulo(37, 48, 4, cor, 12));
  formas.push(retangulo(54, 46, 65, 50, cor));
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
  return [
    poligono(retanguloPontos(16, 16, 84, 84), cor, [retanguloPontos(25, 25, 75, 75)]),
    anel(50, 50, 18, 12, cor, 28),
    circulo(50, 50, 5, cor, 14),
  ];
}

function telefoneEmergencia(cor: string): FormaFace[] {
  const base: FormaFace[] = [
    // Aparelho visto de lado, depois inclinado a 45 graus.
    poligono(
      [
        [8, 30],
        [10, 28],
        [22, 28],
        [24, 30],
        [24, 46],
        [22, 48],
        [10, 48],
        [8, 46],
      ],
      cor,
    ),
    poligono(
      [
        [76, 30],
        [78, 28],
        [90, 28],
        [92, 30],
        [92, 46],
        [90, 48],
        [78, 48],
        [76, 46],
      ],
      cor,
    ),
    ...traco([[16, 46], [28, 66], [50, 74], [72, 66], [84, 46]], 9, cor, true),
  ];
  const a = (45 * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return mapearFormas(base, ([x, y]) => {
    const dx = x - 50;
    const dy = y - 50;
    return [50 + dx * c - dy * s, 50 + dx * s + dy * c];
  });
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
  simbolo.push(
    poligono(
      [
        [64, 86],
        [59, 76],
        [62, 72],
        [56, 73],
        [54, 64],
        [59, 58],
        [65, 57],
        [70, 61],
        [71, 68],
        [68, 70],
        [69, 77],
        [66, 80],
      ],
      cor,
    ),
  );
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
