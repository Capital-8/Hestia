import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3, SecaoForma } from '../tiposCorpo.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { corpo } from './mepCorposComum.ts';

/*
 * Corpos dos metais de banheiro (torneiras, misturadores e ducha higiênica), montados como o produto real: corpo de latão
 * cromado com canopla, cúpula do cartucho, alavanca, bica com arejador, haste roscada com porca sob a bancada, flexíveis
 * trançados e registro na parede. Só dados: pontos e raios literais e fórmulas sobre os parâmetros da família, em mm. O
 * produto que serve de referência para o desenho de cada peça está em `metaisBanheiro.ts`.
 * A FRENTE fica em y = 0 e a PAREDE em y = P.
 */

/** Parâmetro de material dos metais aparentes. */
export const ACABAMENTO = 'acab';
const FLEXIVEL = 'comp_inox_escovado';
const BORRACHA = 'mat_preto';
const LATAO = 'mat_latao';

/** Rotações do quadro: eixo do corpo para a frente (−y), para o alto e para a direita (+x). */
const PARA_FRENTE: Ponto3 = ['90', '0', '0'];
const PARA_DIREITA: Ponto3 = ['0', '90', '0'];

const soma = (a: string, b: string | number): string => `(${a}) + (${b})`;

/** Corpo que só existe numa condição da família. */
function se(quando: string | undefined, corpos: Corpo[]): Corpo[] {
  return quando === undefined ? corpos : corpos.map((c) => ({ ...c, quando: c.quando === undefined ? quando : `(${quando}) && (${c.quando})` }));
}

function girado(id: string, nome: string, pontos: Ponto2[], origem: Ponto3, mat: string, rotacao?: Ponto3, segmentos = '40'): Corpo {
  return corpo(id, nome, 'conexao', { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: '360', segmentos }, origem, mat, rotacao);
}

function cilindro(id: string, nome: string, diametro: string, comprimento: string, origem: Ponto3, mat: string, rotacao?: Ponto3, aresta?: string, segmentos = '32'): Corpo {
  const forma: FormaCorpo = { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento, ...(aresta ? { arredondarArestas: aresta } : {}) };
  return corpo(id, nome, 'conexao', forma, origem, mat, rotacao);
}

/** Porca sextavada de raio `r` (centro à quina). */
const sextavado = (r: string): Perfil => ({
  tipo: 'poligono',
  pontos: [[r, '0'], [`${r} * 0.5`, `${r} * 0.866`], [`-${r} * 0.5`, `${r} * 0.866`], [`-${r}`, '0'], [`-${r} * 0.5`, `-${r} * 0.866`], [`${r} * 0.5`, `-${r} * 0.866`]],
});
const chato = (largura: string, altura: string, raioCanto: string): Perfil => ({ tipo: 'retangulo', largura, altura, raioCanto });
const redondo = (diametro: string): Perfil => ({ tipo: 'circulo', diametro, segmentos: '32' });

/** Peça fundida por seções ao longo de um percurso suave, com a ponta em domo. */
function fundido(id: string, nome: string, secoes: SecaoForma[], pontos: Ponto3[], mat: string, domoFim?: string, domoInicio?: string): Corpo {
  return corpo(id, nome, 'conexao', {
    tipo: 'secoes', secoes, caminho: { pontos, suave: true }, ...(domoFim ? { arredondarFim: domoFim } : {}), ...(domoInicio ? { arredondarInicio: domoInicio } : {}),
  }, ['0', '0', '0'], mat);
}

/** Arejador na ponta da bica: anel cromado e a tela, um pouco recuada. */
function arejador(id: string, x: string, y: string, zSaida: string, alturaAnel = '11'): Corpo[] {
  return [
    girado(`${id}Anel`, 'Anel do arejador', [['8.4', '0'], ['10.6', '0'], ['11.2', '0.8'], ['11.2', alturaAnel], ['8.4', alturaAnel]], [x, y, zSaida], ACABAMENTO),
    cilindro(`${id}Tela`, 'Tela do arejador', '16.6', '3', [x, y, soma(zSaida, '1.6')], BORRACHA),
  ];
}

/** Haste roscada, arruela e porca que prendem a torneira por baixo da bancada (furo de 25 a 35 mm). */
export function fixacaoSobBancada(id: string, x: string, y: string, zMesa: string, esp: string): Corpo[] {
  return [
    cilindro(`${id}Haste`, 'Haste roscada', '20', `${esp} + 26`, [x, y, `${zMesa} - (${esp}) - 26.2`], LATAO, undefined, undefined, '24'),
    cilindro(`${id}Arruela`, 'Arruela de vedação', '44', '3', [x, y, `${zMesa} - (${esp}) - 3.2`], BORRACHA),
    corpo(`${id}Porca`, 'Porca de fixação', 'conexao', { tipo: 'extrusao', perfil: sextavado('18.5'), comprimento: '9', chanfrarArestas: '0.8' },
      [x, y, `${zMesa} - (${esp}) - 12.4`], LATAO),
  ];
}

