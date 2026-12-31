import type { Corpo, FormaCorpo, Perfil, Ponto3, SecaoForma } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { CE, corpo, CR } from './mepCorposComum.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { MICTORIO_FACES, MICTORIO_VERTICES, MICTORIO_VINCOS } from './mictorioMalha.ts';

/*
 * Bidê e mictório de louça: uma peça só, sem emenda entre o pé e a concha, com borda enrolada, ralo embutido e metais
 * cromados. As medidas externas vêm dos parâmetros da família.
 *
 * Referências lidas em 31/12/2026 para as proporções: bidê Deca Vogue Plus de 3 furos, 362 × 544 × 405 mm (L × P × A); mictórios
 * Deca M.714, 380 × 350 × 600, e M.715, 325 × 265 × 530. ESTIMATIVAS (conferir): curvas da louça, profundidade da concha,
 * distância entre os furos do misturador, ralo, ladrão e o desenho dos metais.
 */

type Ponto = [string, string];

/** Contorno do bidê visto de cima (dado fixo): u em meias larguras, v de 0 (frente) a 1 (fundo mais quadrado). */
const OVO: ReadonlyArray<readonly [string, string]> = [
  ['1', '0.46'], ['0.9893', '0.6778'], ['0.957', '0.7767'], ['0.9025', '0.8496'], ['0.8249', '0.9054'], ['0.7214', '0.9474'], ['0.5865', '0.9768'], ['0.4034', '0.9942'],
  ['0', '1'], ['-0.4034', '0.9942'], ['-0.5865', '0.9768'], ['-0.7214', '0.9474'], ['-0.8249', '0.9054'], ['-0.9025', '0.8496'], ['-0.957', '0.7767'], ['-0.9893', '0.6778'],
  ['-1', '0.46'], ['-0.9821', '0.3594'], ['-0.929', '0.2718'], ['-0.8422', '0.1937'], ['-0.7244', '0.1268'], ['-0.5788', '0.0726'], ['-0.4092', '0.0327'], ['-0.2187', '0.0082'],
  ['0', '0'], ['0.2187', '0.0082'], ['0.4092', '0.0327'], ['0.5788', '0.0726'], ['0.7244', '0.1268'], ['0.8422', '0.1937'], ['0.929', '0.2718'], ['0.9821', '0.3594'],
];

/** Uma seção do bidê: cota Z (fração de A ou fórmula), fração da largura e faixa de profundidade (frações de P), com recuo em mm para dentro. */
type SecaoBide = readonly [z: string, largura: string, v0: string, v1: string, recuo?: string];

const LOUCA_BIDE: readonly SecaoBide[] = [
  ['0', '0.66', '0.235', '0.97'], ['0.04', '0.643', '0.2408', '0.97'], ['0.1', '0.6152', '0.254', '0.9674'], ['0.18', '0.6001', '0.2619', '0.965'],
  ['0.28', '0.6023', '0.2587', '0.965'], ['0.37', '0.6108', '0.2505', '0.9653'], ['0.46', '0.6618', '0.218', '0.9682'], ['0.55', '0.732', '0.1726', '0.973'],
  ['0.64', '0.82', '0.115', '0.98'], ['0.73', '0.8966', '0.0645', '0.9869'], ['0.82', '0.9548', '0.0269', '0.9941'], ['0.91', '0.9924', '0.0042', '0.9992'],
];
const CONCHA_BIDE: readonly SecaoBide[] = [
  ['0.6', '0.24', '0.37', '0.53'], ['0.605', '0.3538', '0.3206', '0.5617'], ['0.615', '0.4493', '0.2767', '0.5904'], ['0.635', '0.5272', '0.2388', '0.6157'],
  ['0.665', '0.5942', '0.2016', '0.6383'], ['0.71', '0.655', '0.165', '0.66'], ['0.77', '0.7015', '0.1343', '0.6797'], ['0.86', '0.7367', '0.1093', '0.6947'],
];
const emAltura = (linhas: readonly SecaoBide[]): SecaoBide[] => linhas.map(([z, w, v0, v1]) => [`A * ${z}`, w, v0, v1]);

const ovo = (w: string, v0: string, v1: string, r = '0'): Ponto[] =>
  OVO.map(([u, v]) => [`(L / 2 * ${w} - (${r})) * ${u}`, `P * ${v0} + (${r}) + (P * (${v1} - ${v0}) - 2 * (${r})) * ${v}`]);

