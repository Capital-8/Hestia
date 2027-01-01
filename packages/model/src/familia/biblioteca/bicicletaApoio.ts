import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Parametro } from '../tipos.ts';
import { derivado } from './geralApoio.ts';
import { corpo } from './mepCorposComum.ts';

/*
 * Apoio da bicicleta: pontos do quadro escritos em fórmula a partir da tabela de geometria do fabricante (stack, reach, ângulos,
 * traseira, queda do movimento central, avanço do garfo), do mesmo jeito que o quadrista marca o gabarito de solda.
 *
 * Eixos: y cresce da roda da FRENTE (pneu em y = 0) para trás, z para cima, e o plano do quadro fica em x = L / 2. Quem pedala
 * olha para -y, então a DIREITA dele (coroa, corrente, câmbio) é x menor que L / 2 e a esquerda (discos, descanso) é x maior.
 */

/** Ponto no plano do quadro: (y, z). */
export type YZ = [string, string];

export const PRETO = 'comp_preto_fosco';
export const PRETO_BRILHO = 'comp_pintura_preta';
export const ALUMINIO = 'comp_aluminio';
export const ACO = 'comp_aco';
export const INOX = 'comp_inox_escovado';
export const BORRACHA = 'comp_borracha_pneu';
export const QUADRO = 'cor';

const arred = (v: number): number => Math.round(v * 1000) / 1000 + 0;
/** Soma um número a uma fórmula sem deixar "+ -". */
export const mais = (base: string, v: number): string => (arred(v) === 0 ? base : `${base} ${v < 0 ? '-' : '+'} ${Math.abs(arred(v))}`);
/** Posição lateral: `lado` em mm a partir do plano do quadro (positivo = esquerda de quem pedala). */
export const X = (lado: number | string): string => (typeof lado === 'number' ? mais('L / 2', lado) : `L / 2 + ${lado}`);
export const em = (lado: number | string, p: YZ): Ponto3 => [X(lado), p[0], p[1]];

/** Ponto no eixo de direção: `s` desce do topo do tubo de direção, `o` avança para a frente, em esquadro com o eixo. */
export const naDirecao = (s: string, o = '0'): YZ => [
  `yDir - (${s}) * cosD - (${o}) * senD`, `zDir - (${s}) * senD + (${o}) * cosD`,
];
/** Ponto no tubo do selim: `s` sobe do movimento central, `o` vai para trás, em esquadro com o tubo. */
export const noSelim = (s: string, o = '0'): YZ => [`yMC + (${s}) * cosS + (${o}) * senS`, `zMC + (${s}) * senS - (${o}) * cosS`];
/** Ponto na linha da traseira inferior: `d` a partir do movimento central, `o` para cima. */
export const naTraseira = (d: string, o = '0'): YZ => [`yMC + (${d}) * cosT - (${o}) * senT`, `zMC + (${d}) * senT + (${o}) * cosT`];
/** Ponto na linha da traseira superior: `d` a partir do eixo da roda, `o` para trás e para cima. */
export const naEscora = (d: string, o = '0'): YZ => [`yT + (${d}) * cosE + (${o}) * senE`, `zE + (${d}) * senE - (${o}) * cosE`];
/** Ponto em volta de um centro: 0° = para trás, 90° = para cima, 180° = para a frente. */
export const emVolta = (c: YZ, r: string, graus: string): YZ => [`${c[0]} + (${r}) * cos(${graus})`, `${c[1]} + (${r}) * sin(${graus})`];

export const EIXO_D: YZ = ['yE', 'zE'];
export const EIXO_T: YZ = ['yT', 'zE'];
export const MC: YZ = ['yMC', 'zMC'];

/** Leva o eixo Z do corpo para +X da família, com u → y e v → z: perfil desenhado como se vê a bicicleta de lado. */
export const DE_LADO: Ponto3 = ['90', '0', '90'];
/** Quadro alinhado com o eixo de direção: z local sobe pelo eixo, -y local aponta para a frente. */
export const ROT_DIRECAO: Ponto3 = ['angDir - 90', '0', '0'];
export const ROT_SELIM: Ponto3 = ['angSel - 90', '0', '0'];

type Extra = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;
export const ZERO: Ponto3 = ['0', '0', '0'];

export const peca = (id: string, nome: string, forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3, extra: Extra = {}): Corpo => ({
  ...corpo(id, nome, 'corpo', forma, origem, material, rotacao), ...extra,
});