/** Ponto de água na parede com canopla e niple, e o flexível trançado de lá até a base da peça na bancada. */
export function flexivelAteParede(id: string, rotulo: string, xParede: string, zParede: string, xPeca: string, yPeca: string, zPeca: string): Corpo[] {
  return [
    girado(`${id}Canopla`, `Canopla do ponto de ${rotulo}`, [['0', '0'], ['24', '0'], ['24', '2'], ['21', '5.5'], ['12', '8'], ['0', '8']], [xParede, 'P', zParede], ACABAMENTO, PARA_FRENTE),
    cilindro(`${id}Niple`, `Niple do ponto de ${rotulo}`, '17', '18', [xParede, 'P - 6', zParede], ACABAMENTO, PARA_FRENTE),
    corpo(`${id}PorcaParede`, `Porca do flexível de ${rotulo}`, 'conexao', { tipo: 'extrusao', perfil: sextavado('12.5'), comprimento: '13', chanfrarArestas: '1' },
      [xParede, 'P - 22', zParede], ACABAMENTO, PARA_FRENTE),
    corpo(`${id}Flexivel`, `Flexível de ${rotulo}`, 'tubo', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '10.5', segmentos: '16' },
      caminho: { pontos: [[xParede, 'P - 34', zParede], [xParede, `(${yPeca}) - 16`, zParede], [xPeca, yPeca, `${zPeca} - 34`], [xPeca, yPeca, zPeca]], raios: ['min(24, (dPar - 18) * 0.5)', '18'], segmentosPorCurva: '12' },
    }, ['0', '0', '0'], FLEXIVEL),
    cilindro(`${id}Virola`, `Virola do flexível de ${rotulo}`, '13', '20', [xPeca, yPeca, `${zPeca} - 21`], ACABAMENTO, undefined, '1.5', '24'),
  ];
}

/** Inclinação do registro na ponta da bica: 20° para trás (o bocal aponta para a frente e para baixo). */
const INCLINADO: Ponto3 = ['-20', '0', '0'];

/**
 * Registro cilíndrico inclinado na ponta de um tubo: bocal com arejador, corpo, tampa giratória e pino de 1/4 de volta. A
 * origem é o centro do bocal; o eixo sobe com 20° para a parede (0,342 em y e 0,94 em z por mm).
 */
function registroNaPonta(id: string, x: string, yS: string, zS: string): Corpo[] {
  const o: Ponto3 = [x, yS, zS];
  return [
    girado(`${id}Bocal`, 'Bocal com arejador', [['8.6', '0'], ['11.4', '0'], ['12', '0.6'], ['12', '9'], ['8.6', '9']], o, ACABAMENTO, INCLINADO),
    girado(`${id}Tela`, 'Tela do arejador', [['0', '1.6'], ['8.8', '1.6'], ['8.8', '5'], ['0', '5']], o, BORRACHA, INCLINADO),
    girado(`${id}Registro`, 'Corpo do registro', [['0', '7.4'], ['18.7', '7.4'], ['19.5', '8.2'], ['19.5', '54.4'], ['19', '54.9'], ['0', '54.9']], o, ACABAMENTO, INCLINADO, '48'),
    girado(`${id}Fresta`, 'Fresta da tampa giratória', [['0', '54.4'], ['18.4', '54.4'], ['18.4', '56.4'], ['0', '56.4']], o, BORRACHA, INCLINADO),
    girado(`${id}Tampa`, 'Tampa giratória do registro', [['0', '55.9'], ['19', '55.9'], ['19.5', '56.4'], ['19.5', '75.5'], ['18.5', '76.5'], ['0', '76.5']], o, ACABAMENTO, INCLINADO, '48'),
    girado(`${id}Pino`, 'Pino de 1/4 de volta', [['0', '0'], ['4', '0'], ['4', '37'], ['3.2', '37.8'], ['0', '37.8']], [x, `${yS} + 22.6`, `${zS} + 62`], ACABAMENTO, ['70', '0', '0'], '24'),
  ];
}

