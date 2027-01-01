import type { Corpo, Perfil, Ponto3 } from '../tiposCorpo.ts';
import { ACO, ALUMINIO, curvo, DOIS_LADOS, EIXO_D, EIXO_T, em, emVolta, naDirecao, naTraseira, oitavado, peca, PRETO, QUADRO, quando, redondo, tubo, X, ZERO, type YZ } from './bicicletaApoio.ts';

/*
 * Acessórios: para-lamas de lâmina curva presos na coroa do garfo e na ponte, com varetas até as gancheiras; bagageiro de tubo de
 * 10 mm sobre a roda de trás, apoiado nas gancheiras e na traseira; descanso lateral na traseira esquerda, aberto e tocando o piso.
 */

const LAMA = 'paralamas';
const BAG = 'bagageiro';

/** Lâmina do para-lama: meia-cana rasa de 1,5 mm com as bordas viradas para o pneu. `s` é o sentido de "para dentro". */
const lamina = (s: 1 | -1): Perfil => {
  const pts = ([[-0.5, 9], [-0.42, 3], [-0.24, 0.4], [0, 0], [0.24, 0.4], [0.42, 3], [0.5, 9]] as const);
  const f = (esp: number): [string, string][] => pts.map(([u, v]) => [`(pneu + 9) * ${u} ${u < 0 ? '+' : '-'} ${u === 0 ? 0 : esp * 0.7}`, String(s * (v + esp))]);
  const fora = f(0), dentro = f(1.6).reverse();
  return { tipo: 'poligono', pontos: s === 1 ? [...fora, ...dentro].reverse() : [...fora, ...dentro] };
};

const arco = (c: YZ, r: string, de: number, ate: number, n: number, x: number | string = 0): Ponto3[] =>
  Array.from({ length: n + 1 }, (_, k) => em(x, emVolta(c, r, String(Math.round((de + ((ate - de) * k) / n) * 100) / 100))));

const paralama = (r: 'd' | 't', c: YZ, de: number, ate: number, s: 1 | -1, varetas: number[]): Corpo[] => {
  const nome = r === 'd' ? 'da frente' : 'de trás';
  return [
    peca(`${r}Lama`, `Para-lama ${nome}`, { tipo: 'varredura', perfil: lamina(s), caminho: { pontos: arco(c, 'rp + 13', de, ate, 36) } }, ZERO, QUADRO, undefined, quando(LAMA)),
    ...varetas.map((g) => tubo(`${r}LamaVareta${g}`, `Para-lama ${nome}: vareta`, em(r === 'd' ? 61 : 74, emVolta(c, '16', r === 'd' ? '30' : '60')), em('pneu / 2 + 3', emVolta(c, 'rp + 6', String(g))), '3.5', ACO, quando(LAMA, DOIS_LADOS), 8)),
  ];
};

/** Altura do tampo do bagageiro: folga para o para-lama. */
const ZB = 'zE + rp + 44';
const YB0 = 'yT - 165';
const YB1 = 'yT + 195';
const MEIA = '62';

