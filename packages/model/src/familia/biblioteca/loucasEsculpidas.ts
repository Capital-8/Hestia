import type { Corpo, FormaCorpo, Perfil, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { BIDE_FACES, BIDE_VERTICES } from './loucasMalha.ts';
import { CE, corpo, CR } from './mepCorposComum.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { ACABAMENTO, volanteEmCruz } from './metaisCorpos.ts';
import { MICTORIO_FACES, MICTORIO_VERTICES, MICTORIO_VINCOS } from './mictorioMalha.ts';

/*
 * Bidê e mictório de louça: uma peça só, sem emenda entre o pé e a concha, com borda enrolada, ralo embutido e metais
 * cromados. As medidas externas vêm dos parâmetros da família.
 *
 * Produtos seguidos no desenho, vistos em foto e ficha em 31/12/2026 (a ideia e as medidas; o modelo é próprio): bidê Deca Monte
 * Carlo (concha oval, pé estreito, três furos), com as medidas do Vogue Plus, 362 × 544 × 405 mm (L × P × A), e volantes da linha
 * Duna Clássica; mictório Deca M.715, 325 × 265 × 530 (moldura mais estreita em cima, concha avançada embaixo e pé do sifão), e M.714,
 * 380 × 350 × 600. ESTIMATIVAS (conferir): curvas da louça, profundidade da concha, distância entre os furos do misturador, ralo,
 * ladrão e válvula.
 */

type Ponto = [string, string];

/** Contorno do bidê visto de cima (dado fixo): u em meias larguras, v de 0 (frente) a 1 (fundo mais quadrado). */
const OVO: ReadonlyArray<readonly [string, string]> = [
  ['1', '0.46'], ['0.9893', '0.6778'], ['0.957', '0.7767'], ['0.9025', '0.8496'], ['0.8249', '0.9054'], ['0.7214', '0.9474'], ['0.5865', '0.9768'], ['0.4034', '0.9942'],
  ['0', '1'], ['-0.4034', '0.9942'], ['-0.5865', '0.9768'], ['-0.7214', '0.9474'], ['-0.8249', '0.9054'], ['-0.9025', '0.8496'], ['-0.957', '0.7767'], ['-0.9893', '0.6778'],
  ['-1', '0.46'], ['-0.9821', '0.3594'], ['-0.929', '0.2718'], ['-0.8422', '0.1937'], ['-0.7244', '0.1268'], ['-0.5788', '0.0726'], ['-0.4092', '0.0327'], ['-0.2187', '0.0082'],
  ['0', '0'], ['0.2187', '0.0082'], ['0.4092', '0.0327'], ['0.5788', '0.0726'], ['0.7244', '0.1268'], ['0.8422', '0.1937'], ['0.929', '0.2718'], ['0.9821', '0.3594'],
];

/** Contorno do bidê em mm: fração `w` da largura, faixa `v0` a `v1` da profundidade e recuo `r` para dentro. */
const ovo = (w: string, v0: string, v1: string, r = '0'): Ponto[] =>
  OVO.map(([u, v]) => [`(L / 2 * ${w} - (${r})) * ${u}`, `P * ${v0} + (${r}) + (P * (${v1} - ${v0}) - 2 * (${r})) * ${v}`]);

const revolucao = (pontos: Ponto[], segmentos = '40'): FormaCorpo => ({ tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: '360', segmentos });
const circulo = (diametro: string, segmentos = '32'): Perfil => ({ tipo: 'circulo', diametro, segmentos });

/** Fundo da concha do bidê, por dentro. */
const Z_FUNDO = 'A * 0.6';
const RALO: [string, string] = ['L / 2', 'P * 0.45'];
const LADRAO: Ponto3 = ['L / 2', 'P * 0.691 + 3', 'A * 0.885'];

/** Volante em cruz do bidê, o mesmo dos misturadores avulsos, no cromado das louças. */
const volante = (id: string, x: string, y: string, cor: string): Corpo[] => volanteEmCruz(id, x, y, 'A', true, '25', cor).map((c) => (c.material === ACABAMENTO ? { ...c, material: CR } : c));

/** Bidê de piso: pé que sobe em curva até a borda, concha oval, ladrão, ralo com grelha e misturador de três furos. */
export function corposBide(): Corpo[] {
  const yMetal = 'P * 0.865';
  return [
    corpo('louca', 'Louça do bidê', 'corpo', {
      tipo: 'malhaEditavel', largura: 'L', profundidade: 'P', altura: 'A', vertices: BIDE_VERTICES, faces: BIDE_FACES, subdivisao: 2,
    }, ['0', '0', '0'], CE),
    // Ladrão: moldura cromada com fundo escuro na parede de trás da concha, logo abaixo da borda.
    corpo('ladrao', 'Ladrão', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: '32', altura: '14', espessura: '2.6', raioCanto: '6.8' }, comprimento: '7', arredondarArestas: '0.8' }, LADRAO, CR, ['98', '0', '0']),
    corpo('ladraoFundo', 'Fundo do ladrão', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '27', altura: '9', raioCanto: '4.4' }, comprimento: '6' }, LADRAO, 'mat_preto', ['98', '0', '0']),
    // Ralo assentado no fundo: aro, grelha e copo escuro.
    corpo('raloAro', 'Aro do ralo', 'conexao', revolucao([['24', '-8'], ['30', '-8'], ['32', '0.8'], ['31', '2'], ['28.5', '2.6'], ['25', '2.2'], ['24', '1']], '48'), [...RALO, Z_FUNDO], CR),
    corpo('raloGrelha', 'Grelha do ralo', 'conexao', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: '48.4', segmentos: '40' }, espessura: '1.8', margem: '4', padrao: 'furos', passo: '8', abertura: '5', alternado: true,
    }, [...RALO, `${Z_FUNDO} - 1`], CR),
    corpo('raloFundo', 'Copo do ralo', 'conexao', { tipo: 'extrusao', perfil: circulo('48.4'), comprimento: '2' }, [...RALO, `${Z_FUNDO} - 8`], 'mat_preto'),
    // Capas dos parafusos que prendem o pé ao piso.
    ...(['-', ''] as const).map((s, k) => corpo(`capaParafuso${k + 1}`, 'Capa do parafuso de fixação', 'tampa', revolucao([['0', '0'], ['9', '0'], ['9', '6'], ['7.5', '8.5'], ['4', '10'], ['0', '10.4']], '24'),
      [`L / 2 + ${s}1 * (L * 0.306 - 4)`, 'P * 0.66', '38'], CE, ['0', `${s}90`, '0'])),
    ...volante('volanteE', 'L / 2 - 82', yMetal, 'mat_pvc_azul'),
    ...volante('volanteD', 'L / 2 + 82', yMetal, 'mat_modulo_vermelho'),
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
    { tipo: 'circulo', centro: ['L / 2 - 82', 'P * 0.865'], raio: '25' },
    { tipo: 'circulo', centro: ['L / 2 + 82', 'P * 0.865'], raio: '25' },
    { tipo: 'circulo', centro: ['L / 2', 'P * 0.865'], raio: '12' },
    { tipo: 'polilinha', pontos: [['L / 2 - 9', 'P * 0.865 - 12'], ['L / 2 - 9', 'P * 0.655'], ['L / 2 + 9', 'P * 0.655'], ['L / 2 + 9', 'P * 0.865 - 12']] },
  ];
  return simboloComMascara(noLugar(ovo('1', '0', '1')), extra);
}