/** Torneira de mesa de tubo com o registro na ponta: canopla baixa, tubo que sobe e se inclina para a frente e registro. */
export function torneiraRegistroNaPonta(id: string, x: string, y: string, zMesa: string, hBica: string, alcance: string, quando?: string): Corpo[] {
  const yS = `${y} - (${alcance})`;
  const zS = `${zMesa} + ${hBica}`;
  return se(quando, [
    girado(`${id}Canopla`, 'Canopla de mesa', [['0', '0'], ['24.4', '0'], ['25', '0.6'], ['25', '9'], ['24', '10'], ['13.4', '10'], ['13.4', '13'], ['12', '14'], ['12', '17'], ['0', '17']], [x, y, zMesa], ACABAMENTO, undefined, '48'),
    corpo(`${id}Tubo`, 'Tubo da bica', 'tubo', {
      tipo: 'varredura', perfil: redondo('20'),
      caminho: { pontos: [[x, y, `${zMesa} + 14`], [x, y, `${zS} + 25.4 - ((${alcance}) - 9.2) * 0.364`], [x, `${yS} + 9.2`, `${zS} + 25.4`]], raios: [`min(62, (${alcance}) * 0.55)`], segmentosPorCurva: '20' },
    }, ['0', '0', '0'], ACABAMENTO),
    ...registroNaPonta(id, x, yS, zS),
  ]);
}

/** Bica fundida de seção chata, com o topo plano que desce de leve até a ponta. */
function bicaPlana(id: string, x: string, y: string, zSaida: string, alcance: string): Corpo[] {
  const em = (k: string, dz: string): Ponto3 => [x, `${y} - ((${alcance}) + 13) * ${k}`, `${zSaida} + ${dz}`];
  return [
    fundido(id, 'Bica', [
      { perfil: chato('43', '26', '3'), posicao: '0' },
      { perfil: chato('40', '19.5', '3'), posicao: '50' },
      { perfil: chato('36', '13', '3'), posicao: '100' },
    ], [em('0', '21'), em('0.5', '16.75'), em('1', '12.5')], ACABAMENTO, '2'),
    ...arejador(`${id}Arejador`, x, `${y} - (${alcance})`, zSaida),
  ];
}

/**
 * Peça chata por contorno na horizontal, da origem para cima; `rotacao` inclina ou põe de pé. O contorno é o da alavanca de
 * monocomando: fundo em meio círculo de raio 23, que afina até a ponta reta em `ponta`.
 */
function alavancaChata(id: string, ponta: string, meiaPonta: string, espessura: string, origem: Ponto3, rotacao: Ponto3): Corpo {
  const p = `-(${ponta})`;
  return corpo(id, 'Alavanca', 'conexao', {
    tipo: 'extrusao',
    perfil: { tipo: 'contorno', externo: { tipo: 'pontos', cantos: [0, 9, 10, 11, 12, 13], pontos: [
      ['23', '-4'], ['22.72', '3.59'], ['19.92', '11.5'], ['14.78', '17.62'], ['7.87', '21.61'], ['-7.87', '21.61'], ['-14.78', '17.62'], ['-19.92', '11.5'], ['-22.72', '3.59'], ['-23', '-4'],
      [`-${meiaPonta}`, `${p} + 3`], [`-${meiaPonta} + 3`, p], [`${meiaPonta} - 3`, p], [meiaPonta, `${p} + 3`],
    ] } },
    comprimento: espessura, arredondarArestas: '1.6',
  }, origem, ACABAMENTO, rotacao);
}

/** Monocomando de bancada de um furo: corpo cilíndrico, bica chata e tampa com alavanca plana. */
export function pecaDeBancada(id: string, x: string, y: string, zMesa: string, hBica: string, alcance: string, quando?: string): Corpo[] {
  const altura = `${hBica} + 34`;
  const zC = `${zMesa} + ${altura} + 2`;
  return se(quando, [
    girado(`${id}Corpo`, 'Corpo de latão cromado', [
      ['0', '0'], ['24.5', '0'], ['25', '0.5'], ['25', '2.8'], ['24.2', '3.6'], ['23', '4'], ['23', `${altura} - 0.8`], ['22.2', altura], ['0', altura],
    ], [x, y, zMesa], ACABAMENTO, undefined, '56'),
    cilindro(`${id}Rebaixo`, 'Rebaixo do cartucho', '41', '3', [x, y, soma(zMesa, `${altura} - 0.5`)], BORRACHA, undefined, undefined, '40'),
    girado(`${id}Cupula`, 'Tampa do cartucho', [['0', '0'], ['22.2', '0'], ['23', '0.8'], ['23', '16.6'], ['0', '16.6']], [x, y, zC], ACABAMENTO, undefined, '56'),
    ...bicaPlana(`${id}Bica`, x, y, `${zMesa} + ${hBica}`, alcance),
    alavancaChata(`${id}Alavanca`, '92', '14', '10', [x, y, `${zC} + 12.5`], ['-6.5', '0', '0']),
  ]);
}

/**
 * Alavanca forjada: silhueta lateral de curva suave, com `largura` constante e arestas quebradas. Os pontos são (avanço,
 * subida) a partir da origem. `giro` = rotação do quadro: a silhueta fica no plano do avanço e da subida.
 */