const bagageiro = (): Corpo[] => {
  const q = quando(BAG);
  const par = quando(BAG, DOIS_LADOS);
  return [
    peca('bagAro', 'Bagageiro: aro de tubo', {
      tipo: 'varredura', perfil: redondo('10', 12),
      caminho: { fechado: true, pontos: [[X(0), YB0, ZB], [X(`${MEIA}`), YB0, ZB], [X(`${MEIA}`), YB1, ZB], [X(-62), YB1, ZB], [X(-62), YB0, ZB]], raios: ['28', '34', '34', '28', '0'], segmentosPorCurva: '6' },
    }, ZERO, PRETO, undefined, q),
    tubo('bagLongarina', 'Bagageiro: longarina', [X(-31), YB0, ZB], [X(-31), YB1, ZB], '7', PRETO, quando(BAG, { matriz: { tipo: 'linear', quantidade: '3', passo: ['31', '0', '0'] } }), 10),
    ...['0.3', '0.62'].map((k, i) => tubo(`bagTravessa${i}`, 'Bagageiro: travessa', [X(-62), `${YB0} + 360 * ${k}`, `${ZB} - 4`], [X(62), `${YB0} + 360 * ${k}`, `${ZB} - 4`], '7', PRETO, q, 10)),
    curvo('bagPernaA', 'Bagageiro: perna', [em(62, [`yT - 62`, ZB]), em(70, ['yT - 52', `${ZB} - 40`]), em(80, ['yT - 8', 'zE + 60']), em(77, ['yT - 2', 'zE + 22'])], redondo('10', 12), PRETO, par),
    curvo('bagPernaB', 'Bagageiro: perna de trás', [em(62, ['yT + 120', ZB]), em(71, ['yT + 108', `${ZB} - 40`]), em(81, ['yT + 14', 'zE + 74']), em(77, ['yT + 2', 'zE + 30'])], redondo('10', 12), PRETO, par),
    curvo('bagTirante', 'Bagageiro: tirante até o quadro', [em(30, [YB0, ZB]), em(26, [`${YB0} - 30`, `${ZB} - 6`]), em('canote / 2 + 6', ['yMC + (tuboSelim - 56) * cosS + 4', 'zMC + (tuboSelim - 56) * senS'])], redondo('8', 10), ALUMINIO, par),
    peca('bagRefletor', 'Bagageiro: refletor traseiro', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '86', altura: '34', raio: '8' }, comprimento: '9', chanfrarArestas: '2.5' }, [X(0), `${YB1} + 13`, `${ZB} - 20`], 'comp_vermelho_incendio', ['90', '0', '0'], q),
    peca('bagRefletorChapa', 'Bagageiro: chapa do refletor', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '90', altura: '42', raio: '8' }, comprimento: '3' }, [X(0), `${YB1} + 5`, `${ZB} - 18`], PRETO, ['90', '0', '0'], q),
  ];
};

const descanso = (): Corpo[] => {
  const q = quando('descanso');
  const topo = naTraseira('traseira - 105', '-6');
  return [
    peca('descansoFixa', 'Descanso: fixação na traseira', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '20', altura: '52', raio: '5' }, comprimento: '34', chanfrarArestas: '3' }, [X('pneu / 2 + 34'), topo[0], `${topo[1]} - 20`], PRETO, undefined, q),
    peca('descansoPerna', 'Descanso lateral', {
      tipo: 'varreduraMesclada', perfilA: redondo('17', 14), perfilB: redondo('13', 14),
      caminho: { suave: true, pontos: [[X('pneu / 2 + 40'), topo[0], `${topo[1]} - 8`], [X('pneu / 2 + 54'), `${topo[0]} - 6`, `${topo[1]} - 46`], [X('pneu / 2 + 54 + zE * 0.28'), `${topo[0]} - 34`, '14']] },
    }, ZERO, ALUMINIO, undefined, q),
    peca('descansoSapata', 'Descanso: sapata de borracha', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '30', altura: '24', raio: '8' }, comprimento: '18', chanfrarArestas: '4' }, [X('pneu / 2 + 55 + zE * 0.28'), `${topo[0]} - 35`, '0'], PRETO, undefined, q),
  ];
};

/** Chapa que prende o para-lama da frente na coroa do garfo. */
const presilha = curvo('dLamaPresilha', 'Para-lama da frente: presilha na coroa', [em(0, naDirecao('tuboDir + 24', '10')), em(0, naDirecao('tuboDir + 26', '30')), em(0, naDirecao('tE - rp - 15', '30 + avanco * 0.3')), em(0, naDirecao('tE - rp - 15', '46 + avanco * 0.3'))], oitavado('18', '3', '0.5'), ACO, quando(LAMA), 3);

export const CORPOS_ACESSORIOS: Corpo[] = [
  presilha,
  ...paralama('d', EIXO_D, 104, -14, -1, [8, -8]), ...paralama('t', EIXO_T, 186, 16, 1, [34, 20]), ...bagageiro(), ...descanso(),
];
