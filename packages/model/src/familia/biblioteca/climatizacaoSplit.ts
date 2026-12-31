import type { Corpo, Laco, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { BRANCO, CINZA, FINO, GRAFITE, LED, MEDIO, PRETO, corpoLivre, frente, perfilDeFrente } from './eletroFormas.ts';
import { linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Evaporadora de split de parede (hi-wall), montada como a de verdade: suporte de chapa preso na parede, corpo de ABS com o duto de
 * sopro aberto embaixo, turbina no fundo, aletas verticais, defletor horizontal entreaberto, tampas laterais e o painel frontal
 * abaulado encaixado por cima. Quase tudo é um perfil lateral (y, z) corrido ao longo de X, por isso os pontos são frações de P e A:
 * a mesma forma serve às duas famílias (base em `z0`), em qualquer medida, sem sair da caixa L × P × A.
 */

/** Extrusão ao longo de X: u do perfil = profundidade (y, da frente para a parede) e v = altura (z). */
const AO_LONGO_DE_X: Ponto3 = ['90', '0', '90'];

/** Ponto do perfil lateral: fração `a` de P mais `dy` mm, fração `b` de A mais `dz` mm. */
const pt = (a: number, b: number, dy = 0, dz = 0): Ponto2 => [`P * ${a} + ${dy}`, `A * ${b} + ${dz}`];

const lateral = (id: string, nome: string, laco: Laco, x: string, comprimento: string, aresta: string, z0: string, material: string, extra: Partial<Corpo> = {}): Corpo =>
  corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'contorno', externo: laco }, comprimento, arredondarArestas: aresta }, [x, '0', z0], material, AO_LONGO_DE_X, extra);

/** Contorno das tampas laterais: rebaixo de 8,6 mm onde o painel encaixa (folga de 1 mm = a linha de junta) e barriga até a saída de ar. */
const TAMPA: Laco = {
  tipo: 'pontos',
  cantos: [0, 1, 2, 3, 10, 11, 15],
  pontos: [
    pt(1, 0, -5, 1.5), pt(1, 1, -5, -2), pt(0.215, 1, 0, -2), pt(0.215, 0.962), pt(0.105, 0.932, 5), pt(0.03, 0.855, 8.2), pt(0.004, 0.72, 8.6), pt(0, 0.56, 8.6),
    pt(0.006, 0.43, 8.6), pt(0.016, 0.35, 8.6), pt(0.03, 0.281, 8.6), pt(0.032, 0.281, 1), pt(0.066, 0.215, 1), pt(0.14, 0.13), pt(0.29, 0.043), pt(0.5, 0, 0, 1.5),
  ],
};

/** Corpo de ABS com o vão do duto de sopro, o rebaixo do filtro em cima e o mesmo encaixe do painel; o lábio da boca é um frontal fixo. */
const CORPO: Laco = {
  tipo: 'pontos',
  curva: false,
  pontos: [
    pt(1, 0, -6, 2), pt(1, 1, -6, -2), pt(1, 1, -20, -2), pt(1, 1, -20, -14), pt(0.22, 1, 0, -14), pt(0.11, 0.92, 5), pt(0.03, 0.845, 9), pt(0.004, 0.72, 9), pt(0, 0.56, 9),
    pt(0.006, 0.43, 9), pt(0.03, 0.281, 9), pt(0.033, 0.281, 1.4), pt(0.062, 0.222, 1.4), pt(0.075, 0.212, 3), pt(0.2, 0.25), pt(0.42, 0.44), pt(0.62, 0.47), pt(0.74, 0.36), pt(0.68, 0.2), pt(0.56, 0.06), pt(0.54, 0, 0, 2),
  ],
};

/** Forro escuro do duto, 2 mm para dentro do vão: dá a boca funda em vez de um rebaixo branco. */
const FORRO: Laco = {
  tipo: 'pontos',
  curva: false,
  pontos: [
    pt(0.22, 0.25, 0, 2), pt(0.42, 0.43, 0, 2), pt(0.62, 0.46, 0, 2), pt(0.75, 0.36, 2), pt(0.69, 0.2, 2), pt(0.6, 0.1, 2),
    pt(0.6, 0.1, -3), pt(0.68, 0.21, -3), pt(0.73, 0.355, -3), pt(0.615, 0.455, 0, -3), pt(0.425, 0.425, 0, -3), pt(0.23, 0.25, 0, -3),
  ],
};