function lamina(id: string, nome: string, pontos: Ponto2[], largura: string, origem: Ponto3, giro: Ponto3): Corpo {
  return corpo(id, nome, 'conexao', { tipo: 'extrusao', perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos } }, comprimento: largura, arredondarArestas: '1.6' }, origem, ACABAMENTO, giro);
}

/** Haste torneada de ponta arredondada, um pouco mais fina no meio. */
function haste(id: string, nome: string, comprimento: string, raio: string, origem: Ponto3, rotacao: Ponto3): Corpo {
  const c = `(${comprimento})`;
  return girado(id, nome, [
    ['0', '0'], [raio, '0'], [`${raio} * 0.86`, `${c} * 0.5`], [raio, `${c} - 4`], [`${raio} * 0.92`, `${c} - 2`], [`${raio} * 0.7`, `${c} - 0.7`], [`${raio} * 0.35`, `${c} - 0.1`], ['0', c],
  ], origem, ACABAMENTO, rotacao, '24');
}

/** Bica tubular em arco sobre um corpo baixo; `alca` põe o registro lateral. */
export function pecaEmArco(id: string, x: string, y: string, zMesa: string, hBica: string, alcance: string, alca: boolean, quando?: string): Corpo[] {
  const topo = `${zMesa} + ${hBica} + (${alcance}) / 2 + 14`;
  return se(quando, [
    girado(`${id}Corpo`, 'Corpo de latão cromado', [
      ['0', '0'], ['24.4', '0'], ['25', '0.6'], ['25', '10'], ['24', '11'], ['17.6', '11'], ['17', '11.6'], ['17', '48'], ['16.2', '49'], ['13.4', '49'], ['13.4', '54'], ['12.6', '55'], ['0', '55'],
    ], [x, y, zMesa], ACABAMENTO, undefined, '48'),
    corpo(`${id}Tubo`, 'Bica em arco', 'tubo', {
      tipo: 'varredura', perfil: redondo('22'),
      caminho: { pontos: [[x, y, `${zMesa} + 50`], [x, y, topo], [x, `${y} - (${alcance})`, topo], [x, `${y} - (${alcance})`, `${zMesa} + ${hBica} + 7`]], raios: [`(${alcance}) / 2 - 0.5`, `(${alcance}) / 2 - 0.5`], segmentosPorCurva: '24' },
    }, ['0', '0', '0'], ACABAMENTO),
    ...arejador(`${id}Arejador`, x, `${y} - (${alcance})`, `${zMesa} + ${hBica}`, '14'),
    ...(alca ? [
      cilindro(`${id}Castelo`, 'Castelo do registro', '26', '20', [`${x} + 14`, y, `${zMesa} + 28`], ACABAMENTO, PARA_DIREITA),
      girado(`${id}Cubo`, 'Cubo do registro', [['0', '0'], ['12.4', '0'], ['13.4', '1'], ['13.4', '12'], ['12', '14.6'], ['8', '16.2'], ['0', '16.6']], [`${x} + 35`, y, `${zMesa} + 28`], ACABAMENTO, PARA_DIREITA),
      haste(`${id}Alavanca`, 'Alavanca do registro', '50', '4.2', [`${x} + 43`, y, `${zMesa} + 36`], ['0', '6', '0']),
    ] : []),
  ]);
}

/** Volante em cruz do registro: canopla, castelo cilíndrico e duas barras cruzadas de ponta reta. `paraCima` = na bancada; senão, na parede. */
export function volanteEmCruz(id: string, x: string, y: string, z: string, paraCima: boolean, raioVolante: string, corAnel: string, quando?: string): Corpo[] {
  const em = (d: string): Ponto3 => (paraCima ? [x, y, `${z} + ${d}`] : [x, `${y} - ${d}`, z]);
  const rot = paraCima ? undefined : PARA_FRENTE;
  const r = raioVolante;
  const barra = (k: string, origem: Ponto3, rotacao: Ponto3 | undefined): Corpo => girado(`${id}Raio${k}`, 'Barra do volante', [
    ['0', '0'], ['5.2', '0'], ['6', '0.8'], ['6', `2 * ${r} - 0.8`], ['5.2', `2 * ${r}`], ['0', `2 * ${r}`],
  ], origem, ACABAMENTO, rotacao, '24');
  const c = em('49');
  return se(quando, [
    girado(`${id}Base`, 'Canopla e castelo do registro', [
      ['0', '0'], ['24.4', '0'], ['25', '0.6'], ['25', '10'], ['24', '11'], ['17.6', '11'], ['17', '11.6'], ['17', '32'], ['16.2', '33'], ['0', '33'],
    ], em('0'), ACABAMENTO, rot, '48'),
    girado(`${id}Cubo`, 'Pescoço do volante', [['0', '0'], ['12', '0'], ['12', '4.4'], ['11.4', '5'], ['8.6', '5'], ['8.6', '20.6'], ['7.8', '21.4'], ['0', '21.4']], em('34'), ACABAMENTO, rot),
    cilindro(`${id}Fresta`, 'Fresta do volante', '22', '2', em('32.5'), BORRACHA, rot),
    cilindro(`${id}Indice`, 'Índice de temperatura', '10', '0.8', em('55.2'), corAnel, rot),
    barra('A', [`${x} - ${r}`, c[1], c[2]], PARA_DIREITA),
    paraCima ? barra('B', [c[0], `${y} + ${r}`, c[2]], PARA_FRENTE) : barra('B', [c[0], c[1], `${z} - ${r}`], undefined),
  ]);
}

