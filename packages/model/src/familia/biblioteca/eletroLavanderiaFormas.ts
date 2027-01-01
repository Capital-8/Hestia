import type { Corpo, Laco, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { corpoLivre, CROMO, disco, FINO, frente, FUME, gabinete, GRAFITE, INOX, MEDIO, perfilDeFrente, PRETO, quatroPes } from './eletroFormas.ts';

/*
 * Partes comuns da lavadora e da secadora de carga frontal, na ordem em que a fábrica monta: base com pés, duas laterais de chapa
 * dobrada, chapa da frente com o furo da porta, traseira rebaixada (as mangueiras e o duto correm dentro do rebaixo), tampo, painel,
 * tambor e porta. `yF` é a face da chapa da frente: a porta e o seletor avançam dela até y = 0. Tudo em fórmulas (mm).
 */

type Ex = string;
type Extra = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;

/** Folga dos pés, altura do painel e do tampo: iguais nas duas máquinas. */
export const Z_BASE = '17';
export const Z_PAINEL = 'A - 136';
export const H_PAINEL = '106';
/** Plano da traseira de chapa, 38 mm para dentro da profundidade nominal. */
export const Y_TRAS = 'P - 38';
/** Luz do visor e serigrafia do painel. */
export const ACESO = 'comp_difusor_branco_aceso';

export const ret = (cx: Ex, cz: Ex, largura: Ex, altura: Ex, raio: Ex): Laco => ({ tipo: 'retangulo', centro: [cx, cz], largura, altura, raio });
const circ = (diametro: Ex, segmentos = '48'): Laco => ({ tipo: 'circulo', diametro, segmentos });

/** Placa miúda de quinas vivas: em detalhe deste tamanho o arredondado só gastaria triângulos. */
export function plaqueta(id: string, nome: string, cx: Ex, cz: Ex, largura: Ex, altura: Ex, yTras: Ex, esp: Ex, material: string, extra: Extra = {}): Corpo {
  return corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura }, comprimento: esp }, [cx, yTras, cz], material, ['90', '0', '0'], extra);
}

/** Vidro do painel: placa fumê 0,6 mm à frente do fundo preto, para a serigrafia ficar sobre o vidro. `y` é a face do painel. */
export const vidroDoPainel = (x: Ex, w: Ex, y: Ex): Corpo[] => [
  frente('painelFundo', 'Painel: fundo preto', x, 'A - 126', w, '86', `${y} + 1`, '2', '6', '0', PRETO),
  frente('painelVidro', 'Painel: vidro', x, 'A - 126', w, '86', `${y} - 1.6`, '1.6', '6', '0.5', FUME),
];

/** Peça torneada de eixo horizontal: `pontos` = (raio, avanço para quem olha) a partir de `y`; `atras` vira o avanço para a parede. */
export function torneado(id: string, nome: string, cx: Ex, y: Ex, cz: Ex, pontos: Ponto2[], material: string, segmentos = '48', extra: Extra = {}, atras = false): Corpo {
  return corpoLivre(id, nome, { tipo: 'revolucao', angulo: '360', segmentos, perfil: { tipo: 'poligono', pontos } }, [cx, y, cz], material, [atras ? '-90' : '90', '0', '0'], extra);
}

/** Lateral de chapa: quina de trás dobrada em raio e aba de 30 mm virada para dentro, onde a traseira é parafusada. */
function lateral(id: string, nome: string, espelho: boolean, y0: Ex): Corpo {
  const x = (v: string): Ex => (espelho ? `L - ${v}` : v);
  const volta: Ponto2[] = [
    [x('1.5'), y0], [x('7'), y0], [x('7'), 'P - 12'], [x('30'), 'P - 7'], [x('30'), 'P - 2'],
    [x('11.5'), 'P - 2'], [x('6.5'), 'P - 3.3'], [x('2.8'), 'P - 7'], [x('1.5'), 'P - 12'],
  ];
  return corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: espelho ? [...volta].reverse() : volta }, comprimento: 'A - 28 - 17' }, ['0', '0', Z_BASE], 'acab');
}

/** Almofada estampada da lateral: enrijece a chapa e quebra o pano liso. */
const estampo = (id: string, x: Ex): Corpo => corpoLivre(id, 'Lateral: estampo de reforço', {
  tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P - 190', altura: 'A - 230', raioCanto: '26' }, comprimento: '2.4', chanfrarArestas: '1.1',
}, [x, 'P / 2 + 20', 'A / 2'], 'acab', ['90', '0', '90'], MEDIO);

