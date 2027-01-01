import type { Corpo, FormaCorpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import {
  ACO, ALUMINIO, chapaDeLado, curvo, DOIS_LADOS, EIXO_D, EIXO_T, em, emVolta, naDirecao, naEscora, naTraseira, noSelim, oitavado, peca, PRETO, PRETO_BRILHO, quando,
  redondo, ROT_DIRECAO, transversal, tubo, X, ZERO, type YZ,
} from './bicicletaApoio.ts';
import { DISCO_D, DISCO_T } from './bicicletaRodas.ts';
import { SELIM_FACES, SELIM_VERTICES } from './bicicletaSelim.gerado.ts';

/*
 * Mesa, guidão, manoplas, manetes, alavanca de câmbio, freios, conduítes, selim e trilhos. O guidão sobe `elevacao` em dois cotovelos
 * e as pontas voltam 8° para trás, como no guidão reto de fábrica; manoplas e manetes ficam alinhadas com essa ponta.
 */

const DISCO = 'freio == "disco"';
const SAPATA = 'freio == "vbrake"';

// ───────────────────────── mesa e guidão ─────────────────────────

/** Ponto do guidão a `d` mm da ponta, no lado dado (+1 esquerdo, -1 direito), com recuo `b` para trás e altura `h`. */
const naBarra = (lado: 1 | -1, d: number, b = 0, h = 0): Ponto3 => [
  lado === 1 ? `L - ${d}` : `${d}`,
  `yG + (L / 2 - 95 - ${d}) * 0.14 ${b < 0 ? '-' : '+'} ${Math.abs(b)}`,
  `zG + elevacao + (L / 2 - 95 - ${d}) * 0.05 ${h < 0 ? '-' : '+'} ${Math.abs(h)}`,
];
const cilindro = (d: string, comp: string, aresta = '1'): FormaCorpo => ({ tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '24' }, comprimento: comp, chanfrarArestas: aresta });

const mesaGuidao = (): Corpo[] => [
  peca('espacadores', 'Espaçadores da direção', cilindro('36', 'espacador', '0.8'), em(0, naDirecao('-11')), PRETO, ROT_DIRECAO, quando('espacador > 2')),
  peca('mesaAbraca', 'Mesa: abraçadeira do garfo', cilindro('39', '42', '2'), em(0, naDirecao('-(11 + espacador)')), 'corMetal', ROT_DIRECAO),
  peca('mesaTampa', 'Mesa: tampa da direção', cilindro('35', '4', '1.5'), em(0, naDirecao('-(53 + espacador)')), PRETO, ROT_DIRECAO),
  peca('mesaCorpo', 'Mesa: corpo', {
    tipo: 'varreduraMesclada', perfilA: { tipo: 'retangulo', largura: '34', altura: '36', raio: '12' }, perfilB: { tipo: 'retangulo', largura: '42', altura: '34', raio: '10' },
    caminho: { pontos: [em(0, naDirecao('-(32 + espacador)', '4')), em(0, naDirecao('-(sG)', 'mesa - 2'))] },
  }, ZERO, 'corMetal'),
  transversal('mesaFrente', 'Mesa: abraçadeira do guidão', ['yG', 'zG'], -23, '46', '43', 'corMetal', {}, 32, '3'),
  ...[-1, 1].map((k) => tubo(`mesaParafuso${k}`, 'Mesa: parafuso da abraçadeira', [X(15 * k), 'yG - 16', 'zG + 15'], [X(15 * k), 'yG - 22.5', 'zG + 15'], '7', ACO, { matriz: { tipo: 'linear', quantidade: '2', passo: ['0', '0', '-30'] }, detalhe3d: ['fino'] }, 10)),
  peca('guidao', 'Guidão', {
    tipo: 'varredura', perfil: redondo('22.2', 18),
    caminho: {
      pontos: [naBarra(-1, 2), naBarra(-1, 140), [`L / 2 - max(95, L * 0.14)`, 'yG', 'zG + elevacao'], [X(-44), 'yG', 'zG'], [X(44), 'yG', 'zG'], [`L / 2 + max(95, L * 0.14)`, 'yG', 'zG + elevacao'], naBarra(1, 140), naBarra(1, 2)],
      raios: ['0', '28', '28', '28', '28', '0'], segmentosPorCurva: '4',
    },
  }, ZERO, 'corMetal'),
  transversal('guidaoReforco', 'Guidão: reforço do centro', ['yG', 'zG'], -42, '84', '31.8', 'corMetal', {}, 28, '2'),
];