/** Meia seção da canopla de parede de raio `r` (mm). */
const canoplaParede = (r: string): Ponto2[] => [['0', '0'], [`${r} - 0.6`, '0'], [r, '0.8'], [r, '3'], [`${r} - 1`, '4.8'], [`${r} - 5.6`, '7.4'], ['18', '9'], ['0', '9']];

/** Torneira de parede para lavatório: canopla, tubo que sai reto da parede e sobe 20° até o registro na ponta. `joelho` = distância da dobra à parede. */
export function torneiraDeParede(id: string, x: string, z: string, alcance: string, joelho: string, quando?: string): Corpo[] {
  const yS = `P - (${alcance})`;
  const zS = `${z} - 25.4 + ((${alcance}) - 9.2 - ${joelho}) * 0.364`;
  return se(quando, [
    girado(`${id}Canopla`, 'Canopla de parede', [['0', '0'], ['L / 2 - 0.6', '0'], ['L / 2', '0.6'], ['L / 2', '9'], ['L / 2 - 1', '10'], ['14.4', '10'], ['14.4', '14'], ['13', '15'], ['13', '19'], ['0', '19']], [x, 'P', z], ACABAMENTO, PARA_FRENTE, '48'),
    corpo(`${id}Tubo`, 'Tubo da bica', 'tubo', {
      tipo: 'varredura', perfil: redondo('22'),
      caminho: { pontos: [[x, 'P - 10', z], [x, `P - ${joelho}`, z], [x, `${yS} + 9.2`, `${zS} + 25.4`]], raios: ['50'], segmentosPorCurva: '12' },
    }, ['0', '0', '0'], ACABAMENTO),
    ...registroNaPonta(id, x, yS, zS),
  ]);
}

/** Torneira de tanque: canopla, corpo horizontal, castelo com volante de quatro pontas e bica curva com bico para mangueira. */
export function torneiraDeTanque(id: string, x: string, z: string, alcance: string, quando?: string): Corpo[] {
  const cz = (d: string): Ponto3 => [x, 'P - 50', `${z} + ${d}`];
  return se(quando, [
    girado(`${id}Canopla`, 'Canopla de parede', canoplaParede('L / 2'), [x, 'P', z], ACABAMENTO, PARA_FRENTE, '48'),
    girado(`${id}Corpo`, 'Corpo de latão cromado', [['0', '0'], ['13', '0'], ['13', '12'], ['15.4', '15'], ['15.4', '58'], ['13', '64'], ['0', '64']], [x, 'P - 6', z], ACABAMENTO, PARA_FRENTE),
    girado(`${id}Castelo`, 'Castelo do registro', [['0', '0'], ['13.4', '0'], ['13.4', '20'], ['12.8', '20.6'], ['11.6', '20.6'], ['11.6', '27'], ['0', '27']], cz('6'), ACABAMENTO),
    corpo(`${id}Volante`, 'Volante de quatro pontas', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: [
        ['26', '6'], ['16', '8.6'], ['11.2', '11.2'], ['8.6', '16'], ['6', '26'], ['0', '28'], ['-6', '26'], ['-8.6', '16'], ['-11.2', '11.2'], ['-16', '8.6'], ['-26', '6'], ['-28', '0'],
        ['-26', '-6'], ['-16', '-8.6'], ['-11.2', '-11.2'], ['-8.6', '-16'], ['-6', '-26'], ['0', '-28'], ['6', '-26'], ['8.6', '-16'], ['11.2', '-11.2'], ['16', '-8.6'], ['26', '-6'], ['28', '0'],
      ] } },
      comprimento: '17', arredondarArestas: '4',
    }, cz('34'), ACABAMENTO),
    cilindro(`${id}Indice`, 'Tampa do volante', '14', '1.2', cz('50.6'), ACABAMENTO, undefined, '0.5'),
    corpo(`${id}Bica`, 'Bica curva', 'tubo', {
      tipo: 'varredura', perfil: redondo('25'),
      caminho: { pontos: [[x, 'P - 58', z], [x, `P - (${alcance})`, z], [x, `P - (${alcance})`, `${z} - queda + 18`]], raios: ['queda - 19'], segmentosPorCurva: '20' },
    }, ['0', '0', '0'], ACABAMENTO),
    girado(`${id}Anel`, 'Anel recartilhado', [['7', '11'], ['14.4', '11'], ['15.6', '12.2'], ['15.6', '21'], ['14.4', '22.4'], ['7', '22.4']], [x, `P - (${alcance})`, `${z} - queda`], ACABAMENTO),
    girado(`${id}Bico`, 'Bico para mangueira', [['5', '0'], ['7.6', '0'], ['8.4', '1.4'], ['7.6', '3'], ['8.4', '4.4'], ['7.6', '6'], ['8.4', '7.4'], ['7.6', '9'], ['7.6', '12'], ['5', '12']], [x, `P - (${alcance})`, `${z} - queda`], ACABAMENTO),
  ]);
}

