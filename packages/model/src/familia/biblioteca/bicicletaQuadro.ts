import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import {
  ACO, ALUMINIO, chapaDeLado, curvo, DOIS_LADOS, EIXO_D, EIXO_T, em, INOX, MC, naDirecao, naEscora, naTraseira, noSelim, oitavado, peca, PRETO, QUADRO, quando,
  redondo, ROT_DIRECAO, ROT_SELIM, transversal, tubo, ZERO,
} from './bicicletaApoio.ts';

/*
 * Quadro diamante soldado e garfo. Os tubos entram uns nos outros como na boca de lobo da solda: o superior e o inferior morrem no
 * tubo de direção, o inferior e o do selim na caixa do movimento central, e as traseiras (em par) abrem em volta do pneu até as
 * gancheiras de 135 mm. Garfo rígido de duas lâminas ou de suspensão (coroa, hastes, canelas e arco).
 */

const TUBO = 'tuboInf';
const SUP = 'tuboInf * 0.82';
const SEL = '(canote + 4)';
const DIR = 'max(38, tuboInf + 4)';
/** Folga lateral do tubo ao plano da roda. */
const ABRE = 'pneu / 2';
const SUSP = 'garfo == "suspensao"';
const RIGIDO = 'garfo == "rigido"';

const quadro = (): Corpo[] => [
  tubo('tuboDirecao', 'Quadro: tubo de direção', em(0, naDirecao('0')), em(0, naDirecao('tuboDir')), DIR, QUADRO, {}, 32),
  tubo('tuboSuperior', 'Quadro: tubo superior', em(0, naDirecao('tuboInf * 0.5 + 3')), em(0, noSelim('tuboSelim - 46')), SUP, QUADRO, {}, 28),
  tubo('tuboInferior', 'Quadro: tubo inferior', em(0, naDirecao('tuboDir - tuboInf * 0.5 - 2')), em(0, MC), TUBO, QUADRO, {}, 32),
  tubo('tuboSelimQ', 'Quadro: tubo do selim', em(0, MC), em(0, noSelim('tuboSelim')), SEL, QUADRO, {}, 28),
  transversal('caixaMC', 'Quadro: caixa do movimento central', MC, -36.5, '73', '44', QUADRO, {}, 32, '1'),
  transversal('copoMC', 'Movimento central: copos', MC, -39.5, '79', '40', PRETO, {}, 28, '1'),

  // Traseiras em par: saem quase juntas, abrem na altura do pneu e seguem até a gancheira.
  curvo('traseiraInf', 'Quadro: traseira inferior', [
    em(25, naTraseira('6')), em(`${ABRE} + 3`, naTraseira('traseira - rp - 14')), em(`${ABRE} + 12`, naTraseira('traseira - rp + 26')),
    em(`${ABRE} + 20`, naTraseira('traseira - rp + 95')), em(66, naTraseira('traseira - 40')),
  ], oitavado('15', '23', '7'), QUADRO, DOIS_LADOS),
  curvo('traseiraSup', 'Quadro: traseira superior', [
    em('canote * 0.42', naEscora('cE - 4')), em(`max(${ABRE} - 4, 20)`, naEscora('cE - 34')), em(`${ABRE} + 11`, naEscora('rp - 32')),
    em(`max(${ABRE} + 17, 46)`, naEscora('cE * 0.5')), em(67, naEscora('40')),
  ], redondo('15', 12), QUADRO, DOIS_LADOS, 4),
  tubo('ponteSup', 'Quadro: ponte da traseira superior', em(`-(${ABRE} + 2)`, naEscora('rp + 20')), em(`${ABRE} + 2`, naEscora('rp + 20')), '10', QUADRO, {}, 14),
  chapaDeLado('gancheira', 'Quadro: gancheira', EIXO_T, [[19, 2], [14, 15], [2, 20], [-14, 24], [-26, 33], [-35, 38], [-42, 30], [-36, 20], [-32, 12], [-38, 5], [-52, 3], [-52, -13], [-30, -15], [-6, -18], [8, -17], [17, -9]], 63.5, '8', QUADRO, DOIS_LADOS, '1'),
  chapaDeLado('gancheiraCambio', 'Gancheira do câmbio', EIXO_T, [[14, 9], [17, -2], [17, -14], [19, -26], [15, -33], [7, -33], [3, -26], [1, -14], [-10, -10], [-13, 1], [-7, 11], [5, 14]], -76, '5', PRETO, {}, '0.8'),
  transversal('eixoTras', 'Eixo da roda de trás', EIXO_T, -79, '158', '9', ACO, {}, 14),
  transversal('porcaTras', 'Porca do eixo de trás', EIXO_T, 71.5, '7', '18', PRETO, DOIS_LADOS, 20, '1.2'),

  // Canote, abraçadeira com alavanca e movimento de direção.
  tubo('canoteTubo', 'Canote do selim', em(0, noSelim('tuboSelim - 60')), em(0, noSelim('topoSelim - 64')), 'canote', 'corMetal', {}, 24),
  peca('abracadeira', 'Abraçadeira do canote', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: `${SEL} + 8`, segmentos: '28' }, comprimento: '15', chanfrarArestas: '1.5' }, em(0, noSelim('tuboSelim - 9')), PRETO, ROT_SELIM),
  curvo('abracadeiraAlavanca', 'Alavanca da abraçadeira', [em(`${SEL} / 2 - 2`, noSelim('tuboSelim - 1', '12')), em(`${SEL} / 2 + 9`, noSelim('tuboSelim - 1', '8')), em(`${SEL} / 2 + 9`, noSelim('tuboSelim', '-22'))], oitavado('5', '10', '2'), PRETO),
  tubo('caixaDirSup', 'Movimento de direção: copo de cima', em(0, naDirecao('-11')), em(0, naDirecao('1')), `${DIR} + 3`, PRETO, {}, 28),
  tubo('caixaDirInf', 'Movimento de direção: copo de baixo', em(0, naDirecao('tuboDir - 1')), em(0, naDirecao('tuboDir + 12')), `${DIR} + 3`, PRETO, {}, 28),
];

