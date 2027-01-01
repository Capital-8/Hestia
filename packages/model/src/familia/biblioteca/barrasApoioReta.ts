import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D, Verificacao } from '../tiposRepresentacao.ts';
import { ACAB, acabamento, aviso, conferirAfastamento, conferirDiametro, diametroDoTubo, ENTRA, fixacaoRedonda, foraDe, raioNaParede, tipoDeFixacao, tubo } from './barrasApoioFormas.ts';
import { comForma } from './eletroFormas.ts';
import { linha } from './moveisSimbolos.ts';
import { bloco, comprimento, derivado, enumerado, nova } from './novosApoio.ts';

/*
 * Barra de apoio reta e barra em L, de parede: tubo de inox dobrado nas pontas, com flange e canopla.
 *
 * Referências. Reta: Deca Conforto 2310 (70 cm: 781 mm de ponta a ponta e canopla de 79 mm; 40 cm: 484 × 80 mm e 100 mm de
 * saliência; 80 cm preta: 894 × 90 mm e 95 mm), Levevida reta (30 a 100 cm) e MetalCromo de 40 cm (40 cm entre os eixos das
 * fixações): o comprimento de catálogo é medido ENTRE EIXOS. Em L: Wog 70 × 70 cm, tubo de 32 mm, três fixações (a do canto é um
 * toco reto perto da curva); a Barracerta pede 88 cm de parede para a de 80 cm, isto é, os 80 mais uma canopla. Distância do toco à curva e raio da curva do canto: estimativa pela foto.
 *
 * Norma: ABNT NBR 9050:2020 (a de 2015 com a Emenda 1, de 03.08.2020), itens 7.6, 7.7.2.2, 7.8.1 e 7.12.3.
 */

const HORIZONTAL = 'posicao == "horizontal"';

// ───────────────────────── barra reta ─────────────────────────

/** Ponto do tubo a `t` mm do eixo da primeira fixação, a `y` da frente: anda em x na horizontal e em z na vertical. */
const noTubo = (t: string, y: string): Ponto3 => [`A / 2 + (${t}) * hz`, y, `hInst + A / 2 + (${t}) * (1 - hz)`];

function corposReta(): Corpo[] {
  const r = raioNaParede('P');
  const [x0, , z0] = noTubo('0', '0');
  const [x1, , z1] = noTubo('C', '0');
  return [
    tubo('tubo', 'Tubo de inox dobrado', [noTubo('0', `P - ${ENTRA}`), noTubo('0', 'D / 2'), noTubo('C', 'D / 2'), noTubo('C', `P - ${ENTRA}`)], [r, r]),
    ...fixacaoRedonda('a', 'da primeira ponta', x0, z0, 'A', 'P'),
    ...fixacaoRedonda('b', 'da segunda ponta', x1, z1, 'A', 'P'),
  ];
}

const SIMBOLOS_RETA: Simbolo2D[] = [
  {
    id: 'planta', nome: 'Planta (horizontal)', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: HORIZONTAL,
    primitivos: [
      { tipo: 'mascara', pontos: [['A / 2 - D / 2', 'P - 12'], ['A / 2 - D / 2', 'D / 2'], ['A / 2', '0'], ['L - A / 2', '0'], ['L - A / 2 + D / 2', 'D / 2'], ['L - A / 2 + D / 2', 'P - 12'], ['L - A / 2 - D / 2', 'P - 12'], ['L - A / 2 - D / 2', 'D'], ['A / 2 + D / 2', 'D'], ['A / 2 + D / 2', 'P - 12']], borda: true },
      { tipo: 'mascara', pontos: [['0', 'P - 12'], ['A', 'P - 12'], ['A', 'P'], ['0', 'P']], borda: true },
      { tipo: 'mascara', pontos: [['L - A', 'P - 12'], ['L', 'P - 12'], ['L', 'P'], ['L - A', 'P']], borda: true },
    ],
  },
  {
    id: 'plantaVertical', nome: 'Planta (vertical)', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: `!(${HORIZONTAL})`,
    primitivos: [
      { tipo: 'mascara', pontos: [['0', 'P - 12'], ['A', 'P - 12'], ['A', 'P'], ['0', 'P']], borda: true },
      linha('A / 2 - D / 2', 'D / 2', 'A / 2 - D / 2', 'P - 12'),
      linha('A / 2 + D / 2', 'D / 2', 'A / 2 + D / 2', 'P - 12'),
      { tipo: 'circulo', centro: ['A / 2', 'D / 2'], raio: 'D / 2' },
    ],
  },
];