/** Painel frontal: casca de 7 mm que acompanha o abaulado, de cima até a linha de junta acima da saída de ar. */
const PAINEL: Laco = {
  tipo: 'pontos',
  cantos: [0, 7, 8, 15],
  pontos: [
    pt(0.2, 0.994), pt(0.09, 0.955), pt(0.024, 0.87, 0.6), pt(0.004, 0.72, 0.6), pt(0, 0.56, 0.6), pt(0.006, 0.43, 0.6), pt(0.016, 0.35, 0.6), pt(0.03, 0.288, 0.8),
    pt(0.03, 0.288, 7.8), pt(0.016, 0.35, 7.6), pt(0.006, 0.43, 7.6), pt(0, 0.56, 7.6), pt(0.004, 0.72, 7.6), pt(0.028, 0.862, 7), pt(0.1, 0.94, 4), pt(0.205, 0.97),
  ],
};

/** Aleta vertical do duto: chapinha que acompanha a boca, atrás do defletor. */
const ALETA: Laco = { tipo: 'pontos', curva: false, pontos: [pt(0.22, 0.105), pt(0.42, 0.13), pt(0.5, 0.2), pt(0.49, 0.37), pt(0.42, 0.42), pt(0.24, 0.265)] };

/** Defletor entreaberto: lâmina curva de 5 mm articulada no fundo da boca, com a ponta quase na horizontal. */
const DEFLETOR: Laco = {
  tipo: 'pontos',
  cantos: [0, 4, 5, 9],
  pontos: [
    pt(0.055, 0.105), pt(0.17, 0.062), pt(0.3, 0.036), pt(0.43, 0.027), pt(0.535, 0.03),
    pt(0.535, 0.03, 0, 4), pt(0.43, 0.027, 0, 5), pt(0.3, 0.036, 0, 5), pt(0.17, 0.062, 0, 5), pt(0.055, 0.105, 1, 3),
  ],
};