/** Mictório de parede: moldura que estreita para cima, concha avançada embaixo, borda enrolada, pé do sifão, grelha no fundo e válvula de descarga aparente. */
export function corposMictorio(): Corpo[] {
  const topo = 'hInst + A';
  const yTubo = 'P - 36';
  const yGola = 'P * 0.805';
  const ralo: Ponto3 = ['L / 2', 'P * 0.41', 'hInst + A * 0.157'];
  return [
    corpo('louca', 'Louça do mictório', 'corpo', {
      tipo: 'malhaEditavel', largura: 'L', profundidade: 'P', altura: 'A', vertices: MICTORIO_VERTICES, faces: MICTORIO_FACES, vincos: MICTORIO_VINCOS, subdivisao: 2,
    }, ['0', '0', 'hInst'], CE),
    // Pé do sifão: sai de baixo da concha, estreita e encosta na parede, onde fica a saída de esgoto.
    corpo('sifao', 'Pé do sifão', 'corpo', {
      tipo: 'secoes', secoes: [
        { perfil: { tipo: 'retangulo', largura: 'L * 0.30', altura: 'P * 0.34', raioCanto: 'L * 0.10' }, posicao: '0' },
        { perfil: { tipo: 'retangulo', largura: 'L * 0.32', altura: 'P * 0.35', raioCanto: 'L * 0.11' }, posicao: '30' },
        { perfil: { tipo: 'retangulo', largura: 'L * 0.40', altura: 'P * 0.38', raioCanto: 'L * 0.14' }, posicao: '65' },
        { perfil: { tipo: 'retangulo', largura: 'L * 0.56', altura: 'P * 0.43', raioCanto: 'L * 0.18' }, posicao: '100' },
      ],
      caminho: { pontos: [['L / 2', 'P * 0.78', 'hInst'], ['L / 2', 'P * 0.78', 'hInst + A * 0.17']] },
    }, ['0', '0', '0'], CE),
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
      caminho: { pontos: [['L / 2', yTubo, `${topo} + 80`], ['L / 2', yGola, `${topo} + 80`], ['L / 2', yGola, `${topo} - 14`]], raios: ['11'], segmentosPorCurva: '10' },
    }, ['0', '0', '0'], CR),
    corpo('gola', 'Gola de entrada na louça', 'conexao', revolucao([['0', '-12'], ['22', '-12'], ['22', '3'], ['20', '6'], ['15', '8'], ['14', '20'], ['12.5', '22'], ['0', '22']]), ['L / 2', yGola, topo], CR),
  ];
}