const secoesBide = (linhas: readonly SecaoBide[]): SecaoForma[] =>
  linhas.map(([posicao, w, v0, v1, r]) => ({ posicao, perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: ovo(w, v0, v1, r).filter((_, k) => k % 2 === 0) } } }));

const revolucao = (pontos: Ponto[], segmentos = '40'): FormaCorpo => ({ tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: '360', segmentos });
const circulo = (diametro: string, segmentos = '32'): Perfil => ({ tipo: 'circulo', diametro, segmentos });

/** Fundo da concha do bidê, por dentro. */
const Z_FUNDO = 'A * 0.6';
const RALO: [string, string] = ['L / 2', 'P * 0.45'];

/** Volante de registro: canopla, castelo e manípulo com pegada de quatro lados arredondados. */
function volante(id: string, nome: string, x: string, y: string): Corpo[] {
  return [
    corpo(`${id}Base`, `Canopla do ${nome}`, 'conexao', revolucao([['0', '0'], ['24', '0'], ['24', '3'], ['22', '6'], ['15', '9'], ['11', '13'], ['11', '20'], ['0', '20']]), [x, y, 'A'], CR),
    corpo(`${id}Haste`, `Pescoço do ${nome}`, 'conexao', revolucao([['0', '0'], ['12', '0'], ['16', '5'], ['17.5', '10'], ['0', '10']]), [x, y, 'A + 17'], CR),
    corpo(`${id}Manipulo`, `Manípulo do ${nome}`, 'generico', {
      tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '37', altura: '37', raioCanto: '11' }, comprimento: '24', arredondarArestas: '4',
    }, [x, y, 'A + 25'], CR),
  ];
}

/** Bidê de piso: pé que sobe em curva até a borda, concha oval, ladrão, ralo com grelha e misturador de três furos. */
export function corposBide(): Corpo[] {
  const yMetal = 'P * 0.865';
  return [
    {
      ...corpo('louca', 'Louça do bidê', 'corpo', {
        tipo: 'secoes',
        suave: false,
        // A borda enrolada fecha em arco de 13 mm.
        secoes: secoesBide([
          ...emAltura(LOUCA_BIDE), ['A - 13', '1', '0', '1'], ['A - 8', '1', '0', '1', '1'], ['A - 4.5', '1', '0', '1', '3.2'], ['A - 1.8', '1', '0', '1', '6.4'], ['A - 0.4', '1', '0', '1', '9.9'], ['A', '1', '0', '1', '12.5'],
        ]),
      }, ['L / 2', '0', '0'], CE),
      furar: ['furoRalo'],
    },
    corpo('concha', 'Concha do bidê', 'generico', {
      tipo: 'secoes',
      suave: false,
      secoes: secoesBide([
        ...emAltura(CONCHA_BIDE), ['A - 9', '0.755', '0.098', '0.702'], ['A - 4.5', '0.755', '0.098', '0.702', '-1.2'], ['A - 1.8', '0.755', '0.098', '0.702', '-3.8'], ['A - 0.5', '0.755', '0.098', '0.702', '-7'], ['A + 0.5', '0.755', '0.098', '0.702', '-11'],
      ]),
    }, ['L / 2', '0', '0'], CE, undefined, true),
    // Ladrão: furo na parede de trás da concha, logo abaixo da borda.
    corpo('ladrao', 'Ladrão', 'generico', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '26', altura: '9', raioCanto: '4.4' }, comprimento: 'P * 0.07' }, ['L / 2', 'P * 0.735', 'A * 0.885'], CE, ['90', '0', '0'], true),
    // Ralo embutido no fundo, rente à louça; o colarinho é da própria louça e abre o furo nela.
    corpo('furoRalo', 'Colarinho do furo do ralo', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: '64', diametroInterno: '60', segmentos: '48' }, comprimento: '26' }, [...RALO, `${Z_FUNDO} - 25`], CE),
    corpo('raloGrelha', 'Grelha do ralo', 'conexao', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: '59.6', segmentos: '48' }, espessura: '2.5', margem: '9', padrao: 'furos', passo: '9', abertura: '6', alternado: true,
    }, [...RALO, `${Z_FUNDO} - 3.4`], CR),
    corpo('raloFundo', 'Copo do ralo', 'conexao', { tipo: 'extrusao', perfil: circulo('59'), comprimento: '2' }, [...RALO, `${Z_FUNDO} - 22`], 'mat_preto'),
    // Capas dos parafusos que prendem o pé ao piso.
    ...(['-', ''] as const).map((s, k) => corpo(`capaParafuso${k + 1}`, 'Capa do parafuso de fixação', 'tampa', revolucao([['0', '0'], ['9', '0'], ['9', '6'], ['7.5', '8.5'], ['4', '10'], ['0', '10.4']], '24'),
      [`L / 2 + ${s}1 * (L * 0.306 - 4)`, 'P * 0.66', '38'], CE, ['0', `${s}90`, '0'])),
    ...volante('volanteE', 'registro de água fria', 'L / 2 - 82', yMetal),
    ...volante('volanteD', 'registro de água quente', 'L / 2 + 82', yMetal),
    // Bica central com curva para a concha e ponta articulada.
    corpo('bicaBase', 'Base da bica', 'conexao', revolucao([['0', '0'], ['24', '0'], ['24', '3'], ['22', '6'], ['15', '9'], ['12.5', '14'], ['12.5', '20'], ['0', '20']]), ['L / 2', yMetal, 'A'], CR),
    corpo('bica', 'Bica', 'tubo', {
      tipo: 'varreduraMesclada', perfilA: circulo('24'), perfilB: circulo('19'),
      caminho: { pontos: [['0', '0', '14'], ['0', '0', '62'], ['0', 'P * 0.655 - P * 0.865', '46']], raios: ['26'], segmentosPorCurva: '14' },
    }, ['L / 2', yMetal, 'A'], CR),
    corpo('bicaPonta', 'Ponta articulada da bica', 'generico', revolucao([['0', '-13'], ['9.5', '-13'], ['10.5', '-12'], ['10.5', '4'], ['8.5', '9'], ['4', '11.5'], ['0', '12']], '32'), ['L / 2', 'P * 0.655', 'A + 44'], CR, ['-28', '0', '0']),
  ];
}