/** Corpos da evaporadora com a base em `z0` ('0' na mobília, 'hInst' na família de HVAC). */
export const corposEvaporadora = (z0: string): Corpo[] => [
  perfilDeFrente('suporte', 'Suporte de parede (chapa com furos)', {
    tipo: 'contorno', externo: { tipo: 'retangulo', largura: 'L - 240', altura: 'A * 0.62', raio: '6' },
    furos: [-0.375, -0.125, 0.125, 0.375].map((k): Laco => ({ tipo: 'retangulo', centro: [`(L - 240) * ${k}`, '0'], largura: '(L - 240) * 0.15', altura: 'A * 0.26', raio: '8' })),
  }, 'L / 2', `${z0} + A * 0.52`, 'P', '2', '0', 'comp_aco_galv', MEDIO),
  corpoLivre('ganchos', 'Gancho do suporte', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '34', altura: '6' }, comprimento: '10' }, ['120 + (L - 240) * (i - 0.5) / 4', 'P - 4', `${z0} + A * 0.79`], 'comp_aco_galv', undefined, { ...FINO, repetir: '4' }),

  lateral('corpoAbs', 'Corpo de ABS com o duto de sopro', CORPO, '7', 'L - 14', '0', z0, BRANCO),
  lateral('forroDuto', 'Forro do duto de sopro', FORRO, '9', 'L - 18', '0', z0, PRETO, MEDIO),
  corpoLivre('turbina', 'Turbina tangencial', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'A * 0.2', segmentos: '28' }, comprimento: 'L - 60' }, ['30', 'P * 0.585', `${z0} + A * 0.32`], GRAFITE, AO_LONGO_DE_X, MEDIO),
  lateral('aletaVertical', 'Aleta vertical do duto', ALETA, 'L * i / (n + 1) - 0.8', '1.6', '0', z0, CINZA, { ...MEDIO, repetir: 'round(L / 62)' }),
  lateral('defletor', 'Defletor horizontal (aleta entreaberta)', DEFLETOR, '15', 'L - 30', '1.6', z0, BRANCO),
  ...(['9', 'L / 2 - 3', 'L - 15'].map((x, k) => corpoLivre(`eixoDefletor${k}`, 'Eixo do defletor', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '7', segmentos: '16' }, comprimento: '6' }, [x, 'P * 0.52', `${z0} + A * 0.03 + 5`], BRANCO, AO_LONGO_DE_X, FINO))),

  lateral('tampaE', 'Tampa lateral esquerda', TAMPA, '1', '13', '2', z0, BRANCO),
  lateral('tampaD', 'Tampa lateral direita', TAMPA, 'L - 14', '13', '2', z0, BRANCO),
  lateral('painel', 'Painel frontal abaulado', PAINEL, '0', 'L', '2.4', z0, BRANCO),

  // Entrada de ar: grelha solta 1 mm acima do filtro escuro, no rebaixo do topo.
  corpoLivre('filtro', 'Filtro de ar', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L - 32', altura: 'P * 0.8 - 22' }, comprimento: '3' }, ['L / 2', 'P * 0.6 - 10', `${z0} + A - 14.5`], GRAFITE, undefined, MEDIO),
  corpoLivre('molduraTopo', 'Grelha de entrada de ar: moldura', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L - 27', altura: 'P * 0.8 - 21', espessura: '5' }, comprimento: '4' }, ['L / 2', 'P * 0.6 - 10.5', `${z0} + A - 6`], BRANCO, undefined, MEDIO),
  corpoLivre('laminaTopo', 'Grelha de entrada de ar: lâmina', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '3.4', altura: '4' }, comprimento: 'L - 33' }, ['16.5', 'P * 0.2 + 5 + (P * 0.8 - 31) * i / (n + 1)', `${z0} + A - 4.2`], BRANCO, AO_LONGO_DE_X, { ...MEDIO, repetir: 'round((P * 0.8 - 31) / 10)' }),
  corpoLivre('travessaTopo', 'Grelha de entrada de ar: travessa', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '4', altura: 'P * 0.8 - 28' }, comprimento: '3.6' }, ['L * i / (n + 1)', 'P * 0.6 - 10.5', `${z0} + A - 6.4`], BRANCO, undefined, { ...MEDIO, repetir: 'round(L / 110)' }),

  // Visor atrás do painel (só a janelinha escura aparece), LED de ligado e olho do receptor do controle.
  frente('visor', 'Visor de temperatura', 'L * 0.86 - 27', `${z0} + A * 0.44`, '54', '18', '9', '8.9 - P * 0.001', '4', '0', PRETO, MEDIO),
  frente('led', 'LED de ligado', 'L * 0.86 + 17', `${z0} + A * 0.44 + 7.2`, '3.6', '3.6', '5', '5', '1.6', '0', LED, FINO),
  frente('receptor', 'Receptor do controle remoto', 'L * 0.86 - 9', `${z0} + A * 0.385`, '18', '7', '9', '8.8 - P * 0.003', '3.4', '0', GRAFITE, FINO),

  // Saída da tubulação: recorte destacável na tampa direita e as duas linhas isoladas que entram na parede.
  corpoLivre('recorteTubo', 'Recorte destacável da tubulação', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: '52', altura: '46', espessura: '1.6', raioCanto: '6' }, comprimento: '1' }, ['L - 1.4', 'P - 36', `${z0} + 30`], CINZA, AO_LONGO_DE_X, FINO),
  ...([['tuboLiquido', 'Linha de líquido isolada', 'L - 80', '6.35', '22'], ['tuboGas', 'Linha de gás isolada', 'L - 50', '12.7', '28']] as const).flatMap(([id, nome, x, d, iso]) => [
    corpoLivre(`${id}Iso`, nome, { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: iso, diametroInterno: d, segmentos: '24' }, comprimento: '7' }, [x, 'P - 0.5', `${z0} + A - 60`], GRAFITE, ['90', '0', '0'], FINO),
    corpoLivre(id, `${nome}: cobre`, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '20' }, comprimento: '7' }, [x, 'P', `${z0} + A - 60`], 'comp_cobre', ['90', '0', '0'], FINO),
  ]),
];

/** Planta: contorno, linha do painel frontal e a boca da saída de ar tracejada (fica por baixo do aparelho). */
export const simbolosEvaporadora = (): Simbolo2D[] => [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '20'), [
  linha('0', 'P * 0.2', 'L', 'P * 0.2'),
  { tipo: 'polilinha', pontos: [['L * 0.06', 'P * 0.34'], ['L * 0.94', 'P * 0.34'], ['L * 0.94', 'P * 0.54'], ['L * 0.06', 'P * 0.54']], fechada: true, tracejado: true },
  linha('0', 'P - 12', 'L', 'P - 12'),
])];