/** Tubo ou pino reto entre dois pontos. */
export const tubo = (id: string, nome: string, a: Ponto3, b: Ponto3, d: string, material: string, extra: Extra = {}, segmentos = 20): Corpo =>
  peca(id, nome, { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: d, segmentos: String(segmentos) }, caminho: { pontos: [a, b] } }, ZERO, material, undefined, extra);

/** Tubo curvo, arame ou cabo por uma curva suave. */
export const curvo = (id: string, nome: string, pontos: Ponto3[], perfil: Perfil, material: string, extra: Extra = {}, porCurva = 5): Corpo =>
  peca(id, nome, { tipo: 'varredura', perfil, caminho: { pontos, suave: true, segmentosPorCurva: String(porCurva) } }, ZERO, material, undefined, extra);

export const redondo = (d: string, segmentos = 8): Perfil => ({ tipo: 'circulo', diametro: d, segmentos: String(segmentos) });

/** Barra chata com as quinas quebradas (8 lados), para alavanca, arco e tubo ovalado. */
export const oitavado = (largura: string, altura: string, quebra: string): Perfil => ({ tipo: 'retangulo', largura, altura, chanfroCanto: quebra });

/** Pino, bucha ou disco cheio atravessado na bicicleta, de `x0` a `x0 + comp`. */
export const transversal = (id: string, nome: string, c: YZ, x0: number | string, comp: string, d: string, material: string, extra: Extra = {}, segmentos = 24, aresta = '0'): Corpo =>
  peca(id, nome, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: String(segmentos) }, comprimento: comp, chanfrarArestas: aresta }, em(x0, c), material, DE_LADO, extra);

/** Chapa vista de lado, com pontos relativos a um centro (y para trás, z para cima). */
export const chapaDeLado = (id: string, nome: string, c: YZ, pontos: ReadonlyArray<readonly [number, number]>, x0: number | string, esp: string, material: string, extra: Extra = {}, aresta = '0'): Corpo =>
  peca(id, nome, {
    tipo: 'extrusao', comprimento: esp, chanfrarArestas: aresta,
    perfil: { tipo: 'contorno', externo: { tipo: 'pontos', curva: false, pontos: pontos.map(([y, z]): Ponto2 => [String(y), String(z)]) } },
  }, em(x0, c), material, DE_LADO, extra);

/** Espelha o corpo para o outro lado do plano do quadro. */
export const DOIS_LADOS: Extra = { espelho: { eixo: 'x', posicao: 'L / 2' } };
export const quando = (formula: string, extra: Extra = {}): Extra => ({ ...extra, quando: formula });