const lado = (s: 1 | -1): Corpo[] => {
  const n = s === 1 ? 'E' : 'D';
  const nome = s === 1 ? 'esquerda' : 'direita';
  const manete = `Manete de freio ${nome}`;
  return [
    tubo(`manopla${n}`, `Manopla ${nome}`, naBarra(s, 7), naBarra(s, 128), '31', 'corCouro', {}, 24),
    tubo(`manoplaPonta${n}`, `Manopla ${nome}: aba da ponta`, naBarra(s, 3), naBarra(s, 9), '35', 'corCouro', {}, 24),
    tubo(`manoplaAnel${n}`, `Manopla ${nome}: anel`, naBarra(s, 127), naBarra(s, 134), '33', PRETO, {}, 24),
    tubo(`maneteAbraca${n}`, `${manete}: abraçadeira`, naBarra(s, 146), naBarra(s, 160), '33', PRETO, {}, 20),
    peca(`maneteCorpo${n}`, `${manete}: corpo`, {
      tipo: 'varredura', perfil: oitavado('21', '14', '4'),
      caminho: { suave: true, segmentosPorCurva: '3', pontos: [naBarra(s, 155, -8, -4), naBarra(s, 154, -24, -11), naBarra(s, 143, -42, -17)] },
    }, ZERO, PRETO),
    curvo(`maneteAlavanca${n}`, `${manete}: alavanca`, [
      naBarra(s, 146, -38, -16), naBarra(s, 126, -52, -21), naBarra(s, 96, -55, -23), naBarra(s, 66, -52, -23), naBarra(s, 46, -55, -24), naBarra(s, 36, -60, -25),
    ], oitavado('7', '13', '3'), 'corMetal', {}, 5),
  ];
};

/** Alavanca de câmbio sob o guidão, à direita. */
const passador = (): Corpo[] => [
  tubo('passadorAbraca', 'Alavanca de câmbio: abraçadeira', naBarra(-1, 166), naBarra(-1, 178), '32', PRETO, {}, 20),
  peca('passadorCorpo', 'Alavanca de câmbio: corpo', {
    tipo: 'varredura', perfil: oitavado('38', '18', '6'),
    caminho: { pontos: [naBarra(-1, 190, 8, -20), naBarra(-1, 150, -10, -24)] },
  }, ZERO, PRETO),
  curvo('passadorGatilho', 'Alavanca de câmbio: gatilho', [naBarra(-1, 158, 2, -32), naBarra(-1, 140, 12, -34), naBarra(-1, 122, 16, -32)], oitavado('14', '4', '1.5'), PRETO_BRILHO),
];

// ───────────────────────── freios ─────────────────────────

/** Pinça mecânica: corpo que abraça o disco, com o braço do cabo por fora. */
const pinca = (r: 'd' | 't', c: YZ, graus: number, x: number): Corpo[] => {
  const nome = r === 'd' ? 'da frente' : 'de trás';
  const a = (graus * Math.PI) / 180;
  const gira = (u: number, v: number): readonly [number, number] => [Math.round((u * Math.cos(a) - v * Math.sin(a)) * 10) / 10, Math.round((u * Math.sin(a) + v * Math.cos(a)) * 10) / 10];
  const q = quando(DISCO);
  return [
    chapaDeLado(`${r}Pinca`, `Freio ${nome}: pinça`, c, [gira(53, -22), gira(60, -29), gira(72, -31), gira(84, -27), gira(91, -16), gira(93, 0), gira(91, 16), gira(84, 27), gira(72, 31), gira(60, 29), gira(53, 22), gira(50, 0)], x - 13, '30', PRETO, q, '5'),
    transversal(`${r}PincaTampa`, `Freio ${nome}: tampa do pistão`, emVolta(c, '72', String(graus)), x + 16, '7', '28', 'corMetal', q, 16, '2'),
    chapaDeLado(`${r}PincaBraco`, `Freio ${nome}: braço do cabo`, c, [gira(64, -6), gira(74, -8), gira(98, 24), gira(96, 32), gira(88, 30), gira(66, 6)], x + 21, '4', ACO, { ...q, detalhe3d: ['fino'] }, '1'),
    chapaDeLado(`${r}PincaSuporte`, `Freio ${nome}: suporte da pinça`, c, [gira(40, -40), gira(56, -44), gira(92, -36), gira(94, 30), gira(84, 40), gira(70, 34), gira(66, -24), gira(44, -26)], x + 3, '9', PRETO, q),
  ];
};