/** Bidê em planta: louça, concha, ralo e os três metais na faixa de trás. */
export function simboloBidePlanta(): Simbolo2D {
  const noLugar = (pts: Ponto[]): Ponto[] => pts.map(([u, v]) => [`L / 2 + ${u}`, v]);
  const extra: Primitivo2D[] = [
    { tipo: 'polilinha', pontos: noLugar(ovo('0.755', '0.098', '0.702')), fechada: true },
    { tipo: 'circulo', centro: RALO, raio: '30' },
    { tipo: 'circulo', centro: RALO, raio: '20' },
    { tipo: 'circulo', centro: ['L / 2 - 82', 'P * 0.865'], raio: '18' },
    { tipo: 'circulo', centro: ['L / 2 + 82', 'P * 0.865'], raio: '18' },
    { tipo: 'circulo', centro: ['L / 2', 'P * 0.865'], raio: '12' },
    { tipo: 'polilinha', pontos: [['L / 2 - 9', 'P * 0.865 - 12'], ['L / 2 - 9', 'P * 0.655'], ['L / 2 + 9', 'P * 0.655'], ['L / 2 + 9', 'P * 0.865 - 12']] },
  ];
  return simboloComMascara(noLugar(ovo('1', '0', '1')), extra);
}

/** Mictório de parede: concha aberta na frente, com abas laterais, borda enrolada, grelha no fundo e válvula de descarga aparente. */
export function corposMictorio(): Corpo[] {
  const topo = 'hInst + A';
  const yTubo = 'P - 36';
  const yGola = 'P * 0.69';
  const ralo: Ponto3 = ['L / 2', 'P * 0.41', 'hInst + A * 0.15'];
  return [
    corpo('louca', 'Louça do mictório', 'corpo', {
      tipo: 'malhaEditavel', largura: 'L', profundidade: 'P', altura: 'A', vertices: MICTORIO_VERTICES, faces: MICTORIO_FACES, vincos: MICTORIO_VINCOS, subdivisao: 2,
    }, ['0', '0', 'hInst'], CE),
    corpo('raloAro', 'Aro do ralo', 'conexao', revolucao([['0', '-14'], ['27', '-14'], ['31', '1.2'], ['31', '3'], ['29', '4.2'], ['25', '4.2'], ['25', '1.6'], ['0', '1.6']], '40'), ralo, CR),
    corpo('raloGrelha', 'Grelha do ralo', 'conexao', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: '49.5', segmentos: '40' }, espessura: '1.8', margem: '4', padrao: 'furos', passo: '8', abertura: '5', alternado: true,
    }, [ralo[0], ralo[1], `${ralo[2]} + 2`], CR),
    // Descarga: canopla no ponto de água, tubo até a válvula de botão e tubo de saída até a gola da louça.
    corpo('valvulaCanopla', 'Canopla da válvula', 'conexao', revolucao([['0', '0'], ['27', '0'], ['27', '3'], ['24', '6.5'], ['12', '10'], ['0', '10']]), ['L / 2', 'P', topo], CR, ['90', '0', '0']),
    corpo('valvulaEntrada', 'Tubo de entrada', 'tubo', {
      tipo: 'varredura', perfil: circulo('19', '24'),
      caminho: { pontos: [['L / 2', 'P', topo], ['L / 2', yTubo, topo], ['L / 2', yTubo, `${topo} + 62`]], raios: ['20'], segmentosPorCurva: '10' },
    }, ['0', '0', '0'], CR),
    corpo('valvulaCorpo', 'Corpo da válvula', 'generico', revolucao([['0', '0'], ['13', '0'], ['14', '1.5'], ['14', '9'], ['20', '14'], ['21', '17'], ['21', '56'], ['19', '60'], ['0', '60']]), ['L / 2', yTubo, `${topo} + 48`], CR),
    corpo('valvulaBotao', 'Botão da válvula', 'tampa', revolucao([['0', '0'], ['15.5', '0'], ['15.5', '9'], ['14', '11.5'], ['8', '13.4'], ['0', '14']]), ['L / 2', yTubo, `${topo} + 109`], CR),
    corpo('valvulaSaida', 'Tubo de saída', 'tubo', {
      tipo: 'varredura', perfil: circulo('19', '24'),
      caminho: { pontos: [['L / 2', yTubo, `${topo} + 80`], ['L / 2', yGola, `${topo} + 80`], ['L / 2', yGola, `${topo} - 14`]], raios: ['22'], segmentosPorCurva: '10' },
    }, ['0', '0', '0'], CR),
    corpo('gola', 'Gola de entrada na louça', 'conexao', revolucao([['0', '-12'], ['22', '-12'], ['22', '3'], ['20', '6'], ['15', '8'], ['14', '20'], ['12.5', '22'], ['0', '22']]), ['L / 2', yGola, topo], CR),
  ];
}

