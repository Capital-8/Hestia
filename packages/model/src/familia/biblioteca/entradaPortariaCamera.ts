import type { Corpo, FormaCorpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { CINZA, FERRO, FINO, FUME, MEDIO, PRETO, VISOR, corpoLivre } from './eletroFormas.ts';
import { simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Câmera de segurança bullet e dome (globo em soquete). Dois quadros: o da BASE, com w saindo da parede (-Y) ou do forro (-Z)
 * conforme `giroBase`, e o da CABEÇA, com w no sentido da visada, que gira no pivô da articulação: `pan` para os lados e `tilt`
 * para baixo do horizonte. O pivô fica a `braco` do apoio; `cy` e `hInst` são o centro da base.
 */

const ACO = 'comp_aco_galv';
const LED = 'comp_isolador_cinza_claro';
const COR = 'cor';
const BULLET = { quando: 'modelo == "bullet"' };
const DOME = { quando: 'modelo == "dome"' };

/** Ponto do quadro da base; também posiciona as ligações, na face que encosta na parede ou no forro. */
export const naBase = (u: string, v: string, w: string): Ponto3 => [`L / 2 + ${u}`, `cy + (${v}) * cos(giroBase) - (${w}) * sin(giroBase)`, `hInst + (${v}) * sin(giroBase) + (${w}) * cos(giroBase)`];
const PIVO = naBase('0', '0', 'braco');
const naCabeca = (u: string, v: string, w: string): Ponto3 => {
  const r = `((${v}) * sin(tilt) + (${w}) * cos(tilt))`;
  return [`${PIVO[0]} + (${u}) * cos(pan) + ${r} * sin(pan)`, `${PIVO[1]} + (${u}) * sin(pan) - ${r} * cos(pan)`, `${PIVO[2]} + (${v}) * cos(tilt) - (${w}) * sin(tilt)`];
};
type Uvw = readonly [string, string, string];
const daBase = (id: string, nome: string, forma: FormaCorpo, origem: Uvw, material: string, extra: Partial<Corpo>): Corpo =>
  corpoLivre(id, nome, forma, naBase(...origem), material, ['giroBase', '0', '0'], extra);
const daCabeca = (id: string, nome: string, forma: FormaCorpo, origem: Uvw, material: string, extra: Partial<Corpo>, rx = '90 + tilt'): Corpo =>
  corpoLivre(id, nome, forma, naCabeca(...origem), material, [rx, '0', 'pan'], extra);
const noEixo = (w: string): Uvw => ['0', '0', w];

const torno = (pontos: ReadonlyArray<readonly [string | number, string | number]>, segmentos = 48): FormaCorpo => ({
  tipo: 'revolucao', angulo: '360', segmentos: String(segmentos), perfil: { tipo: 'poligono', pontos: pontos.map(([a, b]): Ponto2 => [String(a), String(b)]) },
});
const disco = (d: string, comprimento: string, segmentos = 40, aresta = '0'): FormaCorpo => ({ tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: String(segmentos) }, comprimento, arredondarArestas: aresta });

/** Painel preto com a lente no centro e os LEDs infravermelhos em volta, atrás do vidro. `w` é a frente do painel; `d`, o diâmetro. */
const optica = (id: string, w: string, d: string, folga: string, extra: Partial<Corpo>): Corpo[] => {
  const angulo = '(90 + 360 * (i - 0.5) / nLed)';
  const r = `(${d}) * 0.345`;
  return [
    daCabeca(`${id}Painel`, 'Painel preto da lente', disco(d, '1.4'), noEixo(`${w} - 1.4`), FERRO, extra),
    daCabeca(`${id}Aro`, 'Lente: aro', torno([[5.4, 0], [9.5, 0], [9.5, 3.6], [7.8, 5], [6.4, 5], [5.4, 3]], 32), noEixo(`${w} - 0.2`), CINZA, { ...MEDIO, ...extra }),
    daCabeca(`${id}Cristal`, 'Lente: cristal', torno([[0, 0], [5.5, 0], [5.5, 1.6], [4.2, 2.9], [2.2, 3.7], [0, 3.9]], 24), noEixo(`${w} - 0.2`), VISOR, { ...FINO, ...extra }),
    daCabeca(`${id}Led`, 'LED infravermelho', torno([[0, 0], [2.5, 0], [2.5, 1.8], [1.8, 3], [0, 3.6]], 12), [`${r} * cos${angulo}`, `${r} * sin${angulo}`, `${w} - 0.2`], LED, { ...FINO, ...extra, repetir: 'nLed' }),
    daCabeca(`${id}Vidro`, 'Vidro da frente', disco(d, '1.4', 48), noEixo(`${w} + ${folga}`), FUME, extra),
  ];
};

// ───────────────────────── bullet ─────────────────────────

/** Comprimento da cabeça, do pivô à ponta do para-sol (o eixo do tubo passa pelo pivô). */
const C = '(P - braco)';

const corposBullet = (): Corpo[] => [
  daBase('bBase', 'Base redonda', torno([[0, 0], ['L / 2', 0], ['L / 2', 7], ['L / 2 - 1.5', 9], ['L * 0.29', 10.5], ['L * 0.25', 13], ['L * 0.235', 'braco * 0.5'], ['L * 0.21', 'braco * 0.64'], [0, 'braco * 0.64']]), noEixo('0'), COR, BULLET),
  daBase('bParafuso', 'Parafuso da base', torno([[0, 0], [4.3, 0], [4.3, 0.8], [2.6, 2.4], [0, 2.6]], 16), ['L * 0.4 * cos(90 + 120 * i)', 'L * 0.4 * sin(90 + 120 * i)', '9.2'], ACO, { ...MEDIO, ...BULLET, repetir: '3' }),
  // Porca sextavada que trava a esfera da articulação, e a própria esfera no pivô.
  daBase('bPorca', 'Articulação: porca de trava', { tipo: 'extrusao', comprimento: '9', arredondarArestas: '1.2', perfil: { tipo: 'circulo', diametro: 'L * 0.5', segmentos: '8' } }, noEixo('braco * 0.64 - 1'), COR, BULLET),
  daCabeca('bEsfera', 'Articulação: esfera', torno([[0, -12], [6, -10.4], [10.4, -6], [12, 0], [10.4, 6], [6, 10.4], [0, 12]], 32), noEixo('0'), COR, BULLET),
  // Corpo: pescoço, cone que alarga e cilindro até a tampa frontal.
  daCabeca('bCorpo', 'Corpo da câmera', torno([
    [0, 7], ['L * 0.15', 7], ['L * 0.155', `${C} * 0.14`], ['L * 0.175', `${C} * 0.21`], ['L * 0.215', `${C} * 0.28`], ['L * 0.27', `${C} * 0.35`], ['L * 0.33', `${C} * 0.42`], ['L * 0.39', `${C} * 0.49`], ['L * 0.435', `${C} * 0.55`], ['L * 0.462', `${C} * 0.6`], ['L * 0.468', `${C} * 0.62`], [0, `${C} * 0.62`],
  ], 56), noEixo('0'), COR, BULLET),
  daCabeca('bFrente', 'Tampa frontal com para-sol', torno([
    ['L * 0.3', `${C} * 0.626`], ['L * 0.465', `${C} * 0.626`], ['L / 2 - 0.6', `${C} * 0.66`], ['L / 2', `${C} * 0.7`], ['L / 2', C], ['L / 2 - 2', C], ['L / 2 - 2.6', `${C} * 0.72`], ['L * 0.3', `${C} * 0.72`],
  ], 64), noEixo('0'), COR, BULLET),
  // Corte oblíquo: o para-sol fica inteiro em cima e morre embaixo, junto do vidro.
  daCabeca('bCorte', 'Corte do para-sol', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L * 1.5', altura: 'L * 2.4' }, comprimento: 'L' }, ['0', 'L / 2', C], PRETO, { vazio: true, ...BULLET }, '90 + tilt + 19'),
  ...optica('b', `${C} * 0.72 + 1.6`, 'L - 5.6', '5.4', BULLET),
];

// ───────────────────────── dome ─────────────────────────

/** Raio do globo e distância do centro dele à face plana da frente, a 42° do eixo de visada. */
const RG = '(L * 0.344)';
const FACE = `${RG} * 0.743`;
const GLOBO = Array.from({ length: 13 }, (_, k) => ((-90 + (138 * k) / 12) * Math.PI) / 180)
  .map((a) => [`${RG} * ${Math.abs(Math.cos(a)).toFixed(4)}`, `${RG} * ${Math.sin(a).toFixed(4)}`] as const); // units-ok: coeficiente de fórmula, dado fixo

const corposDome = (): Corpo[] => [
  daBase('dBase', 'Base do soquete', torno([[0, 0], ['L / 2', 0], ['L / 2', 10], ['L / 2 - 0.8', 11.4], [0, 11.4]], 64), noEixo('0'), COR, DOME),
  // Copo do soquete: afina até o anel que segura o globo.
  daBase('dCopo', 'Copo do soquete', torno([
    ['L * 0.3', 12.4], ['L / 2 - 1.2', 12.4], ['L / 2 - 1.2', 'braco * 0.36'], ['L * 0.465', 'braco * 0.66'], [`${RG} + 5`, 'braco * 0.96'], [`${RG} + 3`, 'braco * 1.03'], [`${RG} + 1`, 'braco * 1.03'], [`${RG} + 0.6`, 'braco * 0.98'], [`${RG} + 0.6`, 'braco * 0.7'], ['L * 0.3', 'braco * 0.5'],
  ], 64), noEixo('0'), COR, DOME),
  daCabeca('dGlobo', 'Globo', torno([...GLOBO, [`${RG} * 0.61`, FACE], [`${RG} * 0.6`, `${FACE} - 7`], [0, `${FACE} - 7`]], 56), noEixo('0'), COR, DOME),
  ...optica('d', `${FACE} - 5.4`, `${RG} * 1.18`, '4.6', DOME),
];

export const corposCamera = (): Corpo[] => [...corposBullet(), ...corposDome()];

// ───────────────────────── símbolo de planta ─────────────────────────

/** Ponto da cabeça projetado na planta: `s` na visada e `o` para o lado. */
const emPlanta = (s: string, o: string): Ponto2 => [`L / 2 + (${o}) * cos(pan) + (${s}) * cos(tilt) * sin(pan)`, `${PIVO[1]} + (${o}) * sin(pan) - (${s}) * cos(tilt) * cos(pan)`];
/** Cone de visão curto, do pivô até `r`, aberto no ângulo `campo`. */
const cone = (r: string): Primitivo2D => ({ tipo: 'polilinha', pontos: ['-', '0', '+'].map((s): Ponto2 => (s === '0' ? ['L / 2', PIVO[1]] : [`L / 2 + ${r} * sin(pan ${s} campo / 2)`, `${PIVO[1]} - ${r} * cos(pan ${s} campo / 2)`])) });
const retangulo = (y0: string, y1: string): Ponto2[] => [['0', y0], ['L', y0], ['L', y1], ['0', y1]];
const circulo = (raio: string): Ponto2[] => Array.from({ length: 24 }, (_, k): Ponto2 => [`L / 2 + ${raio} * cos(${k * 15})`, `${PIVO[1]} + ${raio} * sin(${k * 15})`]);

export function simbolosCamera(): Simbolo2D[] {
  const quando = (modelo: string, montagem: string): string => `modelo == "${modelo}" && montagem == "${montagem}"`;
  const corpo: Primitivo2D = { tipo: 'polilinha', fechada: true, pontos: [emPlanta('6', '0 - L * 0.2'), emPlanta(`${C} * 0.58`, '0 - L * 0.2'), emPlanta(`${C} * 0.58`, 'L * 0.2'), emPlanta('6', 'L * 0.2')] };
  const haste = (y: string): Primitivo2D => ({ tipo: 'linha', de: ['L / 2', y], ate: emPlanta('6', '0') });
  const visada: Primitivo2D = { tipo: 'polilinha', fechada: true, pontos: [emPlanta(`${C} * 0.58`, '0 - L * 0.12'), emPlanta(C, '0 - L * 0.48'), emPlanta(C, 'L * 0.48'), emPlanta(`${C} * 0.58`, 'L * 0.12')] };
  const globo: Primitivo2D = { tipo: 'circulo', centro: ['L / 2', PIVO[1]], raio: RG };
  const lista: Array<[string, Simbolo2D]> = [
    ['planta_bullet_parede', simboloPlantaMovel(retangulo('0', '0 - 9'), [haste('0 - 9'), corpo, visada], quando('bullet', 'parede'))],
    ['planta_bullet_teto', simboloPlantaMovel(circulo('L / 2'), [corpo, visada], quando('bullet', 'teto'))],
    ['planta_dome_parede', simboloPlantaMovel([['0', '0'], ['L', '0'], ['L', '0 - braco * 0.4'], [`L / 2 + ${RG} + 4`, '0 - braco'], [`L / 2 - ${RG} - 4`, '0 - braco'], ['0', '0 - braco * 0.4']], [{ tipo: 'arco', centro: ['L / 2', PIVO[1]], raio: RG, deGraus: '180', ateGraus: '360' }, cone(RG)], quando('dome', 'parede'))],
    ['planta_dome_teto', simboloPlantaMovel(circulo('L / 2'), [globo, cone('L / 2')], quando('dome', 'teto'))],
  ];
  return lista.map(([id, s]) => ({ ...s, id }));
}