/** V-brake: dois braços verticais com a sapata no aro e o cabo atravessado em cima. `no` dá o ponto a `d` do eixo da roda. */
const vbrake = (r: 'd' | 't', no: (d: string, o: string) => YZ, o: number): Corpo[] => {
  const nome = r === 'd' ? 'da frente' : 'de trás';
  const LADO = 'max(pneu / 2 + 11, 33)';
  const q = quando(SAPATA);
  const par = quando(SAPATA, DOIS_LADOS);
  const O = String(o);
  return [
    tubo(`${r}VPino`, `Freio ${nome}: pino do braço`, em(LADO, no('aro / 2 - 27', String(o - 20))), em(LADO, no('aro / 2 - 27', String(o + 7))), '13', ACO, par, 14),
    curvo(`${r}VBraco`, `Freio ${nome}: braço`, [em(LADO, no('aro / 2 - 33', O)), em(`${LADO} + 1`, no('aro / 2 + 4', O)), em(`${LADO} - 1`, no('aro / 2 + 42', O)), em(`${LADO} - 7`, no('aro / 2 + 74', O))], oitavado('9', '15', '4'), 'corMetal', par),
    curvo(`${r}VSapata`, `Freio ${nome}: sapata`, [-34, -12, 12, 34].map((t): Ponto3 => em('aroLarg / 2 + 6', r === 'd' ? emVolta(EIXO_D, 'aro / 2', `angDir + ${Math.round((t * 57.3) / 290 * 10) / 10}`) : emVolta(EIXO_T, 'aro / 2', `angE + ${Math.round((t * 57.3) / 290 * 10) / 10}`))), oitavado('9', '11', '2'), PRETO, par, 3),
    tubo(`${r}VPrisioneiro`, `Freio ${nome}: pino da sapata`, em('aroLarg / 2 + 8', no('aro / 2', '2')), em(`${LADO} + 9`, no('aro / 2', O)), '7', ACO, par, 10),
    tubo(`${r}VCabo`, `Freio ${nome}: cabo entre os braços`, em(`-(${LADO} - 4)`, no('aro / 2 + 70', O)), em(`${LADO} - 4`, no('aro / 2 + 70', O)), '2', ACO, q, 8),
    tubo(`${r}VSanfona`, `Freio ${nome}: sanfona do cabo`, em(-13, no('aro / 2 + 70', O)), em(13, no('aro / 2 + 70', O)), '8', PRETO, { ...q, detalhe3d: ['fino'] }, 10),
    curvo(`${r}VCurva`, `Freio ${nome}: curva do cabo`, [em(`${LADO} - 16`, no('aro / 2 + 70', O)), em(`${LADO} + 8`, no('aro / 2 + 73', O)), em(`${LADO} + 14`, no('aro / 2 + 96', O))], redondo('5'), ALUMINIO, q),
  ];
};

const noGarfo = (d: string, o: string): YZ => naDirecao(`tE - (${d})`, `(avanco * 0.6) + (${o})`);

const conduite = (id: string, nome: string, pontos: Ponto3[], extra: Partial<Corpo> = {}): Corpo => curvo(id, nome, pontos, redondo('5'), PRETO_BRILHO, extra, 4);