/** Meia silhueta do mictório em planta, da parede até a ponta da frente (dado fixo): distância do eixo e profundidade, em frações de L e P. */
const SILHUETA_FORA: ReadonlyArray<readonly [string, string]> = [['0.445', '1'], ['0.475', '0.82'], ['0.495', '0.62'], ['0.5', '0.44'], ['0.486', '0.31'], ['0.442', '0.19'], ['0.364', '0.096'], ['0.26', '0.035'], ['0.135', '0.007']];
const SILHUETA_DENTRO: ReadonlyArray<readonly [string, string]> = [['0.07', '0.884'], ['0.14', '0.877'], ['0.22', '0.857'], ['0.29', '0.822'], ['0.35', '0.77'], ['0.4', '0.69'], ['0.43', '0.59'], ['0.442', '0.5'], ['0.432', '0.36'], ['0.386', '0.24'], ['0.304', '0.15'], ['0.2', '0.092'], ['0.1', '0.07']];
const fechar = (meia: ReadonlyArray<readonly [string, string]>, frente: string): Ponto[] => [
  ...meia.map(([u, v]): Ponto => [`L / 2 + L * ${u}`, `P * ${v}`]),
  ['L / 2', `P * ${frente}`],
  ...[...meia].reverse().map(([u, v]): Ponto => [`L / 2 - L * ${u}`, `P * ${v}`]),
];

/** Mictório em planta: louça, concha, ralo e a gola da descarga. */
export function simboloMictorioPlanta(): Simbolo2D {
  return simboloComMascara(fechar(SILHUETA_FORA, '0'), [
    { tipo: 'polilinha', pontos: fechar(SILHUETA_DENTRO, '0.063'), fechada: true },
    { tipo: 'circulo', centro: ['L / 2', 'P * 0.41'], raio: '31' },
    { tipo: 'circulo', centro: ['L / 2', 'P * 0.41'], raio: '25' },
  ]);
}