/** Bloco no quadro do eixo de direção: `s` é a cota de baixo e `o` o avanço do centro. */
const noEixo = (id: string, nome: string, forma: Corpo['forma'], s: string, o: string, material: string, extra: Partial<Corpo> = {}): Corpo =>
  peca(id, nome, forma, em(0, naDirecao(s, o)), material, ROT_DIRECAO, extra);

const PERNA = `(${ABRE} + 35)`;
const RECUO = 'avanco - 11';
const perna = (s: string, extraO = 0): Ponto3 => em(PERNA, naDirecao(s, `${RECUO} ${extraO < 0 ? '-' : '+'} ${Math.abs(extraO)}`));

/** Suspensão: coroa forjada, hastes de 32 mm que entram nas canelas, arco por cima do pneu. */
const garfoSuspensao = (): Corpo[] => {
  const q = quando(SUSP);
  const par = quando(SUSP, DOIS_LADOS);
  return [
    noEixo('coroaGarfo', 'Garfo: coroa', {
      tipo: 'extrusao', comprimento: '28', chanfrarArestas: '5',
      perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: ([[1, -21], [1, 12], [0.72, 21], [0.3, 32], [-0.3, 32], [-0.72, 21], [-1, 12], [-1, -21], [-0.72, -24], [0.72, -24]] as const).map(([u, v]) => [`(${PERNA} + 21) * ${u}`, String(v)]) } },
    }, 'tuboDir + 38', RECUO, 'corGarfo', q),
    tubo('haste', 'Garfo: haste', perna('tuboDir + 14'), perna('tE - rp + 110'), '32', INOX, par, 24),
    tubo('hasteTampa', 'Garfo: tampa da haste', perna('tuboDir + 7'), perna('tuboDir + 13'), '25', PRETO, par, 20),
    peca('canela', 'Garfo: canela', {
      tipo: 'varreduraMesclada', perfilA: redondo('41', 24), perfilB: { tipo: 'retangulo', largura: '30', altura: '37', raio: '12' },
      caminho: { pontos: [perna('tE - rp + 62'), perna('tE - 120'), perna('tE - 8')] },
    }, ZERO, 'corGarfo', undefined, par),
    tubo('canelaRetentor', 'Garfo: retentor de pó', perna('tE - rp + 53'), perna('tE - rp + 64'), '43', PRETO, par, 24),
    curvo('arco', 'Garfo: arco das canelas', [
      perna('tE - rp + 84', 8), em(`${PERNA} - 2`, naDirecao('tE - rp + 52', `${RECUO} + 16`)), em(`${PERNA} * 0.8`, naDirecao('tE - rp + 6', `${RECUO} + 24`)),
      em(`${PERNA} * 0.42`, naDirecao('tE - rp - 19', `${RECUO} + 26`)), em(0, naDirecao('tE - rp - 24', `${RECUO} + 26`)),
      em(`-${PERNA} * 0.42`, naDirecao('tE - rp - 19', `${RECUO} + 26`)), em(`-${PERNA} * 0.8`, naDirecao('tE - rp + 6', `${RECUO} + 24`)),
      em(`-${PERNA} + 2`, naDirecao('tE - rp + 52', `${RECUO} + 16`)), em(`-${PERNA}`, naDirecao('tE - rp + 84', `${RECUO} + 8`)),
    ], oitavado('13', '22', '5'), 'corGarfo', q),
    transversal('ponteiraSusp', 'Garfo: ponteira', EIXO_D, 50, `${PERNA} - 50 + 14`, '33', 'corGarfo', par, 24, '3'),
    tubo('ponteiraLiga', 'Garfo: ligação da ponteira', perna('tE - 26'), em(PERNA, EIXO_D), '28', 'corGarfo', par, 18),
  ];
};