/** Gabinete completo menos o tambor e a porta. `furo` é o diâmetro do furo da porta na chapa da frente, `zc` a altura do centro e `zFrente` a base da chapa. */
export function gabineteDeChapa(yF: Ex, furo: Ex, zc: Ex, zFrente: Ex): Corpo[] {
  const hF = `${Z_PAINEL} - 2 - ${zFrente}`;
  const cz = `${zFrente} + (${hF}) / 2`;
  return [
    ...quatroPes(Z_BASE, '42', '55', '95', PRETO),
    gabinete('base', 'Base do gabinete', '4', `${yF} + 4`, '16', 'L - 8', `P - ${yF} - 12`, '14', '6', '0', PRETO),
    lateral('latE', 'Lateral esquerda de chapa dobrada', false, `${yF} + 21`),
    lateral('latD', 'Lateral direita de chapa dobrada', true, `${yF} + 21`),
    estampo('estampoE', '0'),
    estampo('estampoD', 'L - 2.4'),
    perfilDeFrente('chapaFrente', 'Chapa da frente com o furo da porta', {
      tipo: 'contorno', externo: ret('0', '0', 'L', hF, '7'), furos: [{ ...circ(furo), centro: ['0', `${zc} - (${cz})`] } as Laco],
    }, 'L / 2', cz, `${yF} + 20`, '20', '6', 'acab'),
    frente('traseira', 'Chapa traseira', '6', '20', 'L - 12', 'A - 50', `${Y_TRAS} + 4`, '4', '2', '0', 'comp_aco_galv'),
    gabinete('tampo', 'Tampo: moldura', '0', `${yF} - 6`, 'A - 28', 'L', `P - 2 - (${yF} - 6)`, '27', '12', '7', 'acab'),
    gabinete('tampoChapa', 'Tampo: chapa de cima', '16', `${yF} + 12`, 'A - 5', 'L - 32', `P - ${yF} - 34`, '5', '10', '0', 'acab', MEDIO),
  ];
}

/** Tambor de inox: boca voltada, parede e fundo com ressalto do cubo. `yB` é a boca, `yFim` o fundo, `rb` e `rd` os raios. */
export function tambor(cx: Ex, zc: Ex, yB: Ex, yFim: Ex, rb: Ex, rd: Ex, batedor: number, paredeFurada: boolean): Corpo[] {
  const f = `((${yFim}) - (${yB}))`;
  const furos = (id: string, n: string, raio: Ex, y: Ex, noFundo: boolean): Corpo => corpoLivre(id, 'Tambor: furos', {
    tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '8' }, comprimento: '2',
  }, [cx, y, `${zc} - ${raio}`], PRETO, noFundo ? ['90', '0', '0'] : undefined, {
    ...FINO, matriz: { tipo: 'circular', quantidade: n, eixo: 'y', angulo: '360', centro: [cx, y, zc] },
  });
  return [
    torneado('tambor', 'Tambor de inox', cx, yB, zc, [
      [rb, '0'], [`${rd} - 12`, '-4'], [`${rd} - 4`, '-9'], [rd, '-18'], [rd, `-${f}`], ['0', `-${f}`],
      ['0', `-${f} + 22`], ['26', `-${f} + 22`], ['40', `-${f} + 16`], [`${rd} * 0.5`, `-${f} + 5`], [`${rd} - 14`, `-${f} + 4`],
      [`${rd} - 5`, `-${f} + 8`], [`${rd} - 3`, `-${f} + 16`], [`${rd} - 3`, '-20'], [`${rd} - 7`, '-13'], [`${rd} - 14`, '-8'], [rb, '-4'],
    ], INOX, '40'),
    corpoLivre('batedor', 'Tambor: batedor', {
      tipo: 'extrusao', comprimento: `${f} - 50`,
      perfil: { tipo: 'poligono', raioCanto: '5', pontos: [['-32', '-6'], ['32', '-6'], ['11', String(batedor)], ['-11', String(batedor)]] },
    }, [cx, `${yFim} - 14`, `${zc} - (${rd}) + 4`], INOX, ['90', '0', '0'], {
      ...MEDIO, matriz: { tipo: 'circular', quantidade: '3', eixo: 'y', angulo: '360', centro: [cx, '0', zc] },
    }),
    ...(paredeFurada ? [0.24, 0.46, 0.68].map((t, k) => furos(`furosP${k + 1}`, '36', `(${rd}) + 3.6`, `${yB} + ${f} * ${t}`, false)) : []),
    ...([[0.42, '14'], [0.6, '20'], [0.78, '28']] as const).map(([r, n], k) => furos(`furosF${k + 1}`, n, `(${rd}) * ${r}`, `${yFim} - 3.4`, true)),
  ];
}