const USO = (u: string): string => `uso == "${u}"`;
const PEDE_HORIZONTAL = `(${USO('bacia_lateral')} || ${USO('bacia_fundo')})`;
const PEDE_VERTICAL = `(${USO('bacia_vertical')} || ${USO('boxe_vertical')} || ${USO('lavatorio')})`;

const VERIFICACOES_RETA: Verificacao[] = [
  conferirDiametro(),
  ...conferirAfastamento('P'),
  aviso('posicaoHorizontal', `${PEDE_HORIZONTAL} && posicao == "vertical"`, 'Para este uso a NBR 9050:2020 pede a barra na horizontal (item 7.7.2.2).'),
  aviso('posicaoVertical', `${PEDE_VERTICAL} && posicao == "horizontal"`, 'Para este uso a NBR 9050:2020 pede a barra na vertical (itens 7.7.2.2.1, 7.8.1 e 7.12.3).'),
  aviso('comprimentoBacia', `${PEDE_HORIZONTAL} && C < 799.5`, 'Barra de {C} mm entre eixos: junto à bacia a NBR 9050:2020 pede no mínimo 800 mm (item 7.7.2.2).'),
  aviso('comprimentoVertical', `(${USO('bacia_vertical')} || ${USO('boxe_vertical')}) && C < 699.5`, 'Barra de {C} mm entre eixos: a vertical da bacia e a da parede do banco do boxe têm no mínimo 700 mm (NBR 9050:2020, itens 7.7.2.2.1 e 7.12.3).'),
  aviso('comprimentoLavatorio', `${USO('lavatorio')} && C < 399.5`, 'Barra de {C} mm entre eixos: a vertical do lavatório tem no mínimo 400 mm (NBR 9050:2020, item 7.8.1).'),
  aviso('alturaLateral', `${USO('bacia_lateral')} && ${foraDe('hEixo', 750)}`, 'Eixo a {hEixo} mm do piso: na parede lateral da bacia são 750 mm (NBR 9050:2020, item 7.7.2.2.1; infantil, 600 mm).'),
  aviso('alturaFundo', `${USO('bacia_fundo')} && (hEixo < 745 || hEixo > 895)`, 'Eixo a {hEixo} mm do piso: no fundo da bacia são 750 mm, ou até 890 mm quando a caixa acoplada não deixa (NBR 9050:2020, itens 7.7.2.2.2 e 7.7.2.2.3).'),
  aviso('alturaVertical', `${USO('bacia_vertical')} && ${foraDe('hEixo', 850)}`, 'Eixo de baixo a {hEixo} mm do piso: a vertical da bacia começa 100 mm acima da horizontal, isto é, a 850 mm (NBR 9050:2020, item 7.7.2.2.1).'),
  aviso('alturaBoxe', `${USO('boxe_vertical')} && ${foraDe('hEixo', 750)}`, 'Eixo de baixo a {hEixo} mm do piso: a vertical da parede do banco do boxe começa a 750 mm (NBR 9050:2020, item 7.12.3).'),
  aviso('alturaLavatorio', `${USO('lavatorio')} && ${foraDe('hEixo', 900)}`, 'Eixo de baixo a {hEixo} mm do piso: a vertical do lavatório fica a 900 mm (NBR 9050:2020, item 7.8.1).'),
];