/** Bica de tubo do misturador de parede com volantes: canopla com colar e tubo que sai reto e curva para baixo. */
export function bicaTuboDeParede(id: string, x: string, z: string, alcance: string, queda: string, quando?: string): Corpo[] {
  return se(quando, [
    girado(`${id}Canopla`, 'Canopla da bica', [['0', '0'], ['24.4', '0'], ['25', '0.6'], ['25', '10'], ['24', '11'], ['15.6', '11'], ['15', '11.6'], ['15', '25'], ['14', '26'], ['0', '26']], [x, 'P', z], ACABAMENTO, PARA_FRENTE, '48'),
    corpo(id, 'Bica de tubo', 'tubo', {
      tipo: 'varredura', perfil: redondo('22'),
      caminho: { pontos: [[x, 'P - 12', z], [x, `P - (${alcance})`, z], [x, `P - (${alcance})`, `${z} - (${queda}) + 7`]], raios: [`min(70, (${queda}) - 8)`], segmentosPorCurva: '24' },
    }, ['0', '0', '0'], ACABAMENTO),
    ...arejador(`${id}Arejador`, x, `P - (${alcance})`, `${z} - (${queda})`, '14'),
  ]);
}

/** Monocomando de parede: placa única de pontas redondas, bica fundida e, à direita, manípulo cilíndrico com pino para baixo. */
export function monocomandoDeParede(id: string, x: string, xC: string, z: string, alcance: string, descida: string, quando?: string): Corpo[] {
  return se(quando, [
    corpo(`${id}Placa`, 'Placa do monocomando', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: `${xC} - (${x}) + 76`, altura: '76', raioCanto: '37.9' }, comprimento: '8', arredondarArestas: '1.6' },
      [`(${x} + ${xC}) / 2`, 'P', z], ACABAMENTO, PARA_FRENTE),
    fundido(`${id}Bica`, 'Bica', [
      { perfil: redondo('32'), posicao: '0' }, { perfil: chato('31', '27', '13'), posicao: '30' }, { perfil: chato('30', '20', '9.6'), posicao: '70' }, { perfil: chato('29', '16', '7.6'), posicao: '100' },
    ], [[x, 'P - 5', z], [x, `P - (${alcance}) * 0.4`, `${z} + 1`], [x, `P - (${alcance}) * 0.8`, `${z} - 3`], [x, `P - (${alcance}) - 13`, `${z} - 9`]], ACABAMENTO, '6'),
    ...arejador(`${id}Arejador`, x, `P - (${alcance})`, `${z} - 23`),
    cilindro(`${id}Colar`, 'Colar do cartucho', '46', '26', [xC, 'P - 7', z], ACABAMENTO, PARA_FRENTE, '0.6', '48'),
    cilindro(`${id}Rebaixo`, 'Fresta do manípulo', '43', '3', [xC, 'P - 32.6', z], BORRACHA, PARA_FRENTE, undefined, '40'),
    cilindro(`${id}Manipulo`, 'Manípulo cilíndrico', '46', '30', [xC, 'P - 34.4', z], ACABAMENTO, PARA_FRENTE, '1.4', '48'),
    girado(`${id}Pino`, 'Pino do manípulo', [['0', '0'], ['4.6', '0'], ['4.6', `${descida} - 1`], ['3.8', descida], ['0', descida]], [xC, 'P - 50', z], ACABAMENTO, ['174', '0', '0'], '24'),
  ]);
}

/**
 * Mangueira de cerca de 1,20 m pendurada entre a saída do registro e o suporte: x em fração do afastamento `dxS`, y e z em mm
 * a partir do ponto de água, e quanto o ponto acompanha o suporte (0 a 1). Pontos literais, com a barriga de uma mangueira
 * real (dobra de baixo com cerca de 60 mm de raio).
 */