/** Aro da porta: perfil abaulado que nasce a 2 mm da chapa. `h` é o avanço; `R` e `ri` os raios de fora e de dentro. */
export function aroDaPorta(cx: Ex, zc: Ex, yF: Ex, R: Ex, ri: Ex, h: number, material: string): Corpo {
  return torneado('aroPorta', 'Porta: aro', cx, yF, zc, [
    [`${ri}`, '2'], [`${R} - 3`, '2'], [R, '5'], [R, String(h * 0.5)], [`${R} - 1.4`, String(h * 0.68)], [`${R} - 5`, String(h * 0.84)],
    [`${R} - 11`, String(h * 0.95)], [`${R} - 19`, String(h)], [`${ri} + 14`, String(h * 0.97)], [`${ri} + 6`, String(h * 0.88)], [`${ri} + 1.5`, String(h * 0.72)], [ri, String(h * 0.5)],
  ], material);
}

/** Cúpula da porta: calota rasa de `v0` na borda a `v1` no centro, com 5 mm de vidro. */
export function cupula(id: string, nome: string, cx: Ex, zc: Ex, yF: Ex, r: Ex, v0: number, v1: number, material: string): Corpo {
  const fora = [1, 0.88, 0.74, 0.58, 0.4, 0.2, 0].map((t) => [t, v0 + (v1 - v0) * (1 - t * t)] as const);
  // units-ok: coordenada do contorno gravada como fórmula, não é texto de tela
  const p = (t: number, v: number): Ponto2 => [t === 0 ? '0' : `(${r}) * ${t}`, v.toFixed(2)];
  return torneado(id, nome, cx, yF, zc, [...fora.map(([t, v]) => p(t, v)), ...[...fora].reverse().map(([t, v]) => p(t, v - 5))], material);
}

/** Pega curva presa no aro, do lado oposto à dobradiça (`giro` em graus: 0 = direita, 180 = esquerda). */
export function pegaDaPorta(cx: Ex, zc: Ex, yF: Ex, R: Ex, h: number, giro: number, material: string): Corpo {
  const abre = 40;
  return corpoLivre('pegaPorta', 'Porta: pega', {
    tipo: 'revolucao', angulo: String(abre), segmentos: '14',
    perfil: { tipo: 'poligono', pontos: [[`${R} - 30`, String(h - 8)], [`${R} - 1`, String(h - 14)], [`${R} + 7`, String(h - 10)], [`${R} + 8`, String(h - 4)], [`${R} + 4`, String(h - 0.8)], [`${R} - 3`, String(h)], [`${R} - 20`, String(h)], [`${R} - 26`, String(h - 1.2)]] },
  }, [cx, yF, zc], material, ['90', String(abre / 2 + giro), '0'], MEDIO);
}

/** Dobradiça: duas abas na chapa e o pino vertical entre elas. `lado` -1 = esquerda, 1 = direita. */
export function dobradica(cx: Ex, zc: Ex, yF: Ex, R: Ex, lado: -1 | 1): Corpo[] {
  const eixo = `${cx} + ${lado} * (${R} + 4)`;
  return [
    ...([['Sup', 24], ['Inf', -52]] as const).map(([s, dz]) => plaqueta(`aba${s}`, 'Dobradiça: aba', eixo, `${zc} + ${dz + 14}`, '30', '28', `${yF} + 1`, '6', CROMO, MEDIO)),
    corpoLivre('pino', 'Dobradiça: pino', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '11', segmentos: '16' }, comprimento: '104', arredondarArestas: '1.5' }, [eixo, `${yF} - 8`, `${zc} - 52`], CROMO, undefined, MEDIO),
  ];
}

/** Seletor torneado com aro, serrilha de pega, marca e escala de programas em volta. */
export function seletor(cx: Ex, cz: Ex, y: Ex): Corpo[] {
  const volta = (quantidade: string, angulo: string): Extra => ({ matriz: { tipo: 'circular', quantidade, eixo: 'y', angulo, centro: [cx, '0', cz] } });
  return [
    torneado('seletorAro', 'Seletor: aro', cx, y, cz, [['24', '-1'], ['34', '-1'], ['34', '1.5'], ['32.5', '3'], ['30', '3.4'], ['24', '3']], CROMO, '40', MEDIO),
    torneado('seletor', 'Seletor de programas', cx, y, cz, [['0', '-1'], ['27.5', '-1'], ['27', '15'], ['26', '18'], ['23.5', '19.8'], ['20', '20'], ['17', '18.8'], ['0', '18.2']], 'comp_branco_eletrico', '40', MEDIO),
    plaqueta('seletorMarca', 'Seletor: marca de posição', cx, `${cz} + 15`, '2.4', '12', `${y} - 17.5`, '2.6', GRAFITE, FINO),
    plaqueta('seletorEscala', 'Seletor: programas', cx, `${cz} + 39`, '1.6', '5', `${y} + 0.6`, '1.2', GRAFITE, { ...FINO, ...volta('16', '360') }),
  ];
}