/** Garfo rígido: duas lâminas que saem da coroa, abrem em volta do pneu, afinam e avançam até a ponteira. */
const garfoRigido = (): Corpo[] => {
  const par = quando(RIGIDO, DOIS_LADOS);
  return [
    noEixo('coroaRigida', 'Garfo: coroa', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: `${DIR} - 2`, segmentos: '28' }, comprimento: '26', chanfrarArestas: '4' }, 'tuboDir + 37', '0', 'corGarfo', quando(RIGIDO)),
    peca('lamina', 'Garfo: lâmina', {
      tipo: 'varreduraMesclada', perfilA: { tipo: 'retangulo', largura: '24', altura: '34', raio: '11' }, perfilB: { tipo: 'retangulo', largura: '13', altura: '20', raio: '6' },
      caminho: {
        suave: true, segmentosPorCurva: '3',
        pontos: [em(12, naDirecao('tuboDir + 16')), em(`${ABRE} + 8`, naDirecao('tuboDir + 30', '2')), em(`${ABRE} + 19`, naDirecao('tuboDir + 66', '5')),
          em(`max(${ABRE} + 23, 46)`, naDirecao('(tE + tuboDir) / 2 + 30', 'avanco * 0.3')), em(57, naDirecao('tE - 12', 'avanco * 0.92'))],
      },
    }, ZERO, 'corGarfo', undefined, par),
    chapaDeLado('ponteira', 'Garfo: ponteira', EIXO_D, [[14, 4], [22, 30], [16, 44], [6, 42], [-4, 24], [-14, 6], [-13, -9], [0, -15], [12, -9]], 51, '8', 'corGarfo', par, '1'),
  ];
};

export const CORPOS_QUADRO: Corpo[] = [
  ...quadro(), ...garfoSuspensao(), ...garfoRigido(),
  transversal('eixoFrente', 'Eixo da roda da frente', EIXO_D, -70, '140', '9', ACO, {}, 14),
  transversal('porcaFrente', 'Porca do eixo da frente', EIXO_D, 59, '7', '18', PRETO, quando(RIGIDO, DOIS_LADOS), 20, '1.2'),
  transversal('blocagem', 'Blocagem da roda da frente', EIXO_D, `${PERNA} + 14`, '8', '19', ALUMINIO, quando(SUSP, DOIS_LADOS), 20, '1.5'),
];