const MANGUEIRA: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, -31, -40, 0], [0, -31, -62, 0], [-0.03, -33, -150, 0], [-0.08, -37, -280, 0], [-0.12, -42, -400, 0], [-0.06, -46, -482, 0], [0.15, -48, -536, 0.2], [0.5, -49, -556, 0.5],
  [0.85, -48, -536, 0.8], [1.06, -46, -482, 1], [1.12, -42, -400, 1], [1.09, -39, -280, 1], [1.04, -38, -150, 1], [1, -38, -40, 1], [1, -38, 20, 1], [1, -38, 40, 1],
];

/** Registro de parede da ducha higiênica (só água fria): canopla, corpo, alavanca de 1/4 de volta e saída embaixo. */
export function registroDaDucha(id: string, x: string, z: string, quando?: string): Corpo[] {
  return se(quando, [
    girado(`${id}Canopla`, 'Canopla do registro', canoplaParede('30.6'), [x, 'P', z], ACABAMENTO, PARA_FRENTE, '48'),
    girado(`${id}Corpo`, 'Corpo do registro', [['0', '0'], ['12', '0'], ['12', '10'], ['15', '14'], ['15.4', '16'], ['15.4', '40'], ['14', '42.4'], ['0', '42.6']], [x, 'P - 6', z], ACABAMENTO, PARA_FRENTE),
    cilindro(`${id}Rebaixo`, 'Rebaixo do cartucho', '23', '3', [x, 'P - 47.4', z], BORRACHA, PARA_FRENTE),
    girado(`${id}Cubo`, 'Cubo do registro', [['0', '0'], ['13.6', '0'], ['14.8', '1.2'], ['14.8', '11'], ['13.4', '14.4'], ['9.6', '16.4'], ['0', '17']], [x, 'P - 50', z], ACABAMENTO, PARA_FRENTE),
    lamina(`${id}Alavanca`, 'Alavanca do registro', [
      ['2', '54'], ['14', '55.6'], ['30', '58.6'], ['45', '63.4'], ['47', '66'], ['45', '67.6'], ['30', '64.2'], ['14', '62.8'], ['2', '62.6'],
    ], '12', [x, 'P', `${z} - 6`], ['0', '0', '-180']),
  ]);
}

/** Misturador embutido da ducha higiênica: placa de cantos redondos, cilindro do cartucho e alavanca chata pendente em `xM`, e saída da mangueira em `x`. */
export function misturadorDaDucha(id: string, xM: string, x: string, z: string, quando?: string): Corpo[] {
  return se(quando, [
    corpo(`${id}Placa`, 'Placa do misturador', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '110', altura: '140', raioCanto: '12' }, comprimento: '9', arredondarArestas: '1.6' }, [xM, 'P', z], ACABAMENTO, PARA_FRENTE),
    cilindro(`${id}Colar`, 'Colar do cartucho', '46', '22', [xM, 'P - 8', z], ACABAMENTO, PARA_FRENTE, '0.6', '48'),
    cilindro(`${id}Rebaixo`, 'Fresta do manípulo', '43', '3', [xM, 'P - 29.4', z], BORRACHA, PARA_FRENTE, undefined, '40'),
    cilindro(`${id}Cupula`, 'Manípulo do misturador', '46', '18', [xM, 'P - 31.4', z], ACABAMENTO, PARA_FRENTE, '0.6', '48'),
    alavancaChata(`${id}Alavanca`, '100', '14', '11', [xM, 'P - 47', z], ['87', '0', '0']),
    girado(`${id}SaidaCanopla`, 'Canopla da saída da mangueira', canoplaParede('26'), [x, 'P', z], ACABAMENTO, PARA_FRENTE, '40'),
    cilindro(`${id}SaidaCorpo`, 'Cotovelo da saída da mangueira', '25', '38', [x, 'P - 6', z], ACABAMENTO, PARA_FRENTE, '3'),
  ]);
}