export const FAMILIA_BARRA_APOIO: Familia = {
  ...comForma(nova({
    id: 'fam_barra_apoio',
    nome: 'Barra de apoio reta',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Barra de apoio de parede em tubo de inox dobrado, na horizontal ou na vertical, para bacia, boxe e lavatório acessíveis. O comprimento de catálogo (40, 70, 80, 90 cm) é o medido entre os eixos das fixações, `C`; `L` é o comprimento total, com as canoplas. `hInst` é a base da canopla de baixo e `hEixo`, calculado, é a altura do eixo que a NBR 9050:2020 cota: 750 mm na bacia, 850 mm na vertical da bacia, 750 mm na vertical do boxe e 900 mm na do lavatório. O campo `uso` só escolhe o que conferir; ao trocar, acerte também a posição e a altura. A parede fica em y = P.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Comprimento total da barra', 880, 330, 1100, 5),
      comprimento('P', 'Saliência (da parede à face de fora)', 95, 75, 130, 1),
      comprimento('A', 'Diâmetro da canopla', 80, 75, 95, 1),
      comprimento('hInst', 'Altura de instalação (base da canopla)', 710, 300, 1600, 5),
      enumerado('posicao', 'Posição', 'horizontal', [['horizontal', 'Horizontal'], ['vertical', 'Vertical']]),
      enumerado('uso', 'Uso, para conferir com a norma', 'bacia_lateral', [
        ['bacia_lateral', 'Bacia, parede lateral (horizontal)'], ['bacia_fundo', 'Bacia, parede do fundo (horizontal)'], ['bacia_vertical', 'Bacia, parede lateral (vertical)'],
        ['boxe_vertical', 'Boxe, parede do banco (vertical)'], ['lavatorio', 'Lavatório (vertical)'], ['livre', 'Outro uso, sem conferir altura e comprimento'],
      ]),
      diametroDoTubo(),
      tipoDeFixacao(),
      acabamento(),
      derivado('C', 'Comprimento entre eixos das fixações', 'L - A'),
      derivado('hEixo', 'Altura do eixo (o de baixo, na vertical)', 'hInst + A / 2'),
      derivado('vao', 'Vão livre entre a barra e a parede', 'P - D'),
      derivado('hz', 'Um na horizontal, zero na vertical', `${HORIZONTAL} ? 1 : 0`),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', `${HORIZONTAL} ? L : A`, 'P', `${HORIZONTAL} ? A : L`, ACAB), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'barra80', nome: 'Reta 80 cm, bacia', valores: { L: 880, hInst: 710, posicao: 'horizontal', uso: 'bacia_lateral' } },
      { id: 'barra90', nome: 'Reta 90 cm, bacia', valores: { L: 980, hInst: 710, posicao: 'horizontal', uso: 'bacia_lateral' } },
      { id: 'barra80_fundo', nome: 'Reta 80 cm, fundo da bacia', valores: { L: 880, hInst: 710, posicao: 'horizontal', uso: 'bacia_fundo' } },
      { id: 'barra70_bacia', nome: 'Vertical 70 cm, bacia', valores: { L: 780, hInst: 810, posicao: 'vertical', uso: 'bacia_vertical' } },
      { id: 'barra70_boxe', nome: 'Vertical 70 cm, boxe', valores: { L: 780, hInst: 710, posicao: 'vertical', uso: 'boxe_vertical' } },
      { id: 'barra40_lavatorio', nome: 'Vertical 40 cm, lavatório', valores: { L: 480, hInst: 860, posicao: 'vertical', uso: 'lavatorio' } },
    ],
    tipoPadrao: 'barra80',
    ifc: { classe: 'IFCFURNITURE' },
  }), corposReta(), SIMBOLOS_RETA),
  verificacoes: VERIFICACOES_RETA,
};

// ───────────────────────── barra em L ─────────────────────────

const ZH = 'hInst + dC / 2';
const ZV = 'hInst + A - dC / 2';

function corposEmL(): Corpo[] {
  const r = raioNaParede('P');
  const parede = `P - ${ENTRA}`;
  return [
    tubo('tubo', 'Tubo de inox dobrado em L', [['xPonta', parede, ZH], ['xPonta', 'D / 2', ZH], ['xCanto', 'D / 2', ZH], ['xCanto', 'D / 2', ZV], ['xCanto', parede, ZV]], [r, 'rCanto', r]),
    tubo('toco', 'Toco de fixação do canto', [['xToco', 'D / 2', ZH], ['xToco', parede, ZH]], []),
    ...fixacaoRedonda('a', 'da ponta horizontal', 'xPonta', ZH, 'dC', 'P'),
    ...fixacaoRedonda('b', 'do canto', 'xToco', ZH, 'dC', 'P'),
    ...fixacaoRedonda('c', 'da ponta de cima', 'xCanto', ZV, 'dC', 'P'),
  ];
}

/** Ângulos de um círculo de 24 lados, para o tubo em pé visto de cima. */
const VOLTA = Array.from({ length: 24 }, (_, k) => k * 15);
/** Tubo horizontal do L em planta, aberto do lado do trecho vertical. */
const TUBO_L: Ponto2[] = [['xCanto', 'D'], ['xPonta + s * D / 2', 'D'], ['xPonta + s * D / 2', 'P - 12'], ['xPonta - s * D / 2', 'P - 12'], ['xPonta - s * D / 2', 'D / 2'], ['xPonta', '0'], ['xCanto', '0']];
const chapaPlanta = (x: string): Simbolo2D['primitivos'][number] => ({ tipo: 'mascara', pontos: [[`${x} - dC / 2`, 'P - 12'], [`${x} + dC / 2`, 'P - 12'], [`${x} + dC / 2`, 'P'], [`${x} - dC / 2`, 'P']], borda: true });