/** Meia silhueta do mictório em planta, da parede até a ponta da frente (dado fixo): distância do eixo e profundidade, em frações de L e P. */
const SILHUETA_FORA: ReadonlyArray<readonly [string, string]> = [['0.455', '1'], ['0.478', '0.88'], ['0.494', '0.76'], ['0.5', '0.66'], ['0.485', '0.49'], ['0.447', '0.32'], ['0.381', '0.165'], ['0.276', '0.055'], ['0.14', '0.008']];
const SILHUETA_DENTRO: ReadonlyArray<readonly [string, string]> = [['0.1', '0.79'], ['0.21', '0.778'], ['0.3', '0.747'], ['0.36', '0.7'], ['0.4', '0.65'], ['0.425', '0.6'], ['0.414', '0.495'], ['0.383', '0.328'], ['0.326', '0.175'], ['0.236', '0.07'], ['0.12', '0.036']];
const fechar = (meia: ReadonlyArray<readonly [string, string]>, frente: string): Ponto[] => [
  ...meia.map(([u, v]): Ponto => [`L / 2 + L * ${u}`, `P * ${v}`]),
  ['L / 2', `P * ${frente}`],
  ...[...meia].reverse().map(([u, v]): Ponto => [`L / 2 - L * ${u}`, `P * ${v}`]),
];

/** Mictório em planta: louça, concha, ralo e a gola da descarga. */
export function simboloMictorioPlanta(): Simbolo2D {
  return simboloComMascara(fechar(SILHUETA_FORA, '0'), [
    { tipo: 'polilinha', pontos: fechar(SILHUETA_DENTRO, '0.03'), fechada: true },
    { tipo: 'circulo', centro: ['L / 2', 'P * 0.41'], raio: '31' },
    { tipo: 'circulo', centro: ['L / 2', 'P * 0.41'], raio: '25' },
  ]);
}