/** Conduítes: saem dos manetes, fazem a barriga na frente da direção e seguem presos por baixo do tubo inferior. */
const cabos = (): Corpo[] => {
  const baixo = (k: number): YZ => {
    const a = naDirecao('tuboDir - tuboInf * 0.5 - 2');
    return [`${a[0]} + (yMC - (${a[0]})) * ${k} - tuboInf * 0.3`, `${a[1]} + (zMC - (${a[1]})) * ${k} - tuboInf * 0.42`];
  };
  const desce = (x: number): Ponto3[] => [em(x, baixo(0.3)), em(x, baixo(0.5)), em(x, baixo(0.75)), em(x, baixo(0.96))];
  // O conduíte passa ao lado do tubo de direção, sem atravessá-lo, e só depois vai para baixo do tubo.
  const aoLado = (x: number): Ponto3[] => [em(`${x} * (max(38, tuboInf + 4) / 2 + 2)`, naDirecao('tuboDir * 0.55', '19')), em(`${x} * ((max(38, tuboInf + 4) / 2 + 2) - 1)`, naDirecao('tuboDir * 0.8', '-14'))];
  const sup = (k: number): Ponto3 => {
    const de = naDirecao('tuboInf * 0.5 + 3');
    const ate = noSelim('tuboSelim - 46');
    return em('tuboInf * 0.28', [`${de[0]} + (${ate[0]} - (${de[0]})) * ${k}`, `${de[1]} + (${ate[1]} - (${de[1]})) * ${k} - tuboInf * 0.37`]);
  };
  const doManete = (lado: 1 | -1): Ponto3[] => [naBarra(lado, 150, -34, -12), naBarra(lado, 172, -38, -13), [X(lado * 92), 'yG - 62', 'zG - 6']];
  return [
    conduite('caboFrenteDisco', 'Conduíte do freio da frente', [...doManete(1), [X(62), 'yG - 66', 'zG - 56'], em('pneu / 2 + 50', naDirecao('tuboDir + 60', 'avanco - 32')), em('pneu / 2 + 52', naDirecao('tE - 200', 'avanco - 36')), em(DISCO_D + 23, emVolta(EIXO_D, '100', '55'))], quando(DISCO)),
    conduite('caboFrenteV', 'Conduíte do freio da frente', [...doManete(1), [X(62), 'yG - 58', 'zG - 90'], em('max(pneu / 2 + 25, 47)', noGarfo('aro / 2 + 96', '22'))], quando(SAPATA)),
    conduite('caboTras', 'Conduíte do freio de trás', [...doManete(-1), [X(-34), 'yG - 62', 'zG - 30'], [X(8), 'yG - 48', 'zG - 62'], ...aoLado(1), ...desce(7)], quando(DISCO)),
    conduite('caboTrasCima', 'Conduíte do freio de trás', [...doManete(-1), [X(-34), 'yG - 62', 'zG - 34'], [X(8), 'yG - 46', 'zG - 72'], em('(max(38, tuboInf + 4) / 2 + 2)', naDirecao('tuboInf * 0.9 + 10', '8')), sup(0.14), sup(0.5), sup(0.86), em('canote / 2 + 10', noSelim('tuboSelim - 66', '12')), em('max(pneu / 2 + 25, 47)', naEscora('aro / 2 + 96', '13'))], quando(SAPATA)),
    conduite('caboTrasDisco', 'Conduíte do freio de trás (traseira)', [em(-9, naTraseira('0', '-24')), em(18, naTraseira('30', '-22')), em('pneu / 2 + 14', naTraseira('traseira * 0.42', '-15')), em('pneu / 2 + 24', naTraseira('traseira * 0.66', '-13')), em(62, naTraseira('traseira - 112', '2')), em(DISCO_T + 23, emVolta(EIXO_T, '104', '181'))], quando(DISCO)),
    conduite('caboCambio', 'Conduíte do câmbio', [naBarra(-1, 192, -2, -24), [X(-110), 'yG - 46', 'zG - 22'], [X(-44), 'yG - 40', 'zG - 62'], ...aoLado(-1), ...desce(-5)]),
    conduite('caboCambioTras', 'Conduíte do câmbio (traseira)', [em(-4, naTraseira('0', '-24')), em(-20, naTraseira('26', '-20')), em('-(pneu / 2 + 14)', naTraseira('traseira * 0.4', '-14')), em('-(pneu / 2 + 24)', naTraseira('traseira * 0.62', '-13')), em(-72, naTraseira('traseira - 70', '-8'))]),
  ];
};

// ───────────────────────── selim ─────────────────────────

const TOPO: YZ = noSelim('topoSelim');
const Y0 = `${TOPO[0]} - selimComp * 0.58`;
const Z0 = 'zMC + topoSelim * senS - 72';
const emSelim = (x: number | string, v: number, z: number): Ponto3 => em(x, [`${Y0} + selimComp * ${v}`, `${Z0} + ${z}`]);