/** Algarismos de sete segmentos num traço só, em células de 1 × 2 (multiplicadas por `m`). */
const N2: ReadonlyArray<readonly [number, number]> = [[0, 0], [1, 0], [1, 0.2], [0.2, 0.2], [0.2, 0.9], [1, 0.9], [1, 2], [0, 2], [0, 1.8], [0.8, 1.8], [0.8, 1.1], [0, 1.1]];
const N5 = N2.map(([u, v]) => [1 - u, v] as const).reverse();
const N1: ReadonlyArray<readonly [number, number]> = [[0.4, 0], [0.62, 0], [0.62, 2], [0.4, 2]];

/** Visor digital aceso, "1:25", e a fileira de teclas de toque. `x` e `w` são a faixa livre à direita do seletor. */
export function visorETeclas(x: Ex, w: Ex, cz: Ex, y: Ex): Corpo[] {
  const m = 11;
  // units-ok: coordenada do contorno gravada como fórmula, não é texto de tela
  const algarismo = (id: string, pts: ReadonlyArray<readonly [number, number]>, dx: number): Corpo => perfilDeFrente(id, 'Visor: algarismo', { tipo: 'poligono', pontos: pts.map(([u, v]): Ponto2 => [String(+(u * m).toFixed(2)), String(+(v * m).toFixed(2))]) }, `${x} + ${dx + 12}`, `${cz} + 4`, `${y} + 0.4`, '1.4', '0', ACESO, FINO);
  return [
    algarismo('n1', N1, 0), algarismo('n2', N2, 21), algarismo('n5', N5, 38),
    disco('dp', 'Visor: dois-pontos', `${x} + 27.5`, `${cz} + 11`, `${y} + 0.4`, '2.6', '1.4', '0', ACESO, { ...FINO, matriz: { tipo: 'linear', quantidade: '2', passo: ['0', '0', '8'] } }),
    perfilDeFrente('teclas', 'Teclas de toque', { tipo: 'anel', diametroExterno: '10', diametroInterno: '7.6', segmentos: '16' }, `${x} + 17`, `${cz} - 20`, `${y} + 0.4`, '1.2', '0', ACESO, { ...FINO, matriz: { tipo: 'linear', quantidade: '4', passo: [`(${w} - 62) / 4`, '0', '0'] } }),
    perfilDeFrente('ligar', 'Tecla iniciar', { tipo: 'anel', diametroExterno: '24', diametroInterno: '21', segmentos: '28' }, `${x} + ${w} - 24`, `${cz} + 15`, `${y} + 0.4`, '1.2', '0', ACESO, FINO),
    perfilDeFrente('ligarSinal', 'Tecla iniciar: sinal', { tipo: 'poligono', pontos: [['-3', '-5'], ['5', '0'], ['-3', '5']] }, `${x} + ${w} - 24`, `${cz} + 15`, `${y} + 0.4`, '1.2', '0', ACESO, FINO),
  ];
}

/** Placa de frente com recortes: `furos` em coordenadas a partir do centro da placa. */
export function placaRecortada(id: string, nome: string, z: Ex, h: Ex, yTras: Ex, esp: Ex, furos: Laco[], aresta: Ex): Corpo {
  const perfil: Perfil = { tipo: 'contorno', externo: ret('0', '0', 'L', h, '6'), furos };
  return perfilDeFrente(id, nome, perfil, 'L / 2', `${z} + ${h} / 2`, yTras, esp, aresta, 'acab');
}

/** Parafusos da tampa traseira nos quatro cantos. */
export const parafusos = (x0: Ex, x1: Ex, z0: Ex, z1: Ex): Corpo[] => ([[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const).map(([x, z], k) => corpoLivre(`paraf${k + 1}`, 'Traseira: parafuso', {
  tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '12' }, comprimento: '3.5', arredondarArestas: '1',
}, [x, `${Y_TRAS} + 5`, z] as Ponto3, CROMO, ['-90', '0', '0'], FINO));