/** Medidas derivadas da tabela de geometria. Ordem importa: cada fórmula só usa as de cima. */
export const DERIVADOS: Parametro[] = [
  derivado('senD', 'Seno do ângulo de direção', 'sin(angDir)'),
  derivado('cosD', 'Cosseno do ângulo de direção', 'cos(angDir)'),
  derivado('senS', 'Seno do ângulo do selim', 'sin(angSel)'),
  derivado('cosS', 'Cosseno do ângulo do selim', 'cos(angSel)'),
  derivado('rp', 'Raio da roda com o pneu', 'aro / 2 + pneu'),
  derivado('zE', 'Altura dos eixos das rodas', 'rp'),
  derivado('yE', 'Eixo da roda da frente', 'rp'),
  derivado('aroLarg', 'Largura do aro', 'max(24, pneu * 0.5)'),
  derivado('tuboInf', 'Diâmetro do tubo inferior', 'aro > 510 && pneu >= 50 ? 46 : 38'),
  derivado('canote', 'Diâmetro do canote', 'tuboInf >= 44 ? 30.9 : 27.2'),
  // Medidas que acompanham o porte: aro 29 (pneu largo), aro 700 (pneu estreito) ou infantil.
  derivado('avanco', 'Garfo: avanço', 'aro <= 510 ? 40 : (pneu >= 50 ? 42 : 50)'),
  derivado('elevacao', 'Guidão: elevação', 'aro <= 510 ? 45 : (pneu >= 50 ? 15 : 30)'),
  derivado('selimLarg', 'Largura do selim', 'aro <= 510 ? 135 : (pneu >= 50 ? 150 : 165)'),
  derivado('selimComp', 'Comprimento do selim', 'min(270, selimLarg * 1.75)'),
  derivado('espacador', 'Mesa: espaçadores', 'tuboDir > 80 && tuboDir < 120 ? 15 : 20'),
  derivado('pedivela', 'Comprimento do pedivela', 'aro > 510 ? 170 : 115'),
  derivado('dentes', 'Dentes da coroa', 'aro > 510 ? (pneu >= 50 ? 32 : 38) : 28'),
  derivado('cravo', 'Altura dos cravos do pneu', 'pneu >= 50 ? 3.6 : 0'),
  // O guidão é o ponto mais alto: da altura A sai o stack, e do comprimento P sai o reach.
  derivado('sG', 'Mesa: subida no eixo de direção', '32 + espacador + mesa * 0.12'),
  derivado('stack', 'Quadro: stack', 'A - (rp - queda) - sG * senD - mesa * cosD - elevacao - (L / 2 - 95) * 0.05 - 17.5'),
  derivado('tE', 'Do topo da direção ao eixo da frente', '(stack - queda + avanco * cosD) / senD'),
  derivado('reach', 'Quadro: reach', 'P - 2 * rp - tE * cosD - avanco * senD - sqrt(traseira * traseira - queda * queda)'),
  derivado('yMC', 'Movimento central (y)', 'yE + reach + tE * cosD + avanco * senD'),
  derivado('zMC', 'Movimento central (altura)', 'zE - queda'),
  derivado('yT', 'Eixo da roda de trás', 'yMC + sqrt(traseira * traseira - queda * queda)'),
  derivado('yDir', 'Topo do tubo de direção (y)', 'yMC - reach'),
  derivado('zDir', 'Topo do tubo de direção (altura)', 'zMC + stack'),
  derivado('senT', 'Seno da traseira inferior', 'queda / traseira'),
  derivado('cosT', 'Cosseno da traseira inferior', '(yT - yMC) / traseira'),
  derivado('topoSelim', 'Topo do selim (limitado pela altura A)', 'min(altSelim, (A - zMC - 2) / senS)'),
  // Traseira superior: sai do tubo do selim um pouco abaixo do tubo superior.
  derivado('yEsc', 'Topo da traseira superior (y)', 'yMC + (tuboSelim - 78) * cosS'),
  derivado('zEsc', 'Topo da traseira superior (altura)', 'zMC + (tuboSelim - 78) * senS'),
  derivado('angE', 'Ângulo da traseira superior', 'atan2(zEsc - zE, yEsc - yT)'),
  derivado('senE', 'Seno da traseira superior', 'sin(angE)'),
  derivado('cosE', 'Cosseno da traseira superior', 'cos(angE)'),
  derivado('cE', 'Comprimento da traseira superior', 'sqrt((yEsc - yT) * (yEsc - yT) + (zEsc - zE) * (zEsc - zE))'),
  // Guidão: centro da abraçadeira da mesa.
  derivado('yG', 'Centro do guidão (y)', 'yDir + sG * cosD - mesa * senD'),
  derivado('zG', 'Centro do guidão (altura)', 'zDir + sG * senD + mesa * cosD'),
  // Transmissão: raios das engrenagens (passo de 12,7 mm), roldanas do câmbio e ângulos onde a corrente encosta.
  derivado('rC', 'Raio da coroa', '6.35 / sin(180 / dentes)'),
  derivado('rK', 'Raio do pinhão engatado', '6.35 / sin(180 / 18)'),
  derivado('angSup', 'Corrente: encosto de cima', 'asin(queda / traseira) + acos((rC - rK) / traseira)'),
  derivado('yR1', 'Roldana de cima (y)', 'yT + 10'),
  derivado('zR1', 'Roldana de cima (altura)', 'zE - 82'),
  derivado('yR2', 'Roldana de baixo (y)', 'yT - 8'),
  derivado('zR2', 'Roldana de baixo (altura)', 'zE - 82 - 62'),
  derivado('angK', 'Corrente: saída do pinhão', 'atan2(zR1 - zE, yR1 - yT) + acos((rK + 20) / sqrt((yR1 - yT) * (yR1 - yT) + (zR1 - zE) * (zR1 - zE)))'),
  derivado('angR', 'Corrente: entre as roldanas', 'atan2(zR2 - zR1, yR2 - yR1) + 360 - acos(40 / sqrt((yR2 - yR1) * (yR2 - yR1) + (zR2 - zR1) * (zR2 - zR1)))'),
  derivado('dInf', 'Da roldana de baixo ao movimento central', 'sqrt((yMC - yR2) * (yMC - yR2) + (zMC - zR2) * (zMC - zR2))'),
  derivado('angInf', 'Corrente: encosto de baixo', 'atan2(zMC - zR2, yMC - yR2) + acos((20 - rC) / dInf)'),
];