const SIMBOLO_L: Simbolo2D = {
  id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
  primitivos: [
    chapaPlanta('xPonta'), chapaPlanta('xToco'),
    linha('xToco - D / 2', 'D', 'xToco - D / 2', 'P - 12'), linha('xToco + D / 2', 'D', 'xToco + D / 2', 'P - 12'),
    { tipo: 'mascara', pontos: TUBO_L, borda: false },
    { tipo: 'polilinha', pontos: TUBO_L },
    { tipo: 'mascara', pontos: VOLTA.map((g): Ponto2 => [`xCanto + D / 2 * cos(${g})`, `D / 2 + D / 2 * sin(${g})`]), borda: true },
  ],
};

export const FAMILIA_BARRA_APOIO_L: Familia = {
  ...comForma(nova({
    id: 'fam_barra_apoio_l',
    nome: 'Barra de apoio em L',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Barra de apoio em L (90 graus) de uma peça só, para a parede lateral ao banco do boxe acessível, com o trecho vertical à direita ou à esquerda de quem olha a parede. Os tamanhos de catálogo (70 × 70, 80 × 80 cm) são medidos do eixo da ponta ao eixo do canto: `cH` e `cV`, calculados. `hInst` é a base das canoplas de baixo; com canopla de 80 mm, 710 mm põe o eixo do trecho horizontal a 750 mm do piso, como pede a NBR 9050:2020 (item 7.12.3). A parede fica em y = P.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura total', 780, 440, 1080, 5),
      comprimento('P', 'Saliência (da parede à face de fora)', 95, 75, 130, 1),
      comprimento('A', 'Altura total', 780, 440, 1080, 5),
      comprimento('hInst', 'Altura de instalação (base das canoplas)', 710, 300, 1200, 5),
      enumerado('lado', 'Trecho vertical', 'direita', [['direita', 'À direita'], ['esquerda', 'À esquerda']]),
      comprimento('dC', 'Diâmetro da canopla', 80, 75, 95, 1),
      diametroDoTubo(),
      tipoDeFixacao(),
      acabamento(),
      derivado('cH', 'Trecho horizontal, entre eixos', 'L - dC'),
      derivado('cV', 'Trecho vertical, entre eixos', 'A - dC'),
      derivado('hEixo', 'Altura do eixo do trecho horizontal', 'hInst + dC / 2'),
      derivado('vao', 'Vão livre entre a barra e a parede', 'P - D'),
      derivado('s', 'Sentido do trecho horizontal', 'lado == "direita" ? 1 : -1'),
      derivado('xPonta', 'Eixo da ponta horizontal', 'lado == "direita" ? dC / 2 : L - dC / 2'),
      derivado('xCanto', 'Eixo do trecho vertical', 'lado == "direita" ? L - dC / 2 : dC / 2'),
      derivado('rCanto', 'Raio da curva do canto', '1.5 * D'),
      derivado('xToco', 'Eixo do toco do canto', 'xCanto - s * (2 * D + 10)'),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'A', ACAB), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'l70_direita', nome: 'L 70 × 70 cm, vertical à direita', valores: { L: 780, A: 780, hInst: 710, lado: 'direita' } },
      { id: 'l70_esquerda', nome: 'L 70 × 70 cm, vertical à esquerda', valores: { L: 780, A: 780, hInst: 710, lado: 'esquerda' } },
      { id: 'l80_direita', nome: 'L 80 × 80 cm, vertical à direita', valores: { L: 880, A: 880, hInst: 710, lado: 'direita' } },
      { id: 'l80_esquerda', nome: 'L 80 × 80 cm, vertical à esquerda', valores: { L: 880, A: 880, hInst: 710, lado: 'esquerda' } },
    ],
    tipoPadrao: 'l70_direita',
    ifc: { classe: 'IFCFURNITURE' },
  }), corposEmL(), [SIMBOLO_L]),
  verificacoes: [
    conferirDiametro(),
    ...conferirAfastamento('P'),
    aviso('trechoHorizontal', 'cH < 699.5', 'Trecho horizontal de {cH} mm: no boxe a NBR 9050:2020 pede no mínimo 700 mm (item 7.12.3).'),
    aviso('trechoVertical', 'hInst + A - dC / 2 < 1445', 'O trecho vertical não chega a 1450 mm do piso: a NBR 9050:2020 pede 600 mm de barra vertical a partir de 850 mm (item 7.12.3).'),
    aviso('alturaEixo', foraDe('hEixo', 750), 'Eixo do trecho horizontal a {hEixo} mm do piso: no boxe são 750 mm (NBR 9050:2020, item 7.12.3).'),
  ],
};