const selim = (): Corpo[] => [
  peca('selim', 'Selim', { tipo: 'malhaEditavel', largura: 'selimLarg', profundidade: 'selimComp', altura: '76', vertices: SELIM_VERTICES, faces: SELIM_FACES, subdivisao: 2 }, [`L / 2 - selimLarg / 2`, Y0, Z0], 'corCouro'),
  curvo('selimTrilho', 'Selim: trilho', [emSelim(9, 0.17, 40), emSelim(13, 0.27, 18), emSelim(21, 0.38, 4), emSelim(22, 0.5, 2), emSelim(22, 0.68, 2), emSelim(26, 0.77, 10), emSelim('selimLarg * 0.27', 0.88, 38)], redondo('7'), ACO, DOIS_LADOS, 3),
  peca('carrinhoBaixo', 'Canote: carrinho de baixo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '54', altura: '40', raio: '6' }, comprimento: '10', chanfrarArestas: '3' }, emSelim(0, 0.59, -9), PRETO),
  peca('carrinhoCima', 'Canote: carrinho de cima', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '54', altura: '34', raio: '6' }, comprimento: '8', chanfrarArestas: '3' }, emSelim(0, 0.59, 2), PRETO),
  peca('canoteCabeca', 'Canote: cabeça', { tipo: 'varreduraMesclada', perfilA: redondo('canote', 20), perfilB: { tipo: 'retangulo', largura: '38', altura: '30', raio: '8' }, caminho: { pontos: [em(0, noSelim('topoSelim - 100')), emSelim(0, 0.59, -6)] } }, ZERO, PRETO),
];

const refletores = (): Corpo[] => [
  peca('refletorTras', 'Refletor traseiro', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '40', altura: '30', raio: '6' }, comprimento: '8', chanfrarArestas: '2' }, [X(0), `${noSelim('tuboSelim + 55')[0]} + canote / 2 + 12`, `${noSelim('tuboSelim + 55')[1]}`], 'comp_vermelho_incendio', ['90', '0', '0'], quando('!bagageiro')),
  tubo('refletorTrasAbraca', 'Refletor traseiro: abraçadeira', em(0, noSelim('tuboSelim + 48')), em(0, noSelim('tuboSelim + 62')), 'canote + 5', PRETO, quando('!bagageiro'), 20),
  transversal('refletorFrenteAbraca', 'Refletor dianteiro: abraçadeira', ['yG', 'zG'], -52, '14', '35', PRETO, {}, 20, '1'),
  peca('refletorFrente', 'Refletor dianteiro', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '46', altura: '28', raio: '6' }, comprimento: '8', chanfrarArestas: '2' }, [X(-44), 'yG - 15', 'zG - 22'], 'comp_refletor_branco_prateado', ['90', '0', '0']),
];

const contornoSelim: ReadonlyArray<readonly [number, number]> = [[0, 0], [0.1, 0.02], [0.13, 0.16], [0.145, 0.33], [0.165, 0.42], [0.2, 0.51], [0.28, 0.62], [0.38, 0.72], [0.45, 0.79], [0.48, 0.86], [0.48, 0.92], [0.44, 0.97], [0.36, 0.995], [0.22, 1]];
/** Contorno do selim visto de cima, para a planta. */
export const SELIM_PLANTA: Ponto2[] = [...contornoSelim, ...contornoSelim.slice(1).reverse().map(([u, v]) => [-u, v] as const)].map(([u, v]): Ponto2 => [`L / 2 + selimLarg * ${u}`, `${Y0} + selimComp * ${v}`]);

/** Onde o quadro some sob o bico do selim e onde o selim termina atrás. */
export const SELIM_BICO = `${Y0} + selimComp * 0.16`;
export const SELIM_FIM = `${Y0} + selimComp`;

export const CORPOS_COMANDOS: Corpo[] = [
  ...mesaGuidao(), ...lado(1), ...lado(-1), ...passador(),
  ...pinca('d', EIXO_D, 38, DISCO_D), ...pinca('t', EIXO_T, 163, DISCO_T), ...vbrake('d', noGarfo, 22), ...vbrake('t', (d, o) => naEscora(d, o), 13),
  ...cabos(), ...selim(), ...refletores(),
];