/** Suporte, mangueira e ducha manual com gatilho; `x` e `z` são os do registro (a ducha pende `dxS` à direita). */
export function duchaManual(id: string, x: string, z: string): Corpo[] {
  const xs = `${x} + dxS`;
  // Suporte e ducha acompanham a profundidade (y a partir da frente) e a altura total da peça.
  const em = (dy: number, dz: number, dx = 0): Ponto3 => [dx === 0 ? xs : `${xs} + (${dx})`, `96 + (${dy})`, `${z} + ${dz} + (A - 257)`];
  return [
    girado(`${id}Saida`, 'Saída com rosca', [['0', '0'], ['8.6', '0'], ['9.4', '1'], ['9.4', '12'], ['11', '14'], ['11', '30'], ['0', '30']], [x, 'P - 31', `${z} - 36`], ACABAMENTO),
    girado(`${id}PorcaSaida`, 'Porca da mangueira', [['0', '0'], ['7.6', '0'], ['8.2', '1'], ['10.6', '16'], ['11', '18'], ['11', '26'], ['10.4', '27'], ['0', '27']], [x, 'P - 31', `${z} - 57`], ACABAMENTO),
    corpo(`${id}Mangueira`, 'Mangueira flexível de 1,20 m', 'tubo', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '13', segmentos: '16' },
      caminho: { pontos: MANGUEIRA.map(([kx, dy, dz, k]): Ponto3 => [`${x} + dxS * (${kx})`, `P + (${dy}) - (P - 96) * ${k}`, `${z} + (${dz}) + (A - 257) * ${k}`]), suave: true },
    }, ['0', '0', '0'], FLEXIVEL),
    // Suporte de parede: canopla, braço e garra aberta na frente, onde encaixa o cone da mangueira.
    girado(`${id}SuporteBase`, 'Base do suporte', [['0', '0'], ['21', '0'], ['21.6', '0.8'], ['21.6', '4'], ['20', '6.4'], ['15', '8'], ['0', '8']], [xs, 'P', `${z} + 62 + (A - 257)`], ACABAMENTO, PARA_FRENTE, '40'),
    cilindro(`${id}SuporteBraco`, 'Braço do suporte', '15', 'P - 76', [xs, 'P - 5', `${z} + 62 + (A - 257)`], ACABAMENTO, PARA_FRENTE),
    corpo(`${id}SuporteGarra`, 'Garra do suporte', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'contorno', externo: { tipo: 'pontos', cantos: [0, 10, 11, 19], pontos: [
        ['-7', '-16.6'], ['-14.7', '-10.4'], ['-18', '0'], ['-15.6', '9'], ['-9', '15.6'], ['0', '18'], ['9', '15.6'], ['15.6', '9'], ['18', '0'], ['14.7', '-10.4'], ['7', '-16.6'],
        ['6', '-11.5'], ['11', '-7'], ['13', '0'], ['9.2', '9.2'], ['0', '13'], ['-9.2', '9.2'], ['-13', '0'], ['-11', '-7'], ['-6', '-11.5'],
      ] } },
      comprimento: '20', arredondarArestas: '1.5',
    }, em(-38, 52), ACABAMENTO),
    girado(`${id}Cone`, 'Cone da mangueira', [['0', '0'], ['7.6', '0'], ['8.4', '1'], ['11.8', '26'], ['12.2', '28'], ['12.2', '40'], ['11.4', '41.4'], ['0', '41.4']], em(-38, 34), ACABAMENTO),
    fundido(`${id}Punho`, 'Ducha manual', [
      { perfil: redondo('21'), posicao: '0' },
      { perfil: redondo('22.5'), posicao: '14' },
      { perfil: chato('25', '27', '12.2'), posicao: '45' },
      { perfil: chato('24', '26', '11.8'), posicao: '68' },
      { perfil: redondo('29'), posicao: '86' },
      { perfil: redondo('37'), posicao: '100' },
    ], [em(-38, 74), em(-38, 110), em(-39, 150), em(-46, 178), em(-62, 193), em(-80, 201)], ACABAMENTO),
    cilindro(`${id}Aro`, 'Aro do crivo', '38.6', '5', em(-79, 200.6), ACABAMENTO, ['66', '0', '0'], '1.6', '40'),
    corpo(`${id}Crivo`, 'Crivo da ducha', 'visor', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: '31' }, espessura: '1.6', margem: '3', padrao: 'furos', passo: '5.6', abertura: '1.7', passoFileira: '4.8', alternado: true,
    }, em(-83.2, 202.5), BORRACHA, ['66', '0', '0']),
    // Gatilho: lâmina articulada no pescoço, afastada do punho, acionada com os dedos.
    cilindro(`${id}Pivo`, 'Eixo do gatilho', '8', '29', em(-62, 180, -14.5), ACABAMENTO, PARA_DIREITA, '1.4', '24'),
    corpo(`${id}Gatilho`, 'Gatilho', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: [
        ['-60', '183.5'], ['-66', '178'], ['-70.4', '167'], ['-70.6', '150'], ['-66.6', '128'], ['-63.4', '112'], ['-63.6', '102.6'], ['-61', '101.4'], ['-59', '103.6'], ['-59.2', '113'], ['-62.6', '129'], ['-66', '149'], ['-65.6', '165'], ['-62', '173.4'], ['-57.4', '178'],
      ] } },
      comprimento: '15', arredondarArestas: '1.4',
    }, [`${xs} - 7.5`, '96', `${z} + (A - 257)`], ACABAMENTO, ['90', '0', '90']),
  ];
}

/** Contorno de retângulo em planta (mm) para a máscara e os traços do símbolo. */
export function retanguloPlanta(x0: string, y0: string, x1: string, y1: string): Ponto2[] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

export function tracoFechado(pontos: Ponto2[]): Primitivo2D {
  return { tipo: 'polilinha', pontos, fechada: true };
}

